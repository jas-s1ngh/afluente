// Afluente panel view-model. Pure functions that turn the resolver's result
// into exactly what the panel shows. Keeping this out of the JSX means the
// wording and the thresholds are unit-tested.

export const plural = (count, word) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

const TITLES = {
  pattern: "Pattern detected",
  below_threshold: "Below pattern threshold",
  isolated: "Isolated report",
  none: "No countable reports",
};
const TONES = {
  pattern: "danger",
  below_threshold: "warning",
  isolated: "neutral",
  none: "neutral",
};
const LOZENGES = {
  pattern: "removed",
  below_threshold: "moved",
  isolated: "default",
  none: "default",
};

function sentence({ level, who, scope, days, min }) {
  switch (level) {
    case "pattern":
      return `${who} reported ${scope} in the last ${days} days.`;
    case "below_threshold":
      return `${who} reported ${scope} in the last ${days} days. A pattern needs ${min}.`;
    case "isolated":
      return `Only ${who} has reported ${scope} in the last ${days} days.`;
    default:
      return `No countable reports for this dealer in the last ${days} days.`;
  }
}

// The verdict banner at the top of the panel.
// A typed verdict is used only when THIS ticket has a usable complaint type
// that maps to a supported case. A customer-side ticket never counts toward a
// dealer pattern, and an untyped ticket falls back to the all-types count.
export function buildVerdict(result) {
  const current = result.report?.current || null;
  const typed = Boolean(current && current.isCase);
  const customerSide = Boolean(
    current && !current.isCase && current.category === "customer_error",
  );
  const days = result.windowDays;
  const min = result.minDistinctCustomers;

  // A wrong-item claim whose order record matches the shipment (case 3).
  if (current && current.category === "order_matches") {
    return {
      tone: "neutral",
      lozenge: "default",
      title: "Matches order record",
      body: "The order record shows the dealer shipped what this customer ordered, so this report does not count against the dealer.",
      typeLabel: null,
      customers: result.distinctCustomers,
      scopeLabel: "All complaint types",
      needed: min,
    };
  }

  if (customerSide) {
    return {
      tone: "neutral",
      lozenge: "default",
      title: "Customer-side issue",
      body: "This ticket looks like a customer-side issue, so it does not count toward a pattern for this dealer.",
      typeLabel: null,
      customers: result.distinctCustomers,
      scopeLabel: "All complaint types",
      needed: min,
    };
  }

  const level = typed ? current.level : result.level;
  const customers = typed
    ? current.distinctCustomers
    : result.distinctCustomers;
  const typeName = typed ? current.label.toLowerCase() : null;
  const scope = typed
    ? customers === 1
      ? `a "${typeName}" problem`
      : `"${typeName}" problems`
    : customers === 1
      ? "an issue with this dealer"
      : "issues with this dealer";

  let body = sentence({
    level,
    who: plural(customers, "customer"),
    scope,
    days,
    min,
  });
  if (typed && current.category === "wrong_item" && current.corroborated > 0) {
    body += ` ${current.corroborated} of ${customers} ${
      current.corroborated === 1 ? "is" : "are"
    } confirmed by order records.`;
  }

  return {
    tone: TONES[level] || "neutral",
    lozenge: LOZENGES[level] || "default",
    title: TITLES[level] || TITLES.none,
    body,
    typeLabel: typed ? current.label : null,
    customers,
    scopeLabel: typed ? current.label : "All complaint types",
    needed: min,
  };
}

const ORDER_STATUS = {
  match: {
    label: "Matches the order",
    lozenge: "default",
    hint: "The dealer shipped what was ordered.",
  },
  mismatch: {
    label: "Differs from the order",
    lozenge: "removed",
    hint: "The shipped item is not what was ordered.",
  },
  unknown: {
    label: "No order data",
    lozenge: "default",
    hint: "Add the ordered and shipped SKU to check this claim.",
  },
};

// The "Ordered / Shipped" card. Shown only for wrong-item claims (including
// those the gate suppressed), because that is the only claim a SKU comparison
// can confirm or contradict. Returns null when it does not apply.
export function buildOrderCheck(result) {
  const order = result.order;
  const category = result.report?.currentCategory;
  if (!order || !order.configured) return null;
  if (category !== "wrong_item" && category !== "order_matches") return null;
  const status = ORDER_STATUS[order.check] || ORDER_STATUS.unknown;
  return {
    ordered: order.orderedSku || "Not recorded",
    shipped: order.shippedSku || "Not recorded",
    productName: order.productName || null,
    ...status,
  };
}

// Snaps a bar to 10% steps (the panel can only use pre-defined widths).
// A non-zero value always shows at least a sliver.
export function fillStep(value, max) {
  if (!max || value <= 0) return 0;
  const step = Math.round(((value / max) * 100) / 10) * 10;
  return Math.min(100, Math.max(step, 10));
}

// One bar per complaint type. Bars are scaled against the larger of the
// biggest count and the pattern threshold, so a bar reaching the full width
// means "threshold met or exceeded".
export function buildBars(report, min) {
  const categories = report?.categories || [];
  if (categories.length === 0) return [];
  const max = Math.max(min, ...categories.map((c) => c.distinctCustomers));
  return categories.map((entry) => ({
    category: entry.category,
    label: entry.label,
    distinctCustomers: entry.distinctCustomers,
    isPattern: entry.level === "pattern",
    step: fillStep(entry.distinctCustomers, max),
  }));
}

// Short, plain notes under the breakdown. Only things that change how the
// numbers should be read.
export function buildNotes(result) {
  const notes = [];
  const status = result.classification?.status;
  const unclassified = result.report?.unclassifiedCount || 0;

  if (status === "unavailable") {
    notes.push(
      "Complaint types are unavailable right now, so counts include all complaint types.",
    );
  } else if (status === "partial" || unclassified > 0) {
    const count = unclassified || result.classification?.skipped || 0;
    notes.push(
      `${plural(count, "ticket")} could not be sorted into a complaint type yet and ${
        count === 1 ? "is" : "are"
      } not counted by type. Press Refresh to try again.`,
    );
  }

  const category = result.report?.currentCategory;
  if (
    (category === "wrong_item" || category === "order_matches") &&
    result.order &&
    result.order.configured === false
  ) {
    notes.push(
      "Order check is off: add the Ordered SKU and Shipped SKU fields to verify wrong-item claims.",
    );
  }

  if (result.currentExcluded) {
    notes.push(
      "This ticket was resolved as not the vendor's fault, so it is not counted.",
    );
  } else if (result.excludedCount > 0) {
    notes.push(
      `${plural(result.excludedCount, "ticket")} resolved as not the vendor's fault ${
        result.excludedCount === 1 ? "is" : "are"
      } excluded.`,
    );
  }
  if (result.unattributedCount > 0) {
    notes.push(
      `${plural(result.unattributedCount, "ticket")} with no identifiable customer ${
        result.unattributedCount === 1 ? "is" : "are"
      } not counted.`,
    );
  }
  if (result.scanLimitReached) {
    notes.push(
      "Only the most recent tickets were scanned, so the real count may be higher.",
    );
  }
  return notes;
}
