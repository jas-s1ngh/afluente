// Afluente category helpers (Layer 2). Pure functions: no Forge calls, no
// network, easy to test.
//
// The classifier only supplies a category label per ticket. Everything here
// decides what to do with that label deterministically, and anything that is
// missing, unknown or low confidence is treated as "unclassified". It is never
// counted toward a dealer pattern.

import { CLASSIFICATION_CATEGORIES, listRules } from "./rule-registry.js";
import { orderCheck, isSuppressedByOrder } from "./order-check.js";

const VALID_CATEGORIES = new Set(CLASSIFICATION_CATEGORIES);

// Labels for categories that are not one of the supported dealer cases.
const EXTRA_LABELS = {
  customer_error: "Customer-side issue",
  other: "Other or unclear",
  // Not a model category: a wrong-item claim whose order record shows the
  // dealer shipped exactly what was ordered (see order-check.js).
  order_matches: "Matches order record",
};

export const ORDER_MATCH_CATEGORY = "order_matches";

// True for categories that map to a supported case (defective, wrong item, late).
// Only these can produce a dealer "Pattern".
export function isCaseCategory(category) {
  return listRules().some((rule) => rule.id === category);
}

export function categoryLabel(category) {
  const rule = listRules().find((r) => r.id === category);
  if (rule) return rule.label;
  return EXTRA_LABELS[category] || "Unclassified";
}

// Jira returns descriptions as Atlassian Document Format (nested JSON).
// Flattens it to plain text. Tolerates plain strings, null and unknown nodes.
export function adfToText(node) {
  const parts = [];
  const walk = (current) => {
    if (!current) return;
    if (typeof current === "string") {
      parts.push(current);
      return;
    }
    if (Array.isArray(current)) {
      current.forEach(walk);
      return;
    }
    if (typeof current !== "object") return;
    if (current.type === "text" && typeof current.text === "string") {
      parts.push(current.text);
      return;
    }
    if (current.type === "hardBreak") {
      parts.push(" ");
      return;
    }
    walk(current.content);
    parts.push(" "); // block boundary, so paragraphs do not run together
  };
  walk(node);
  return parts.join("").replace(/\s+/g, " ").trim();
}

// The text we send for classification: the summary plus the description,
// flattened and capped. No names or other personal fields are included.
export function ticketText(fields, maxChars = 600) {
  const summary =
    typeof fields?.summary === "string" ? fields.summary.trim() : "";
  const description = adfToText(fields?.description);
  return [summary, description].filter(Boolean).join(". ").slice(0, maxChars);
}

// Small stable hash (djb2). Used so a cached classification is discarded when
// a ticket's text changes.
export function textHash(text) {
  let hash = 5381;
  const value = String(text);
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

export function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size)
    out.push(items.slice(i, i + size));
  return out;
}

// Returns the category only when it is a known category AND the confidence is
// high enough. Anything else is null (unclassified).
export function usableCategory(classification, config) {
  if (!classification || typeof classification !== "object") return null;
  const { category, confidence } = classification;
  if (typeof category !== "string" || !VALID_CATEGORIES.has(category))
    return null;
  if (!(config.USABLE_CONFIDENCE || []).includes(confidence)) return null;
  return category;
}

function levelFor(distinctCustomers, config) {
  if (distinctCustomers >= config.MIN_DISTINCT_CUSTOMERS) return "pattern";
  if (distinctCustomers === 1) return "isolated";
  return "below_threshold";
}

// Builds the per-category view for one dealer.
//   candidates:      counted tickets from collectCandidates (each has key, accountId)
//   classifications: object mapping ticket key -> { category, confidence }
//
// Rules:
//   - Each customer counts once per category.
//   - Only defective / wrong_item / late can become a "pattern".
//   - Customer-side and other/unclear tickets are shown for transparency but
//     never count toward a dealer pattern.
//   - Unclassified tickets are counted separately and never guessed into a category.
export function buildCategoryReport({
  candidates,
  classifications,
  currentKey,
  config,
}) {
  const customersByCategory = new Map();
  const ticketsByCategory = new Map();
  const categoryByKey = {};
  let unclassifiedCount = 0;

  const corroboratedByCategory = new Map(); // category -> Set(accountId), SKUs differ
  const orderCheckByKey = {};
  let suppressedCount = 0;

  for (const candidate of candidates || []) {
    const modelCategory = usableCategory(
      classifications?.[candidate.key],
      config,
    );
    if (!modelCategory) {
      unclassifiedCount += 1;
      continue;
    }

    // The case 3 gate: a wrong-item claim whose order record matches the
    // shipment is moved out of the dealer's pattern into its own bucket.
    const check = orderCheck(candidate);
    orderCheckByKey[candidate.key] = check;
    const suppressed = isSuppressedByOrder(modelCategory, check);
    const category = suppressed ? ORDER_MATCH_CATEGORY : modelCategory;
    if (suppressed) suppressedCount += 1;

    categoryByKey[candidate.key] = category;
    ticketsByCategory.set(category, (ticketsByCategory.get(category) || 0) + 1);
    if (candidate.accountId) {
      if (!customersByCategory.has(category))
        customersByCategory.set(category, new Set());
      customersByCategory.get(category).add(candidate.accountId);
      if (modelCategory === "wrong_item" && check === "mismatch") {
        if (!corroboratedByCategory.has(category))
          corroboratedByCategory.set(category, new Set());
        corroboratedByCategory.get(category).add(candidate.accountId);
      }
    }
  }

  const categories = [...CLASSIFICATION_CATEGORIES, ORDER_MATCH_CATEGORY]
    .filter((c) => ticketsByCategory.has(c))
    .map((category) => {
      const distinctCustomers = customersByCategory.get(category)?.size || 0;
      const isCase = isCaseCategory(category);
      return {
        category,
        label: categoryLabel(category),
        isCase,
        distinctCustomers,
        ticketCount: ticketsByCategory.get(category),
        level: isCase ? levelFor(distinctCustomers, config) : "info",
        // How many of these customers' claims the order records confirm.
        corroborated: corroboratedByCategory.get(category)?.size || 0,
      };
    })
    .sort((a, b) => b.distinctCustomers - a.distinctCustomers);

  const currentCategory = categoryByKey[currentKey] || null;
  const current = currentCategory
    ? categories.find((entry) => entry.category === currentCategory) || null
    : null;

  return {
    categories,
    unclassifiedCount,
    suppressedCount,
    currentCategory,
    current,
    categoryByKey,
    orderCheckByKey,
  };
}
