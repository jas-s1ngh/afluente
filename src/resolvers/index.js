import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { CONFIG } from "../config";
import {
  findFieldByName,
  normalizeFieldValue,
  buildVendorJql,
  summarizePattern,
  collectCandidates,
  searchFields,
  groupByVendor,
  buildVendorPresenceJql,
} from "../core/pattern";
import { summarizeDealers } from "../core/overview";
import { buildCategoryReport, categoryLabel } from "../core/categories";
import { classifyCandidates, withTimeout } from "../core/classify-flow";

const resolver = new Resolver();

// Fetches up to MAX_ISSUES_SCANNED issues for a JQL query, following Jira's
// token-based pagination. Runs as the current user (.asUser()), so agents only
// ever see tickets they already have permission to view.
async function searchIssues(
  jql,
  fieldId,
  extraFieldIds = [],
  maxIssues = CONFIG.MAX_ISSUES_SCANNED,
) {
  const collected = [];
  let nextPageToken = null;

  while (collected.length < maxIssues) {
    const body = {
      jql,
      maxResults: CONFIG.PAGE_SIZE,
      fields: searchFields(fieldId, extraFieldIds),
    };
    if (nextPageToken) body.nextPageToken = nextPageToken;

    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `Jira search failed (${res.status}): ${text.slice(0, 200)}`,
      );
    }

    const data = await res.json();
    collected.push(...(data.issues || []));

    if (!data.nextPageToken) return { issues: collected, truncated: false };
    nextPageToken = data.nextPageToken;
  }

  // We stopped at the safety cap while more results existed. Counts are then a
  // lower bound, which errs on the safe side (never over-accuses a vendor).
  return { issues: collected, truncated: true };
}

