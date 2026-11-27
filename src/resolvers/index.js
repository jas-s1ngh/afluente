import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { CONFIG } from "../config";
import {
  findFieldByName,
  normalizeFieldValue,
  buildVendorJql,
  summarizePattern,
} from "../core/pattern";

const resolver = new Resolver();

// Fetches up to MAX_ISSUES_SCANNED issues for a JQL query, following Jira's
// token-based pagination. Runs as the current user (.asUser()), so agents only
// ever see tickets they already have permission to view.
async function searchIssues(jql, fieldId) {
  const collected = [];
  let nextPageToken = null;

  while (collected.length < CONFIG.MAX_ISSUES_SCANNED) {
    const body = {
      jql,
      maxResults: CONFIG.PAGE_SIZE,
      fields: [
        "summary",
        "status",
        "resolution",
        "reporter",
        "created",
        fieldId,
      ],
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

    // Step 4: fetch candidates, then count with the exact-match rules.
    const { issues, truncated } = await searchIssues(jql, fieldId);
    const summary = summarizePattern({
      issues,
      vendor,
      fieldId,
      currentKey: issueKey,
      config: CONFIG,
    });

    return { state: "ok", ...summary, scanLimitReached: truncated };
  } catch (err) {
    console.error("getPattern failed:", err);
    return {
      state: "error",
      message: "Could not compute the pattern for this ticket.",
    };
  }
});

export const handler = resolver.getDefinitions();
