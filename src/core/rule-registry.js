// Afluente's case registry keeps each fulfillment-problem matcher independent.
// The classifier supplies one normalized category; these deterministic rules
// decide which supported case that category represents. This file does not
// infer a vendor, validate an order, or count customers.

// These values are the shared contract for the classifier and the rule
// registry. Keep them small and explicit so malformed or novel model output
// cannot silently activate a rule.
export const CLASSIFICATION_CATEGORIES = Object.freeze([
  "defective",
  "wrong_item",
  "late",
  "missing_items",
  "customer_error",
  "other",
]);

// Case matchers receive only a validated category. A matcher returns true only
// for its exact category; it must not inspect free text or guess from context.
const RULES = Object.freeze([
  Object.freeze({
    id: "defective",
    caseNumber: 1,
    label: "Defective item",
    matches: (category) => category === "defective",
  }),
  Object.freeze({
    id: "wrong_item",
    caseNumber: 2,
    label: "Wrong item received",
    matches: (category) => category === "wrong_item",
  }),
  Object.freeze({
    id: "late",
    caseNumber: 4,
    label: "Late delivery",
    matches: (category) => category === "late",
  }),
  Object.freeze({
    id: "missing_items",
    caseNumber: 5,
    label: "Missing items",
    matches: (category) => category === "missing_items",
  }),
]);

const VALID_CATEGORIES = new Set(CLASSIFICATION_CATEGORIES);

// Returns the independent cases that match a trusted enum value. Unknown,
// absent, or malformed values deliberately produce no matches.
export function matchRules(category) {
  if (typeof category !== "string" || !VALID_CATEGORIES.has(category)) {
    return [];
  }

  return RULES.filter((rule) => rule.matches(category)).map(
    ({ matches, ...rule }) => ({
      ...rule,
    }),
  );
}

// Expose rule metadata for documentation and tests without exposing mutable
// internal matcher functions to callers.
export function listRules() {
  return RULES.map(({ matches, ...rule }) => ({ ...rule }));
}
