// Afluente classification flow (Layer 2).
//
// Decides which tickets need classifying, reads/writes the cache, calls the
// classifier in batches, and reports honestly what it managed to do. All I/O
// comes in through `deps`, so the whole flow is unit-tested without Forge,
// the network or AWS.
//
// Failure policy: classification is an enhancement. If it is unavailable the
// panel still works with the all-types counts from Layer 1, and the status
// says exactly what happened. We never guess a category.

import { CLASSIFICATION_CATEGORIES } from "./rule-registry.js";
import { textHash, chunk } from "./categories.js";

const VALID_CATEGORIES = new Set(CLASSIFICATION_CATEGORIES);
const CACHE_PREFIX = "afl-cls";

export function cacheKeyFor(issueKey, text) {
  return `${CACHE_PREFIX}:${issueKey}:${textHash(text)}`;
}

// A cached value is only trusted if it still has the expected shape.
function validCached(value) {
  return (
    value &&
    typeof value === "object" &&
    typeof value.category === "string" &&
    VALID_CATEGORIES.has(value.category) &&
    typeof value.confidence === "string"
  );
}

// Rejects if `promise` does not settle within `ms`.
export function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// candidates: counted tickets, each { key, text }
// deps: { kvsGet(key), kvsSet(key, value), postBatch(tickets) | null }
//   postBatch receives [{ id, text }] and must resolve to [{ id, category, confidence }]
//
// Returns { byKey, status, reason, skipped }
//   status "ok"          every ticket has an answer (cached or fresh)
//   status "partial"     some tickets could not be classified this time
//   status "unavailable" the classifier could not be used at all
export async function classifyCandidates({
  candidates,
  currentKey,
  deps,
  config,
}) {
  const items = (candidates || [])
    .filter((c) => c && typeof c.text === "string" && c.text.length > 0)
    .map((c) => ({
      key: c.key,
      text: c.text,
      cacheKey: cacheKeyFor(c.key, c.text),
    }));

  const byKey = {};

  // 1. Read the cache, a few lookups at a time.
  for (const group of chunk(items, config.CACHE_READ_CHUNK)) {
    const values = await Promise.all(
      group.map((item) =>
        Promise.resolve(deps.kvsGet(item.cacheKey)).catch(() => null),
      ),
    );
    group.forEach((item, index) => {
      if (validCached(values[index])) {
        byKey[item.key] = {
          category: values[index].category,
          confidence: values[index].confidence,
        };
      }
    });
  }

  const misses = items.filter((item) => !byKey[item.key]);
  if (misses.length === 0) {
    return { byKey, status: "ok", reason: null, skipped: 0 };
  }

  if (typeof deps.postBatch !== "function") {
    return {
      byKey,
      status: Object.keys(byKey).length > 0 ? "partial" : "unavailable",
      reason: "not_configured",
      skipped: misses.length,
    };
  }

  // 2. The ticket being viewed goes first; cap how many we classify per load.
  misses.sort((a, b) =>
    a.key === currentKey ? -1 : b.key === currentKey ? 1 : 0,
  );
  const toClassify = misses.slice(0, config.MAX_CLASSIFY_PER_LOAD);
  let skipped = misses.length - toClassify.length;

  // 3. Classify in batches. A failed batch never throws out of this function.
  const batches = chunk(toClassify, config.CLASSIFY_BATCH_SIZE);
  const outcomes = await Promise.all(
    batches.map(async (batch) => {
      try {
        const results = await deps.postBatch(
          batch.map((item) => ({ id: item.key, text: item.text })),
        );
        return { batch, results: Array.isArray(results) ? results : null };
      } catch (err) {
        console.warn(`Classifier batch failed: ${err.message}`);
        return { batch, results: null };
      }
    }),
  );

  let failedBatches = 0;
  const cacheWrites = [];
  for (const { batch, results } of outcomes) {
    if (!results) {
      failedBatches += 1;
      skipped += batch.length;
      continue;
    }
    const requested = new Map(batch.map((item) => [item.key, item]));
    for (const entry of results) {
      const item = entry && requested.get(entry.id);
      if (!item) continue; // ignore ids we did not ask about
      const answer = { category: entry.category, confidence: entry.confidence };
      byKey[item.key] = answer;
      // Only cache real answers, so unclear ones are retried next time.
      if (validCached(answer)) {
        cacheWrites.push(
          Promise.resolve(deps.kvsSet(item.cacheKey, answer)).catch(() => {}),
        );
      }
    }
  }
  // Wait for the writes: Forge may stop the function once it returns.
  await Promise.all(cacheWrites);

  let status = "ok";
  let reason = null;
  if (failedBatches === batches.length) {
    status = Object.keys(byKey).length > 0 ? "partial" : "unavailable";
    reason = "classifier_failed";
  } else if (failedBatches > 0 || skipped > 0) {
    status = "partial";
    reason = failedBatches > 0 ? "classifier_failed" : "per_load_cap";
  }

  return { byKey, status, reason, skipped };
}
