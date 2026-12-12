// Afluente dealer overview. Pure functions: no Forge calls, no network.
//
// Takes the tickets already grouped by dealer plus the complaint-type answers
// and produces: one summary per dealer, ranked by how serious the pattern is;
// page-wide totals; and a compact, anonymised snapshot for the analyst.
//
// Everything is counted exactly as in the single-ticket panel (distinct
// customers per type, the order-check gate, no guessing), because it reuses
// the same report builder.

import { buildCategoryReport, categoryLabel } from "./categories.js";

const SEVERITY_RANK = { pattern: 0, watch: 1, clear: 2 };

// groups: [{ vendor, candidates, excludedCount }]
// classifications: { [ticketKey]: { category, confidence } }
export function summarizeDealers({ groups, classifications, config }) {
  // Customers get short anonymous references (C1, C2, ...) so nothing personal
  // has to be sent anywhere for analysis.
  const customerRefs = new Map();
  const refFor = (accountId) => {
    if (!accountId) return null;
    if (!customerRefs.has(accountId))
      customerRefs.set(accountId, `C${customerRefs.size + 1}`);
    return customerRefs.get(accountId);
  };

  const dealers = (groups || []).map((group) => {
    const report = buildCategoryReport({
      candidates: group.candidates,
      classifications,
      currentKey: null,
      config,
    });

    const customers = new Set(
      group.candidates.filter((c) => c.accountId).map((c) => c.accountId),
    );
    const caseTypes = report.categories.filter((c) => c.isCase);
    const patternTypes = caseTypes.filter((c) => c.level === "pattern");
    const watchTypes = caseTypes.filter((c) => c.level === "below_threshold");
    const severity = patternTypes.length
      ? "pattern"
      : watchTypes.length
        ? "watch"
        : "clear";

    const tickets = group.candidates
      .slice(0, config.OVERVIEW_TICKETS_PER_DEALER)
      .map((c) => {
        const category = report.categoryByKey[c.key] || null;
        return {
          key: c.key,
          summary: c.summary,
          status: c.status,
          created: c.created,
          customerName: c.customerName,
          customerRef: refFor(c.accountId),
          category,
          categoryLabel: category ? categoryLabel(category) : null,
          orderCheck: report.orderCheckByKey[c.key] || null,
        };
      });

    return {
      vendor: group.vendor,
      severity,
      ticketCount: group.candidates.length,
      distinctCustomers: customers.size,
      patternTypeCount: patternTypes.length,
      topCustomers: Math.max(0, ...caseTypes.map((c) => c.distinctCustomers)),
      types: report.categories,
      suppressedCount: report.suppressedCount,
      unclassifiedCount: report.unclassifiedCount,
      excludedCount: group.excludedCount || 0,
      tickets,
      ticketsTruncated: group.candidates.length > tickets.length,
    };
  });

  // Most serious first: more pattern types, then more customers behind the
  // worst type, then more customers overall, then name.
  dealers.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      b.patternTypeCount - a.patternTypeCount ||
      b.topCustomers - a.topCustomers ||
      b.distinctCustomers - a.distinctCustomers ||
      a.vendor.localeCompare(b.vendor),
  );

  const totals = {
    dealers: dealers.length,
    dealersWithPattern: dealers.filter((d) => d.severity === "pattern").length,
    dealersOnWatch: dealers.filter((d) => d.severity === "watch").length,
    tickets: dealers.reduce((sum, d) => sum + d.ticketCount, 0),
    unclassified: dealers.reduce((sum, d) => sum + d.unclassifiedCount, 0),
    falseClaimsFiltered: dealers.reduce((sum, d) => sum + d.suppressedCount, 0),
    excluded: dealers.reduce((sum, d) => sum + d.excludedCount, 0),
  };

  return {
    dealers: dealers.slice(0, config.OVERVIEW_MAX_DEALERS),
    dealersTruncated: dealers.length > config.OVERVIEW_MAX_DEALERS,
    totals,
  };
}

// A compact picture of the overview for the analyst. Only short ticket titles
// and anonymous customer references; no names, emails or descriptions.
export function buildSnapshot(overview, config) {
  const dealers = (overview.dealers || [])
    .slice(0, config.SNAPSHOT_MAX_DEALERS)
    .map((d) => ({
      vendor: d.vendor,
      severity: d.severity,
      tickets: d.ticketCount,
      customers: d.distinctCustomers,
      falseClaimsFiltered: d.suppressedCount,
      notYetSorted: d.unclassifiedCount,
      types: d.types.map((t) => ({
        type: t.label,
        customers: t.distinctCustomers,
        level: t.level,
        confirmedByOrderRecords: t.corroborated || 0,
      })),
      recent: d.tickets
        .slice(0, config.SNAPSHOT_TICKETS_PER_DEALER)
        .map((t) => ({
          key: t.key,
          title: String(t.summary || "").slice(0, 100),
          type: t.categoryLabel,
          orderCheck: t.orderCheck,
          customer: t.customerRef,
        })),
    }));

  return {
    windowDays: config.WINDOW_DAYS,
    threshold: config.MIN_DISTINCT_CUSTOMERS,
    totals: overview.totals,
    dealers,
  };
}

// The answer used when the language model is unavailable: the same facts,
// stated plainly, so an agent can still respond. Never invents anything.
export function plainSummary(overview, config) {
  const { totals, dealers } = overview;
  if (!dealers || dealers.length === 0) {
    return `No dealers with recorded complaints in the last ${config.WINDOW_DAYS} days.`;
  }
  const lines = [
    `${totals.dealersWithPattern} of ${totals.dealers} dealers show a pattern in the last ${config.WINDOW_DAYS} days (a pattern needs ${config.MIN_DISTINCT_CUSTOMERS} distinct customers with the same complaint type).`,
  ];
  for (const d of dealers.slice(0, config.SNAPSHOT_MAX_DEALERS)) {
    const types = d.types
      .filter((t) => t.isCase)
      .map((t) => `${t.label}: ${t.distinctCustomers}`)
      .join(", ");
    lines.push(
      `${d.vendor} (${d.severity}): ${d.ticketCount} tickets${types ? `; ${types}` : ""}.`,
    );
  }
  if (totals.falseClaimsFiltered > 0) {
    lines.push(
      `${totals.falseClaimsFiltered} wrong-item claims were filtered because the order record matches the shipment.`,
    );
  }
  return lines.join("\n");
}
