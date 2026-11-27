// Afluente configuration.
//
// For the hackathon build these values are hardcoded on purpose: one clear,
// documented setup that judges can reproduce. They live in ONE place so a
// future admin settings page only has to replace this file's values.

export const CONFIG = {
  // The NAME of the Jira custom field that links a ticket to its dealer/vendor.
  // Afluente looks this up by name on each ticket. If the field does not exist
  // (or is ambiguous), the app shows an honest "unavailable" message instead
  // of guessing. This is a deliberate design rule, never an AI fallback.
  VENDOR_FIELD_NAME: "Vendor",

  // Only tickets created within this many days count toward a pattern.
  WINDOW_DAYS: 30,

  // A pattern needs this many DISTINCT customers. One customer filing several
  // tickets (true or false) still counts once, so a single person can never
  // manufacture a pattern against a dealer.
  MIN_DISTINCT_CUSTOMERS: 3,

  // Tickets an agent resolved with one of these resolutions are NOT counted:
  // the agent has already judged the claim as not the vendor's fault.
  // Matching is case-insensitive.
  EXCLUDED_RESOLUTIONS: [
    "Customer Error",
    "Not a Vendor Issue",
    "Declined",
    "Won't Do",
    "Duplicate",
    "Cannot Reproduce",
  ],

  // Safety limits so one panel load stays fast and inside Forge time limits.
  PAGE_SIZE: 100,
  MAX_ISSUES_SCANNED: 200,
  MAX_ROWS_RETURNED: 25,
};
