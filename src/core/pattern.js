// Afluente core logic (Layer 1). Everything here is a PURE function: no Forge
// calls, no network. That keeps it deterministic and easy to unit test.
//
// Design rule enforced throughout: when the data is missing or ambiguous we
// return "unavailable" results and never guess. A wrong pattern accusation
// against an innocent vendor is worse than showing nothing.

// Finds the custom field whose NAME matches `wantedName`.
// `names` is the id -> display-name map Jira returns with expand=names.
// Returns { id, ambiguous }:
//   - exactly one match      -> { id: "customfield_10050", ambiguous: false }
//   - no match               -> { id: null, ambiguous: false }
//   - two or more same-named -> { id: null, ambiguous: true } (we will not pick one)
export function findFieldByName(names, wantedName) {
  const wanted = String(wantedName || "")
    .trim()
    .toLowerCase();
  const matches = Object.entries(names || {})
    .filter(
      ([id, name]) =>
        id.startsWith("customfield_") &&
        String(name).trim().toLowerCase() === wanted,
    )
    .map(([id]) => id);

  if (matches.length === 0) return { id: null, ambiguous: false };
  if (matches.length > 1) return { id: null, ambiguous: true };
  return { id: matches[0], ambiguous: false };
}

// Turns a raw Jira custom field value into a plain trimmed string, or null.
// Handles text fields ("Acme"), select fields ({ value: "Acme" }), user-like
// objects, and single-item arrays. Multi-value fields return null because a
// ticket linked to several vendors cannot be attributed to one of them.
export function normalizeFieldValue(raw) {
  if (raw === null || raw === undefined) return null;

  if (Array.isArray(raw)) {
    if (raw.length !== 1) return null;
    return normalizeFieldValue(raw[0]);
  }

  if (typeof raw === "string" || typeof raw === "number") {
    const text = String(raw).trim();
    return text ? text : null;
  }

  if (typeof raw === "object") {
    const candidate = raw.value ?? raw.name ?? raw.displayName;
    if (typeof candidate === "string") {
      const text = candidate.trim();
      return text ? text : null;
    }
  }

  return null;
}

// Wraps text as a JQL string literal: "..." with backslashes and quotes escaped.
function jqlQuote(text) {
  const cleaned = String(text).replace(/[\r\n]+/g, " ");
  return '"' + cleaned.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

// Builds the JQL that finds tickets for the same vendor inside the time window.
// Jira text fields only support the "~" (contains) operator while select fields
// support "=", so the operator depends on the field's schema type.
// Returns null when the field type is unsupported (we then report unavailable).
//
// NOTE: "~" is a fuzzy text match, so callers MUST re-check results for an
// exact match (summarizePattern does this). The JQL only narrows the search.
export function buildVendorJql({ fieldId, schemaType, vendor, windowDays }) {
  const numericId = String(fieldId || "").replace("customfield_", "");
  if (!/^\d+$/.test(numericId)) return null;

  const days = Math.max(1, Math.floor(Number(windowDays) || 30));

  let clause;
  if (schemaType === "option") {
    clause = `cf[${numericId}] = ${jqlQuote(vendor)}`;
  } else if (schemaType === "string") {
    // Search for the whole name as a phrase.
    clause = `cf[${numericId}] ~ ${jqlQuote('"' + vendor + '"')}`;
  } else {
    return null;
  }

  return `${clause} AND created >= -${days}d ORDER BY created DESC`;
}

// Counts the pattern for one vendor from a list of Jira issues.
//
// Rules (all deterministic, no AI):
//   1. Exact vendor match only (case-insensitive). Fuzzy JQL hits are dropped.
//   2. Tickets resolved with an excluded resolution are not counted.
//   3. Customers are counted ONCE each (by reporter accountId).
//   4. Tickets with no identifiable customer are never counted as a customer.
//   5. A "pattern" needs at least MIN_DISTINCT_CUSTOMERS distinct customers.
export function summarizePattern({
  issues,
  vendor,
  fieldId,
  currentKey,
  config,
}) {
  const wantedVendor = String(vendor || "")
    .trim()
    .toLowerCase();
  const excluded = new Set(
    (config.EXCLUDED_RESOLUTIONS || []).map((r) => String(r).toLowerCase()),
  );

  const customers = new Set();
  const rows = [];
  let excludedCount = 0;
  let unattributedCount = 0;
  let currentExcluded = false;

  for (const issue of issues || []) {
    const fields = issue.fields || {};

    // Rule 1: exact vendor match.
    const issueVendor = normalizeFieldValue(fields[fieldId]);
    if (!issueVendor || issueVendor.toLowerCase() !== wantedVendor) continue;

    // Rule 2: resolved as "not the vendor's fault".
    const resolutionName = fields.resolution?.name || null;
    const isExcluded =
      resolutionName !== null && excluded.has(resolutionName.toLowerCase());
    if (isExcluded) {
      excludedCount += 1;
      if (issue.key === currentKey) currentExcluded = true;
      continue;
    }

    // Rules 3 and 4: distinct customers only; unknown customers never count.
    const accountId = fields.reporter?.accountId || null;
    if (accountId) {
      customers.add(accountId);
    } else {
      unattributedCount += 1;
    }

    rows.push({
      key: issue.key,
      summary: fields.summary || "",
      status: fields.status?.name || "",
      created: fields.created || null,
      customerName: fields.reporter?.displayName || "Unknown customer",
      isCurrent: issue.key === currentKey,
    });
  }

  const distinctCustomers = customers.size;

  // Rule 5: classify the result.
  let level;
  if (distinctCustomers >= config.MIN_DISTINCT_CUSTOMERS) level = "pattern";
  else if (distinctCustomers === 1) level = "isolated";
  else if (distinctCustomers === 0) level = "none";
  else level = "below_threshold";

  return {
    vendor,
    level,
    distinctCustomers,
    ticketCount: rows.length,
    excludedCount,
    unattributedCount,
    currentCounted: rows.some((r) => r.isCurrent),
    currentExcluded,
    minDistinctCustomers: config.MIN_DISTINCT_CUSTOMERS,
    windowDays: config.WINDOW_DAYS,
    rows: rows.slice(0, config.MAX_ROWS_RETURNED),
    rowsTruncated: rows.length > config.MAX_ROWS_RETURNED,
  };
}
