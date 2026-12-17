// Afluente sample data. Pure: builds what to create, never calls Jira itself.
//
// A realistic spread of dealers and complaint types, so a fresh install can be
// explored in one click: patterns of each supported type, a watch case, a
// genuine wrong-item pattern confirmed by order records, and false wrong-item
// claims that the order check filters out.
//
// Every ticket carries the label "afluente-sample" so the sample can be
// removed in one click, and the dealer link is stored on the ticket itself,
// so nothing has to be configured in Jira first.

import { buildDealerProperty } from "./ticket-data.js";

export const SAMPLE_LABEL = "afluente-sample";

// expect = the complaint type a correct classifier should give. It is used by
// tests only and is never written to Jira.
const T = (
  dealer,
  customer,
  summary,
  description,
  product,
  ordered,
  shipped,
  expect,
) => ({
  dealer,
  customer,
  summary,
  description,
  product,
  ordered,
  shipped,
  expect,
});

export const SAMPLE_TICKETS = [
  // Acme Supply: three customers report defective items (a pattern), one late delivery.
  T(
    "Acme Supply",
    "Maria Santos",
    "Cracked lamp base on arrival",
    "The ceramic lamp arrived with a cracked base and won't stay upright.",
    "Ceramic table lamp",
    "LAMP-CER-01",
    "LAMP-CER-01",
    "defective",
  ),
  T(
    "Acme Supply",
    "Liam O'Connor",
    "Glass lid shattered in the box",
    "The glass lid for the casserole dish was shattered when I opened the box.",
    "Glass casserole dish",
    "DISH-GL-02",
    "DISH-GL-02",
    "defective",
  ),
  T(
    "Acme Supply",
    "Aisha Khan",
    "Kettle stopped working after one day",
    "The kettle stopped heating after one day and now it won't turn on at all.",
    "Electric kettle",
    "KETTLE-EL-03",
    "KETTLE-EL-03",
    "defective",
  ),
  T(
    "Acme Supply",
    "Daniel Weber",
    "Parcel is two weeks late",
    "My order was due two weeks ago and it still hasn't arrived. The tracking hasn't moved.",
    "Wooden shelf",
    "SHELF-WD-04",
    "SHELF-WD-04",
    "late",
  ),

  // Zenith Goods: one genuine wrong item, one false claim the order record disproves.
  T(
    "Zenith Goods",
    "Sofia Rossi",
    "I think I received the wrong mug",
    "I ordered a blue mug but I think you sent me the wrong item.",
    "Blue ceramic mug",
    "MUG-BLUE",
    "MUG-BLUE",
    "wrong_item",
  ),
  T(
    "Zenith Goods",
    "Noah Fischer",
    "Plate arrived instead of a bowl",
    "I ordered a ceramic bowl and you sent me a plate. This is the wrong item.",
    "Ceramic bowl",
    "BOWL-01",
    "PLATE-01",
    "wrong_item",
  ),

  // Northwind Parts: three customers report late deliveries (a pattern).
  T(
    "Northwind Parts",
    "Priya Nair",
    "Still waiting for my order",
    "I placed this order three weeks ago and it still has not been delivered.",
    "Brake pad set",
    "BRK-PAD-11",
    "BRK-PAD-11",
    "late",
  ),
  T(
    "Northwind Parts",
    "Tomas Novak",
    "Delivery is very late",
    "The delivery date was last week and nothing has arrived. I need it urgently.",
    "Oil filter",
    "OIL-FLT-22",
    "OIL-FLT-22",
    "late",
  ),
  T(
    "Northwind Parts",
    "Hannah Lee",
    "Order did not arrive on time",
    "My package was promised in 5 days. It has been 20 days and it hasn't arrived.",
    "Wiper blades",
    "WIP-BLD-33",
    "WIP-BLD-33",
    "late",
  ),

  // Bluepeak Trading: three genuine wrong items (confirmed by order records) plus one false claim.
  T(
    "Bluepeak Trading",
    "Chen Wei",
    "Received a fleece instead of a jacket",
    "I ordered the grey rain jacket but received a black fleece. This is not what I ordered.",
    "Grey rain jacket",
    "JACKET-GREY",
    "FLEECE-BLK",
    "wrong_item",
  ),
  T(
    "Bluepeak Trading",
    "Elena Petrova",
    "Phone case is for a different phone",
    "I ordered a case for the Pixel 8 and got one for a different phone. Wrong item sent.",
    "Pixel 8 phone case",
    "CASE-PX8",
    "CASE-IP15",
    "wrong_item",
  ),
  T(
    "Bluepeak Trading",
    "Marcus Brown",
    "Different backpack arrived",
    "The backpack I received is a different model from the one I ordered.",
    "Trail backpack 20L",
    "BAG-TRAIL-20",
    "BAG-CITY-15",
    "wrong_item",
  ),
  T(
    "Bluepeak Trading",
    "Olivia Martin",
    "Wrong sneakers sent?",
    "I think you sent the wrong item, these are not the shoes I wanted.",
    "White running shoes",
    "SHOE-RUN-WH",
    "SHOE-RUN-WH",
    "wrong_item",
  ),

  // Cedar Home Supply: three customers report items missing from their orders (a pattern).
  T(
    "Cedar Home Supply",
    "Grace Okafor",
    "Only one of two chairs arrived",
    "My order was for a set of two chairs but only one chair was in the box. The second chair is missing.",
    "Oak dining chair (set of 2)",
    "CHAIR-OAK-2",
    "CHAIR-OAK-2",
    "missing_items",
  ),
  T(
    "Cedar Home Supply",
    "Ivan Petrov",
    "Screws and brackets missing from shelf kit",
    "The shelf arrived but the box has no screws or brackets. The parts are missing so I can't assemble it.",
    "Wall shelf kit",
    "SHELF-KIT-5",
    "SHELF-KIT-5",
    "missing_items",
  ),
  T(
    "Cedar Home Supply",
    "Amara Diallo",
    "Charging cable missing from the box",
    "The headphones arrived but there is no charging cable in the package. It should have come with one.",
    "Wireless headphones",
    "HDPH-BT-9",
    "HDPH-BT-9",
    "missing_items",
  ),

  // Orbit Wholesale: two defective reports (one short of a pattern) and one customer mistake.
  T(
    "Orbit Wholesale",
    "James Carter",
    "Blender won't start",
    "The blender motor doesn't start at all. It is dead out of the box.",
    "Countertop blender",
    "BLEND-700",
    "BLEND-700",
    "defective",
  ),
  T(
    "Orbit Wholesale",
    "Fatima Al-Sayed",
    "Speaker crackles and cuts out",
    "The speaker crackles and cuts out after a few minutes. It looks faulty.",
    "Bluetooth speaker",
    "SPK-BT-12",
    "SPK-BT-12",
    "defective",
  ),
  T(
    "Orbit Wholesale",
    "Lucas Moreau",
    "Ordered the wrong size by mistake",
    "I ordered the 500ml bottle but I actually needed the 750ml. My mistake, can I exchange it?",
    "Steel water bottle 500ml",
    "BOTTLE-500",
    "BOTTLE-500",
    "customer_error",
  ),
];

