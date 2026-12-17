import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { CONFIG } from "../config";
import {
  findFieldByName,
  findFieldByNames,
  summarizePattern,
  collectCandidates,
  searchFields,
  groupByVendor,
  buildDealerJql,
  buildAnyDealerJql,
  buildVendorJql,
  buildVendorPresenceJql,
} from "../core/pattern";
import {
  PROPERTY_KEY,
  PSEUDO,
  normalizeIssueData,
  buildDealerProperty,
  chooseDealer,
  dealerNamesFrom,
} from "../core/ticket-data";
import {
  SAMPLE_LABEL,
  SAMPLE_TICKETS,
  sampleIssueFields,
  sampleProperty,
  pickIssueType,
  isValidProjectKey,
  summarizeJiraError,
} from "../core/sample-data";
import { summarizeDealers } from "../core/overview";
import { buildCategoryReport, categoryLabel, chunk } from "../core/categories";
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
      properties: [PROPERTY_KEY],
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

// Searches with the combined query. If Jira rejects it (for example the stored
// dealer data is not searchable yet) and the site has a custom field, retry
// with a field-only query, so teams already using the field never lose data.
async function searchWithFallback(
  primaryJql,
  fallbackJql,
  fieldId,
  extraFieldIds,
  maxIssues,
) {
  try {
    return await searchIssues(primaryJql, fieldId, extraFieldIds, maxIssues);
  } catch (err) {
    if (!fallbackJql || !/\(400\)/.test(err.message)) throw err;
    console.warn(
      `Combined search rejected, using the custom field only: ${err.message}`,
    );
    return searchIssues(fallbackJql, fieldId, extraFieldIds, maxIssues);
  }
}