// Builds the classifier call. Returns null when the Lambda is not configured,
// which makes the flow report "unavailable" instead of failing.
function buildPostBatch() {
  const proxyUrl = process.env.AFLUENTE_PROXY_URL;
  const proxySecret = process.env.AFLUENTE_PROXY_SECRET;
  if (!proxyUrl || !proxySecret) return null;

  return async (tickets) => {
    const res = await withTimeout(
      api.fetch(proxyUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-afluente-secret": proxySecret,
        },
        body: JSON.stringify({ tickets }),
      }),
      CONFIG.CLASSIFY_TIMEOUT_MS,
    );
    if (!res.ok) throw new Error(`Classifier returned HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !Array.isArray(data.results)) {
      throw new Error("Classifier returned an unexpected response");
    }
    return data.results;
  };
}

// What the panel needs for the "Ordered / Shipped" card of the current ticket.
function buildOrderSummary(candidates, issueKey, configured, report) {
  const current = candidates.find((c) => c.key === issueKey);
  return {
    configured,
    orderedSku: current?.orderedSku || null,
    shippedSku: current?.shippedSku || null,
    productName: current?.productName || null,
    check: report?.orderCheckByKey?.[issueKey] || "unknown",
  };
}

// getPattern: the single call the panel makes.
//
// Returns { state, ... } where state is one of:
//   "not_configured"  - no SKU/vendor field on this ticket (honest unavailable)
//   "ambiguous_field" - several fields share the configured name (we won't guess)
//   "unsupported_field" - field exists but is a type we cannot search safely
//   "no_value"        - field exists but this ticket has no vendor recorded
//   "ok"              - pattern summary included
//   "error"           - something failed; message explains
resolver.define("getPattern", async (req) => {
  const issueKey =
    req.payload?.issueKey || req.context?.extension?.issue?.key || null;

  if (!issueKey) {
    return { state: "error", message: "No issue key provided." };
  }

  try {
    // expand=names,schema gives us field display names and types using only
    // normal issue-view permission (no admin permission needed).
    const issueRes = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=*all&expand=names,schema`,
      );

    if (!issueRes.ok) {
      console.error(`Could not read ${issueKey}: HTTP ${issueRes.status}`);
      return {
        state: "error",
        message: `Could not read this ticket (status ${issueRes.status}).`,
      };
    }

    const issue = await issueRes.json();

    // Step 1: locate the vendor field by name. Never guess.
    const { id: fieldId, ambiguous } = findFieldByName(
      issue.names,
      CONFIG.VENDOR_FIELD_NAME,
    );

    if (ambiguous) {
      return { state: "ambiguous_field", fieldName: CONFIG.VENDOR_FIELD_NAME };
    }
    if (!fieldId) {
      return { state: "not_configured", fieldName: CONFIG.VENDOR_FIELD_NAME };
    }

    // Step 2: read this ticket's vendor value.
    const vendor = normalizeFieldValue(issue.fields?.[fieldId]);
    if (!vendor) {
      return { state: "no_value", fieldName: CONFIG.VENDOR_FIELD_NAME };
    }

    // Step 3: build the search. Unsupported field types are reported, not worked around.
    const schemaType = issue.schema?.[fieldId]?.type || null;
    const jql = buildVendorJql({
      fieldId,
      schemaType,
      vendor,
      windowDays: CONFIG.WINDOW_DAYS,
    });
    if (!jql) {
      return {
        state: "unsupported_field",
        fieldName: CONFIG.VENDOR_FIELD_NAME,
      };
    }

    // Optional order-check fields (case 3 safeguard). Same rule as the vendor
    // field: found by exact name, and never guessed if missing or ambiguous.
    const orderedField = findFieldByName(
      issue.names,
      CONFIG.ORDERED_SKU_FIELD_NAME,
    );
    const shippedField = findFieldByName(
      issue.names,
      CONFIG.SHIPPED_SKU_FIELD_NAME,
    );
    const productField = findFieldByName(
      issue.names,
      CONFIG.PRODUCT_NAME_FIELD_NAME,
    );
    const orderFields = {
      ordered: orderedField.id,
      shipped: shippedField.id,
      product: productField.id,
    };
    // The gate needs BOTH SKU fields. Without them it stays off.
    const orderConfigured = Boolean(orderFields.ordered && orderFields.shipped);

    // Step 4: fetch candidates, then count with the exact-match rules.
    const { issues, truncated } = await searchIssues(
      jql,
      fieldId,
      Object.values(orderFields).filter(Boolean),
    );
    const summary = summarizePattern({
      issues,
      vendor,
      fieldId,
      currentKey: issueKey,
      config: CONFIG,
    });

    // Step 5 (Layer 2): sort the complaints into types. This can never break
    // the panel; if anything goes wrong the Layer 1 counts are still returned.
    const common = { vendor, fieldId, currentKey: issueKey, config: CONFIG };
    const { candidates } = collectCandidates({
      issues,
      ...common,
      orderFields,
    });

    let classification = { status: "unavailable", reason: "error" };
    let report = null;
    try {
      const flow = await classifyCandidates({
        candidates,
        currentKey: issueKey,
        config: CONFIG,
        deps: {
          kvsGet: (key) => kvs.get(key),
          kvsSet: (key, value) => kvs.set(key, value),
          postBatch: buildPostBatch(),
        },
      });
      classification = {
        status: flow.status,
        reason: flow.reason,
        skipped: flow.skipped,
      };
      report = buildCategoryReport({
        candidates,
        classifications: flow.byKey,
        currentKey: issueKey,
        config: CONFIG,
      });
    } catch (err) {
      console.error("Classification step failed:", err);
    }

    // Show each ticket's type in the list, only where we actually have one.
    const rows = summary.rows.map((row) => {
      const category = report?.categoryByKey?.[row.key] || null;
      return {
        ...row,
        category,
        categoryLabel: category ? categoryLabel(category) : null,
      };
    });

    return {
      state: "ok",
      ...summary,
      rows,
      scanLimitReached: truncated,
      classification,
      report,
      order: buildOrderSummary(candidates, issueKey, orderConfigured, report),
    };
  } catch (err) {
    console.error("getPattern failed:", err);
    return {
      state: "error",
      message: "Could not compute the pattern for this ticket.",
    };
  }
});

// ---------------------------------------------------------------------------
// Dealer overview (every dealer at once). Used by the overview page; the same
// function feeds the Rovo agent.
// ---------------------------------------------------------------------------

