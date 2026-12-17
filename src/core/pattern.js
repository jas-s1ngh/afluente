import { ticketText } from "./categories.js";
import { normalizeFieldValue, PSEUDO, PROPERTY_ALIAS } from "./ticket-data.js";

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

// Like findFieldByName, but a team may call the field by any of several names
// (for example Vendor, Dealer or Supplier). Exactly one matching field is used;
// two different fields matching is ambiguous, and we never pick one.
export function findFieldByNames(names, wantedNames) {
  const found = new Set();
  for (const wanted of wantedNames || []) {
    const result = findFieldByName(names, wanted);
    if (result.ambiguous) return { id: null, ambiguous: true };
    if (result.id) found.add(result.id);
  }
  if (found.size === 0) return { id: null, ambiguous: false };
  if (found.size > 1) return { id: null, ambiguous: true };
  return { id: [...found][0], ambiguous: false };
}

// normalizeFieldValue lives in ticket-data.js; re-exported so existing imports keep working.
export { normalizeFieldValue };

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
function vendorFieldClause({ fieldId, schemaType, vendor }) {
  const numericId = String(fieldId || "").replace("customfield_", "");
  if (!/^\d+$/.test(numericId)) return null;
  if (schemaType === "option") return `cf[${numericId}] = ${jqlQuote(vendor)}`;
  // Search for the whole name as a phrase.
  if (schemaType === "string")
    return `cf[${numericId}] ~ ${jqlQuote('"' + vendor + '"')}`;
  return null;
}

function windowDaysOf(windowDays) {
  return Math.max(1, Math.floor(Number(windowDays) || 30));
}

export function buildVendorJql({ fieldId, schemaType, vendor, windowDays }) {
  const clause = vendorFieldClause({ fieldId, schemaType, vendor });
  if (!clause) return null;
  return `${clause} AND created >= -${windowDaysOf(windowDays)}d ORDER BY created DESC`;
}

// Every ticket in the window linked to ONE dealer, from either source: the
// custom field (when the site has one) or the stored dealer data. Fuzzy hits
// are re-checked for an exact match afterwards.
export function buildDealerJql({ fieldId, schemaType, vendor, windowDays }) {
  const clauses = [];
  const fieldClause = vendorFieldClause({ fieldId, schemaType, vendor });
  if (fieldClause) clauses.push(fieldClause);
  clauses.push(`${PROPERTY_ALIAS} = ${jqlQuote(vendor)}`);
  return `(${clauses.join(" OR ")}) AND created >= -${windowDaysOf(windowDays)}d ORDER BY created DESC`;
}

// Every ticket in the window linked to ANY dealer, from either source.
export function buildAnyDealerJql({ fieldId, windowDays }) {
  const clauses = [];
  const numericId = String(fieldId || "").replace("customfield_", "");
  if (/^\d+$/.test(numericId)) clauses.push(`cf[${numericId}] is not EMPTY`);
  clauses.push(`${PROPERTY_ALIAS} is not EMPTY`);
  return `(${clauses.join(" OR ")}) AND created >= -${windowDaysOf(windowDays)}d ORDER BY created DESC`;
}

// The Jira fields the search must return. Kept here (not inline in the
// resolver) so a test can guarantee "description" is always requested: without
// it the classifier would only ever see ticket titles.
export function searchFields(vendorFieldId, extraFieldIds = []) {
  const fields = [
    "summary",
    "description",
    "status",
    "resolution",
    "reporter",
    "created",
    "labels",
    vendorFieldId,
    ...extraFieldIds,
  ];
  return [...new Set(fields.filter(Boolean))];
}

// Groups issues by their vendor value (case-insensitive). Issues with no usable
// single vendor value are left out; they cannot be attributed to a dealer.
export function groupByVendor(issues, fieldId) {
  const groups = new Map();
  for (const issue of issues || []) {
    const vendor = normalizeFieldValue(issue.fields?.[fieldId]);
    if (!vendor) continue;
    const key = vendor.toLowerCase();
    if (!groups.has(key)) groups.set(key, { vendor, issues: [] });
    groups.get(key).issues.push(issue);
  }
  return [...groups.values()];
}

// JQL for "every ticket in the window that has any vendor recorded".
// "is not EMPTY" works for both select and text fields.
export function buildVendorPresenceJql({ fieldId, windowDays }) {
  const numericId = String(fieldId || "").replace("customfield_", "");
  if (!/^\d+$/.test(numericId)) return null;
  const days = Math.max(1, Math.floor(Number(windowDays) || 30));
  return `cf[${numericId}] is not EMPTY AND created >= -${days}d ORDER BY created DESC`;
}

// Collects the tickets that count toward a vendor's pattern, applying the
// deterministic rules. Returns the counted tickets plus what was left out.
//
// Rules (all deterministic, no AI):
//   1. Exact vendor match only (case-insensitive). Fuzzy JQL hits are dropped.
//   2. Tickets resolved with an excluded resolution are not counted.
//   3. Tickets with no identifiable customer are kept for display but their
//      accountId is null, so they never count as a customer.
export function collectCandidates({
  issues,
  vendor,
  fieldId,
  currentKey,
  config,
  orderFields = {},
}) {
  const wantedVendor = String(vendor || "")
    .trim()
    .toLowerCase();
  const excluded = new Set(
    (config.EXCLUDED_RESOLUTIONS || []).map((r) => String(r).toLowerCase()),
  );

  const candidates = [];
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

    // Rule 3: unknown customers are shown but never counted as customers.
    // A customer named in the stored dealer data wins; otherwise the reporter.
    const storedCustomer = fields[PSEUDO.customer] || null;
    const accountId = storedCustomer?.id || fields.reporter?.accountId || null;
    if (!accountId) unattributedCount += 1;

    candidates.push({
      key: issue.key,
      accountId,
      summary: fields.summary || "",
      status: fields.status?.name || "",
      created: fields.created || null,
      customerName:
        storedCustomer?.name ||
        fields.reporter?.displayName ||
        "Unknown customer",
      isCurrent: issue.key === currentKey,
      text: ticketText(fields),
      // Order-check data, when those fields exist on the ticket.
      orderedSku: orderFields.ordered
        ? normalizeFieldValue(fields[orderFields.ordered])
        : null,
      shippedSku: orderFields.shipped
        ? normalizeFieldValue(fields[orderFields.shipped])
        : null,
      productName: orderFields.product
        ? normalizeFieldValue(fields[orderFields.product])
        : null,
    });
  }

  return { candidates, excludedCount, unattributedCount, currentExcluded };
}

// Counts the pattern for one vendor from a list of Jira issues (all complaint
// types together). Customers are counted ONCE each, and a "pattern" needs at
// least MIN_DISTINCT_CUSTOMERS distinct customers.
export function summarizePattern({
  issues,
  vendor,
  fieldId,
  currentKey,
  config,
}) {
  const { candidates, excludedCount, unattributedCount, currentExcluded } =
    collectCandidates({ issues, vendor, fieldId, currentKey, config });

  const customers = new Set(
    candidates.filter((c) => c.accountId).map((c) => c.accountId),
  );
  const distinctCustomers = customers.size;

  let level;
  if (distinctCustomers >= config.MIN_DISTINCT_CUSTOMERS) level = "pattern";
  else if (distinctCustomers === 1) level = "isolated";
  else if (distinctCustomers === 0) level = "none";
  else level = "below_threshold";

  const rows = candidates.map((c) => ({
    key: c.key,
    summary: c.summary,
    status: c.status,
    created: c.created,
    customerName: c.customerName,
    isCurrent: c.isCurrent,
  }));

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
