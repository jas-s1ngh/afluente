// Afluente ticket data layer. Pure functions.
//
// Where a ticket's dealer link comes from. Two sources, one rule:
//   1. A custom field on the ticket (for teams that already track a vendor).
//   2. App-owned data stored on the ticket itself (the "afluente" issue
//      property): needs no admin setup, no screens and no custom fields.
// If both exist, the custom field wins. If neither exists the ticket is
// unlinked, and Afluente never guesses a dealer from the ticket text.
//
// Everything downstream (counting, order check, overview, agent) reads the
// same normalised shape, so adding a source never changes the rules.

export const PROPERTY_KEY = "afluente";
// The name used to search the property in JQL (declared in the manifest).
export const PROPERTY_ALIAS = "afluenteDealer";

// Names of the normalised values placed on each issue's fields.
export const PSEUDO = Object.freeze({
  vendor: "__vendor",
  ordered: "__ordered",
  shipped: "__shipped",
  product: "__product",
  customer: "__customer",
});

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

// The app-owned data on a ticket, or null. Jira returns issue properties as a
// map of property key -> stored value.
export function readDealerProperty(issue) {
  const value = issue?.properties?.[PROPERTY_KEY];
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

// A customer named in the stored data. Identity ignores case and spacing, so
// "Maria  Santos" and "maria santos" are the same customer.
export function normalizeCustomer(value) {
  const name = normalizeFieldValue(value);
  if (!name) return null;
  return { id: `cust:${name.toLowerCase().replace(/\s+/g, " ")}`, name };
}

// Returns a copy of the issue with the normalised dealer data placed on
// fields.__vendor, __ordered, __shipped, __product and __customer.
// ids: { vendor, ordered, shipped, product } custom field ids (any may be null).
export function normalizeIssueData(issue, ids = {}) {
  const fields = issue?.fields || {};
  const stored = readDealerProperty(issue);

  const pick = (fieldId, storedValue) => {
    const fromField = fieldId ? normalizeFieldValue(fields[fieldId]) : null;
    return fromField || normalizeFieldValue(storedValue) || null;
  };

  return {
    ...issue,
    fields: {
      ...fields,
      [PSEUDO.vendor]: pick(ids.vendor, stored?.vendor),
      [PSEUDO.ordered]: pick(ids.ordered, stored?.orderedSku),
      [PSEUDO.shipped]: pick(ids.shipped, stored?.shippedSku),
      [PSEUDO.product]: pick(ids.product, stored?.productName),
      [PSEUDO.customer]: normalizeCustomer(stored?.customer),
    },
  };
}

// Matches a chosen dealer against the dealers that already exist, ignoring
// case, and returns the existing spelling. Returns null for anything that is
// not an existing dealer, so only real dealers can be linked from the panel.
export function chooseDealer(wanted, dealerNames) {
  const target = normalizeFieldValue(wanted)?.toLowerCase();
  if (!target) return null;
  return (
    (dealerNames || []).find((name) => String(name).toLowerCase() === target) ||
    null
  );
}

// The dealer names found in a set of normalised issues, most tickets first.
export function dealerNamesFrom(issues) {
  const counts = new Map();
  for (const issue of issues || []) {
    const name = issue?.fields?.[PSEUDO.vendor];
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
}

// The stored data for a ticket, in the shape written to the property.
// Empty values are left out.
export function buildDealerProperty({
  vendor,
  orderedSku,
  shippedSku,
  productName,
  customer,
}) {
  const out = {};
  const put = (key, value) => {
    const text = normalizeFieldValue(value);
    if (text) out[key] = text;
  };
  put("vendor", vendor);
  put("orderedSku", orderedSku);
  put("shippedSku", shippedSku);
  put("productName", productName);
  put("customer", customer);
  return out;
}