// The dealers that already have tickets in the window (no complaint sorting,
// so it is quick). Used to offer one-click linking on an unlinked ticket.
async function listDealerNames() {
  try {
    const catalog = await fetchFieldCatalog();
    const vendorField = findFieldByNames(
      catalog.names,
      CONFIG.VENDOR_FIELD_NAMES,
    );
    if (vendorField.ambiguous) return [];
    const fieldIds = { vendor: vendorField.id };
    const jql = buildAnyDealerJql({
      fieldId: vendorField.id,
      windowDays: CONFIG.WINDOW_DAYS,
    });
    const fallbackJql = vendorField.id
      ? buildVendorPresenceJql({
          fieldId: vendorField.id,
          windowDays: CONFIG.WINDOW_DAYS,
        })
      : null;
    const { issues } = await searchWithFallback(
      jql,
      fallbackJql,
      null,
      [vendorField.id].filter(Boolean),
      100,
    );
    return dealerNamesFrom(
      issues.map((raw) => normalizeIssueData(raw, fieldIds)),
    ).slice(0, 8);
  } catch (err) {
    console.warn(`Could not list dealers: ${err.message}`);
    return [];
  }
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
        route`/rest/api/3/issue/${issueKey}?fields=*all&expand=names,schema&properties=afluente`,
      );

    if (!issueRes.ok) {
      console.error(`Could not read ${issueKey}: HTTP ${issueRes.status}`);
      return {
        state: "error",
        message: `Could not read this ticket (status ${issueRes.status}).`,
      };
    }

    const issue = await issueRes.json();

    // Step 1: locate the optional custom fields by name. Never guess.
    const vendorField = findFieldByNames(
      issue.names,
      CONFIG.VENDOR_FIELD_NAMES,
    );
    if (vendorField.ambiguous) {
      return { state: "ambiguous_field", fieldName: CONFIG.VENDOR_FIELD_NAME };
    }
    const fieldIds = {
      vendor: vendorField.id,
      ordered: findFieldByName(issue.names, CONFIG.ORDERED_SKU_FIELD_NAME).id,
      shipped: findFieldByName(issue.names, CONFIG.SHIPPED_SKU_FIELD_NAME).id,
      product: findFieldByName(issue.names, CONFIG.PRODUCT_NAME_FIELD_NAME).id,
    };

    // Step 2: read this ticket's dealer, from the custom field or from the
    // dealer data stored on the ticket. Neither present means the ticket is
    // unlinked. A dealer is never guessed from the ticket text.
    const current = normalizeIssueData(issue, fieldIds);
    const vendor = current.fields[PSEUDO.vendor];
    if (!vendor) {
      return vendorField.id
        ? { state: "no_value", fieldName: CONFIG.VENDOR_FIELD_NAME }
        : { state: "unlinked", dealers: await listDealerNames() };
    }

    // Step 3: every ticket for this dealer, from either source.
    const schemaType = vendorField.id
      ? issue.schema?.[vendorField.id]?.type || null
      : null;
    const jql = buildDealerJql({
      fieldId: vendorField.id,
      schemaType,
      vendor,
      windowDays: CONFIG.WINDOW_DAYS,
    });

    // The order check reads the same data (field or stored), so it is always on.
    const fieldId = PSEUDO.vendor;
    const orderFields = {
      ordered: PSEUDO.ordered,
      shipped: PSEUDO.shipped,
      product: PSEUDO.product,
    };
    const orderConfigured = true;

    // Step 4: fetch candidates, then count with the exact-match rules.
    const fallbackJql = vendorField.id
      ? buildVendorJql({
          fieldId: vendorField.id,
          schemaType,
          vendor,
          windowDays: CONFIG.WINDOW_DAYS,
        })
      : null;
    const { issues: found, truncated } = await searchWithFallback(
      jql,
      fallbackJql,
      null,
      Object.values(fieldIds).filter(Boolean),
      CONFIG.MAX_ISSUES_SCANNED,
    );
    // Search indexing can lag a moment behind a change, so the ticket being
    // viewed is always included.
    const rawIssues = found.some((i) => i.key === issueKey)
      ? found
      : [...found, issue];
    const issues = rawIssues.map((raw) => normalizeIssueData(raw, fieldIds));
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

  const vendorField = findFieldByNames(
    catalog.names,
    CONFIG.VENDOR_FIELD_NAMES,
  );
  if (vendorField.ambiguous) {
    return { state: "ambiguous_field", fieldName: CONFIG.VENDOR_FIELD_NAME };
  }
  const fieldIds = {
    vendor: vendorField.id,
    ordered: findFieldByName(catalog.names, CONFIG.ORDERED_SKU_FIELD_NAME).id,
    shipped: findFieldByName(catalog.names, CONFIG.SHIPPED_SKU_FIELD_NAME).id,
    product: findFieldByName(catalog.names, CONFIG.PRODUCT_NAME_FIELD_NAME).id,
  };

  // Tickets linked to ANY dealer, from the custom field (if the site has one)
  // or from the dealer data stored on the ticket.
  const jql = buildAnyDealerJql({
    fieldId: vendorField.id,
    windowDays: CONFIG.WINDOW_DAYS,
  });
  const fallbackJql = vendorField.id
    ? buildVendorPresenceJql({
        fieldId: vendorField.id,
        windowDays: CONFIG.WINDOW_DAYS,
      })
    : null;
  const { issues: rawIssues, truncated } = await searchWithFallback(
    jql,
    fallbackJql,
    null,
    Object.values(fieldIds).filter(Boolean),
    CONFIG.OVERVIEW_MAX_ISSUES,
  );
  const issues = rawIssues.map((raw) => normalizeIssueData(raw, fieldIds));
  const fieldId = PSEUDO.vendor;
  const orderFields = {
    ordered: PSEUDO.ordered,
    shipped: PSEUDO.shipped,
    product: PSEUDO.product,
  };
  const sampleCount = issues.filter((i) =>
    (i.fields.labels || []).includes(SAMPLE_LABEL),
  ).length;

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
    sampleCount,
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

// ---------------------------------------------------------------------------
// One-click sample data. Creates a realistic set of tickets in a project the
// person chooses and stores the dealer link on each ticket, so Afluente can be
// explored without configuring anything in Jira. Everything runs as the person
// who clicked, so it only ever happens where they have permission.
// ---------------------------------------------------------------------------

const JSON_HEADERS = {
  Accept: "application/json",
  "Content-Type": "application/json",
};

// Links one ticket to one EXISTING dealer. Nothing is typed or guessed: the
// dealer must already exist, and the ticket's reporter is recorded as its
// customer so each person counts once.
resolver.define("linkTicket", async (req) => {
  const issueKey = req.payload?.issueKey;
  if (typeof issueKey !== "string" || !/^[A-Z][A-Z0-9_]+-\d+$/.test(issueKey)) {
    return { state: "error", message: "Open a ticket first." };
  }
  try {
    const dealers = await listDealerNames();
    const vendor = chooseDealer(req.payload?.vendor, dealers);
    if (!vendor) {
      return { state: "error", message: "Choose one of the existing dealers." };
    }
    const issueRes = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueKey}?fields=reporter`, {
        headers: { Accept: "application/json" },
      });
    if (!issueRes.ok) {
      return {
        state: "error",
        message: `Could not read ${issueKey} (HTTP ${issueRes.status}).`,
      };
    }
    const issue = await issueRes.json();
    const customer = issue.fields?.reporter?.displayName || null;

    const saveRes = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/issue/${issueKey}/properties/${PROPERTY_KEY}`,
        {
          method: "PUT",
          headers: JSON_HEADERS,
          body: JSON.stringify(buildDealerProperty({ vendor, customer })),
        },
      );
    if (!saveRes.ok) {
      return {
        state: "error",
        message: `Could not link ${issueKey} (HTTP ${saveRes.status}). You may not have permission to edit it.`,
      };
    }
    return { state: "ok", vendor };
  } catch (err) {
    console.error("linkTicket failed:", err);
    return { state: "error", message: "Could not link this ticket." };
  }
});

