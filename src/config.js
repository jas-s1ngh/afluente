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
  // A team may already call this field something else. Any ONE of these names
  // is accepted (two different fields matching is treated as ambiguous).
  VENDOR_FIELD_NAMES: ["Vendor", "Dealer", "Supplier"],

  // Order check (the case 3 safeguard). All three are plain text fields on the
  // ticket, filled by an order integration, automation or an agent.
  // The SKU fields are what the gate compares; the product name is display only.
  // If the two SKU fields do not exist the gate stays off and says so.
  ORDERED_SKU_FIELD_NAME: "Ordered SKU",
  SHIPPED_SKU_FIELD_NAME: "Shipped SKU",
  PRODUCT_NAME_FIELD_NAME: "Product name",

  // Only tickets created within this many days count toward a pattern.
  WINDOW_DAYS: 90,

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

  // Complaint classification (Layer 2). The model only sorts free text into a
  // fixed list of categories; the app does all counting.
  // Only answers with one of these confidence levels are used. A "low"
  // confidence answer is treated as unclassified, never as a guess.
  USABLE_CONFIDENCE: ["high", "medium"],
  // Tickets sent to the classifier per request (the Lambda allows at most 25).
  CLASSIFY_BATCH_SIZE: 25,
  // Tickets not yet classified that we classify on one panel load. The rest
  // are picked up on the next Refresh. The current ticket always goes first.
  MAX_CLASSIFY_PER_LOAD: 50,
  // Give up on the classifier after this long and show counts without types.
  CLASSIFY_TIMEOUT_MS: 18000,
  // How many cache lookups run at once.
  CACHE_READ_CHUNK: 20,

  // Dealer overview page and the Rovo agent.
  // Tickets scanned across ALL dealers in the window.
  OVERVIEW_MAX_ISSUES: 300,
  // Tickets sorted into complaint types on one overview load (the rest are
  // picked up on the next Refresh).
  OVERVIEW_MAX_CLASSIFY: 75,
  // Give up on the analyst after this long (the agent then answers with plain figures).
  ANALYZE_TIMEOUT_MS: 15000,
  // Evidence rows kept per dealer.
  OVERVIEW_TICKETS_PER_DEALER: 10,
  // Dealers returned to the page, and dealers/tickets kept in the analyst snapshot.
  OVERVIEW_MAX_DEALERS: 30,
  SNAPSHOT_MAX_DEALERS: 15,
  SNAPSHOT_TICKETS_PER_DEALER: 6,
};