// The site's field list, as { id -> name } and { id -> schema type }.
async function fetchFieldCatalog() {
  const res = await api.asUser().requestJira(route`/rest/api/3/field`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Could not list fields (HTTP ${res.status})`);
  const fields = await res.json();
  const names = {};
  const types = {};
  for (const field of fields) {
    names[field.id] = field.name;
    types[field.id] = field.schema?.type || null;
  }
  return { names, types };
}

// The site's real web address, for links. Never guessed: if Jira will not tell
// us, links are simply left out.
async function fetchSiteUrl() {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/serverInfo`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const info = await res.json();
    return typeof info.baseUrl === "string"
      ? info.baseUrl.replace(/\/+$/, "")
      : null;
  } catch (err) {
    console.warn(`Could not read the site address: ${err.message}`);
    return null;
  }
}

export async function loadOverview() {
  const catalog = await fetchFieldCatalog();

  const vendorField = findFieldByName(catalog.names, CONFIG.VENDOR_FIELD_NAME);
  if (vendorField.ambiguous) {
    return { state: "ambiguous_field", fieldName: CONFIG.VENDOR_FIELD_NAME };
  }
  if (!vendorField.id) {
    return { state: "not_configured", fieldName: CONFIG.VENDOR_FIELD_NAME };
  }
  const fieldId = vendorField.id;

  const jql = buildVendorPresenceJql({
    fieldId,
    windowDays: CONFIG.WINDOW_DAYS,
  });
  if (!jql)
    return { state: "unsupported_field", fieldName: CONFIG.VENDOR_FIELD_NAME };

  const orderFields = {
    ordered: findFieldByName(catalog.names, CONFIG.ORDERED_SKU_FIELD_NAME).id,
    shipped: findFieldByName(catalog.names, CONFIG.SHIPPED_SKU_FIELD_NAME).id,
    product: findFieldByName(catalog.names, CONFIG.PRODUCT_NAME_FIELD_NAME).id,
  };

  const { issues, truncated } = await searchIssues(
    jql,
    fieldId,
    Object.values(orderFields).filter(Boolean),
    CONFIG.OVERVIEW_MAX_ISSUES,
  );

  // One group per dealer, each run through the same deterministic rules as the
  // single-ticket panel.
  const groups = groupByVendor(issues, fieldId).map((group) => ({
    vendor: group.vendor,
    ...collectCandidates({
      issues: group.issues,
      vendor: group.vendor,
      fieldId,
      currentKey: null,
      config: CONFIG,
      orderFields,
    }),
  }));

  // Sort the complaints into types (cached; the rest on the next Refresh).
  const allCandidates = groups.flatMap((group) => group.candidates);
  let classification = { status: "unavailable", reason: "error", skipped: 0 };
  let byKey = {};
  try {
    const flow = await classifyCandidates({
      candidates: allCandidates,
      currentKey: null,
      config: {
        ...CONFIG,
        MAX_CLASSIFY_PER_LOAD: CONFIG.OVERVIEW_MAX_CLASSIFY,
      },
      deps: {
        kvsGet: (key) => kvs.get(key),
        kvsSet: (key, value) => kvs.set(key, value),
        postBatch: buildPostBatch(),
      },
    });
    byKey = flow.byKey;
    classification = {
      status: flow.status,
      reason: flow.reason,
      skipped: flow.skipped,
    };
  } catch (err) {
    console.error("Overview classification failed:", err);
  }

  const summary = summarizeDealers({
    groups,
    classifications: byKey,
    config: CONFIG,
  });
  return {
    state: "ok",
    ...summary,
    windowDays: CONFIG.WINDOW_DAYS,
    minDistinctCustomers: CONFIG.MIN_DISTINCT_CUSTOMERS,
    classification,
    scanLimitReached: truncated,
    siteUrl: await fetchSiteUrl(),
  };
}

resolver.define("getOverview", async () => {
  try {
    return await loadOverview();
  } catch (err) {
    console.error("getOverview failed:", err);
    return { state: "error", message: "Could not build the dealer overview." };
  }
});

export const handler = resolver.getDefinitions();