resolver.define("listProjects", async () => {
  try {
    const res = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/project/search?orderBy=name&maxResults=20`,
        {
          headers: { Accept: "application/json" },
        },
      );
    if (!res.ok) {
      return {
        state: "error",
        message: `Could not list projects (HTTP ${res.status}).`,
      };
    }
    const data = await res.json();
    const projects = (data.values || [])
      .filter((project) => !project.archived)
      .map((project) => ({ key: project.key, name: project.name }));
    return { state: "ok", projects };
  } catch (err) {
    console.error("listProjects failed:", err);
    return { state: "error", message: "Could not list projects." };
  }
});

async function createSampleTicket(ticket, projectKey, issueTypeId) {
  const createRes = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({
      fields: sampleIssueFields(ticket, projectKey, issueTypeId),
    }),
  });
  if (!createRes.ok) {
    const text = await createRes.text().catch(() => "");
    return { ok: false, reason: summarizeJiraError(text, createRes.status) };
  }
  const { key } = await createRes.json();

  const propertyRes = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${key}/properties/${PROPERTY_KEY}`, {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify(sampleProperty(ticket)),
    });
  if (!propertyRes.ok) {
    return {
      ok: false,
      reason: `Created ${key} but could not store its dealer data (HTTP ${propertyRes.status}).`,
    };
  }
  return { ok: true, key };
}

resolver.define("loadSampleData", async (req) => {
  const projectKey = req.payload?.projectKey;
  if (!isValidProjectKey(projectKey)) {
    return { state: "error", message: "Choose a project first." };
  }

  try {
    const projectRes = await api
      .asUser()
      .requestJira(route`/rest/api/3/project/${projectKey}`, {
        headers: { Accept: "application/json" },
      });
    if (!projectRes.ok) {
      return {
        state: "error",
        message: `Could not open project ${projectKey} (HTTP ${projectRes.status}).`,
      };
    }
    const project = await projectRes.json();
    const issueType = pickIssueType(project.issueTypes);
    if (!issueType) {
      return {
        state: "error",
        message:
          "That project has no ordinary work type to create the sample tickets with. Try another project.",
      };
    }

    const created = [];
    const failed = [];
    for (const group of chunk(SAMPLE_TICKETS, 4)) {
      const results = await Promise.all(
        group.map((ticket) =>
          createSampleTicket(ticket, projectKey, issueType.id),
        ),
      );
      for (const result of results) {
        if (result.ok) created.push(result.key);
        else failed.push(result.reason);
      }
      // If the very first batch fails entirely, stop rather than repeat the error.
      if (created.length === 0) break;
    }

    if (created.length === 0) {
      return {
        state: "error",
        message:
          `No sample tickets could be created in ${projectKey}. ${[...new Set(failed)].slice(0, 2).join(" ")}`.trim(),
      };
    }
    return {
      state: "ok",
      projectKey,
      created: created.length,
      failed: [...new Set(failed)].slice(0, 3),
    };
  } catch (err) {
    console.error("loadSampleData failed:", err);
    return { state: "error", message: "Could not load the sample data." };
  }
});

resolver.define("removeSampleData", async () => {
  try {
    const { issues } = await searchIssues(
      `labels = "${SAMPLE_LABEL}" ORDER BY created DESC`,
      null,
      [],
      100,
    );
    let removed = 0;
    let failed = 0;
    for (const group of chunk(issues, 5)) {
      const results = await Promise.all(
        group.map(async (issue) => {
          const res = await api
            .asUser()
            .requestJira(route`/rest/api/3/issue/${issue.key}`, {
              method: "DELETE",
            });
          return res.ok;
        }),
      );
      for (const ok of results) {
        if (ok) removed += 1;
        else failed += 1;
      }
    }
    return { state: "ok", removed, failed };
  } catch (err) {
    console.error("removeSampleData failed:", err);
    return { state: "error", message: "Could not remove the sample data." };
  }
});

export const handler = resolver.getDefinitions();