export const SAMPLE_DEALER_COUNT = new Set(SAMPLE_TICKETS.map((t) => t.dealer))
  .size;

// A minimal Atlassian Document Format body for the description.
export function adfDoc(text) {
  return {
    type: "doc",
    version: 1,
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

// What to send to Jira to create one sample ticket (without the issue type).
export function sampleIssueFields(ticket, projectKey, issueTypeId) {
  return {
    project: { key: projectKey },
    issuetype: { id: issueTypeId },
    summary: ticket.summary,
    description: adfDoc(ticket.description),
    labels: [SAMPLE_LABEL],
  };
}

// The stored dealer data for one sample ticket.
export function sampleProperty(ticket) {
  return buildDealerProperty({
    vendor: ticket.dealer,
    orderedSku: ticket.ordered,
    shippedSku: ticket.shipped,
    productName: ticket.product,
    customer: ticket.customer,
  });
}

// Picks the issue type to create tickets with. Prefers ordinary work types,
// never a sub-task. Returns { id, name } or null.
const PREFERRED_TYPES = [
  "task",
  "bug",
  "story",
  "submit a request or incident",
  "service request",
];
export function pickIssueType(issueTypes) {
  const usable = (issueTypes || []).filter((t) => t && !t.subtask && t.id);
  for (const wanted of PREFERRED_TYPES) {
    const match = usable.find(
      (t) => String(t.name || "").toLowerCase() === wanted,
    );
    if (match) return { id: match.id, name: match.name };
  }
  return usable[0] ? { id: usable[0].id, name: usable[0].name } : null;
}

// A short, readable reason from a Jira error response, so a failed create can
// say what Jira objected to (for example a required field) instead of a code.
export function summarizeJiraError(text, status) {
  try {
    const body = JSON.parse(text);
    const parts = [
      ...(Array.isArray(body.errorMessages) ? body.errorMessages : []),
      ...Object.values(
        body.errors && typeof body.errors === "object" ? body.errors : {},
      ),
    ].filter((p) => typeof p === "string" && p);
    if (parts.length)
      return `${parts.join("; ").slice(0, 200)} (HTTP ${status})`;
  } catch {
    // not JSON; fall through
  }
  return `Jira refused the request (HTTP ${status}).`;
}

export function isValidProjectKey(key) {
  return typeof key === "string" && /^[A-Z][A-Z0-9_]{1,9}$/.test(key);
}
