// Afluente order check (the case 3 safeguard). Pure functions.
//
// A customer's complaint is a claim. The order record is the evidence. For a
// "wrong item" complaint the question is simply: did the dealer ship what the
// customer ordered?
//
//   match    - ordered SKU equals shipped SKU. The dealer sent what was ordered,
//              so a wrong-item claim is NOT counted against the dealer.
//   mismatch - they differ. The record corroborates the claim.
//   unknown  - either SKU is missing. We neither suppress nor corroborate.
//              The claim still counts, flagged as unverified.
//
// Missing data never accuses or excuses anyone.

// Normalises a SKU for comparison: trimmed, upper-case, inner spaces collapsed.
// Returns null for empty or non-text values.
export function normalizeSku(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim().replace(/\s+/g, " ").toUpperCase();
  return text ? text : null;
}

export function orderCheck({ orderedSku, shippedSku }) {
  const ordered = normalizeSku(orderedSku);
  const shipped = normalizeSku(shippedSku);
  if (!ordered || !shipped) return "unknown";
  return ordered === shipped ? "match" : "mismatch";
}

// Only wrong-item claims are checked against the order record. A defective or
// late item can still have matching SKUs, so those are never suppressed here.
export function isSuppressedByOrder(category, check) {
  return category === "wrong_item" && check === "match";
}
