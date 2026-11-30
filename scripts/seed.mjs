#!/usr/bin/env node

// Seed deterministic sample requests for the Afluente demonstration.
//
// The script deliberately separates read-only discovery from writes. A normal
// invocation refuses to do anything unless the operator explicitly passes
// --apply. The requested --dry-run mode prints the plan and, when credentials
// are present in this process, performs API reads to resolve the Jira IDs and
// report any existing seed requests without creating or changing data.

const BASE_URL = "https://one-atlas-xltb.atlassian.net";
const PROJECT_KEY = "ORD";
const REQUEST_TYPE_NAME = "Order problem";
const SEED_LABEL = "afluente-seed";

const customers = [
  { key: "acme-01", name: "Afluente Example Acme One", email: "afluente.acme.one@example.com", vendor: "Acme Supply", summary: "Afluente seed ACME-01 - fulfillment problem" },
  { key: "acme-02", name: "Afluente Example Acme Two", email: "afluente.acme.two@example.com", vendor: "Acme Supply", summary: "Afluente seed ACME-02 - fulfillment problem" },
  { key: "acme-03", name: "Afluente Example Acme Three", email: "afluente.acme.three@example.com", vendor: "Acme Supply", summary: "Afluente seed ACME-03 - fulfillment problem" },
  { key: "acme-04-declined", name: "Afluente Example Acme Four", email: "afluente.acme.four@example.com", vendor: "Acme Supply", summary: "Afluente seed ACME-04 - fulfillment problem (declined)" },
  { key: "zenith-01", name: "Afluente Example Zenith One", email: "afluente.zenith.one@example.com", vendor: "Zenith Goods", summary: "Afluente seed ZENITH-01 - fulfillment problem" },
];

const requests = [
  ...customers.slice(0, 4).map((customer) => ({
    ...customer,
    complaint: "I received an order with a fulfillment problem. This is a customer report for demonstration only; it is not verified evidence of a vendor fault.",
  })),
  ...[1, 2].map((number) => ({
    ...customers[4],
    key: `zenith-0${number}`,
    summary: `Afluente seed ZENITH-0${number} - fulfillment problem`,
    complaint: `I received an order with a fulfillment problem (example ${number}). This is a customer report for demonstration only; it is not verified evidence of a vendor fault.`,
  })),
];

function printUsage() {
  console.log("Usage: node scripts/seed.mjs --dry-run");
  console.log("       node scripts/seed.mjs --apply");
}

function credentialConfig() {
  // Read secrets only from this process environment. Never include values in
  // logs, errors, request URLs, or generated files.
  const baseUrl = process.env.JIRA_BASE_URL;
  const email = process.env.JIRA_EMAIL;
  const apiToken = process.env.JIRA_API_TOKEN;
  const missing = [
    ["JIRA_BASE_URL", baseUrl],
    ["JIRA_EMAIL", email],
    ["JIRA_API_TOKEN", apiToken],
  ].filter(([, value]) => !value).map(([name]) => name);

  if (missing.length) return { missing };

  let parsedUrl;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new Error("JIRA_BASE_URL must be a valid HTTPS URL.");
  }
  if (parsedUrl.protocol !== "https:") {
    throw new Error("JIRA_BASE_URL must use HTTPS.");
  }
  if (parsedUrl.origin !== BASE_URL) {
    throw new Error(`JIRA_BASE_URL must match the configured Afluente demo site ${BASE_URL}.`);
  }

  return { baseUrl: parsedUrl.origin, email, apiToken };
}

function basicAuth(email, apiToken) {
  return `Basic ${Buffer.from(`${email}:${apiToken}`, "utf8").toString("base64")}`;
}

async function apiRequest(config, path, options = {}) {
  const response = await fetch(`${config.baseUrl}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      Authorization: basicAuth(config.email, config.apiToken),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    // Do not echo server response bodies: they can contain customer data.
    throw new Error(`Jira API request failed with HTTP ${response.status} for ${path.split("?")[0]}.`);
  }
  return data;
}

async function getAllPages(config, path) {
  const values = [];
  let start = 0;
  while (true) {
    const separator = path.includes("?") ? "&" : "?";
    const page = await apiRequest(config, `${path}${separator}start=${start}&limit=100`);
    const pageValues = page?.values || page?.serviceDesks || page?.requestTypes || [];
    values.push(...pageValues);
    if (page?.isLastPage === true || page?.isLastPage === undefined && pageValues.length < 100) break;
    start = page?.start + page?.limit || start + pageValues.length;
    if (!pageValues.length) break;
  }
  return values;
}

async function discover(config) {
  const serviceDesks = await getAllPages(config, "/rest/servicedeskapi/servicedesk");
  const serviceDesk = serviceDesks.find((item) => item.projectKey === PROJECT_KEY);
  if (!serviceDesk) throw new Error(`No Jira Service Management service desk was found for project ${PROJECT_KEY}.`);

  const requestTypes = await getAllPages(config, `/rest/servicedeskapi/servicedesk/${encodeURIComponent(serviceDesk.id)}/requesttype`);
  const requestType = requestTypes.find((item) => item.name?.trim().toLowerCase() === REQUEST_TYPE_NAME.toLowerCase());
  if (!requestType) throw new Error(`Request type "${REQUEST_TYPE_NAME}" was not found in ${PROJECT_KEY}.`);

  // Resolve Vendor from this request type's form, not from the global Jira
  // field catalogue. Sites can contain unrelated fields with the same name;
  // the request type field list tells us which one ORD actually uses.
  const form = await apiRequest(
    config,
    `/rest/servicedeskapi/servicedesk/${encodeURIComponent(serviceDesk.id)}/requesttype/${encodeURIComponent(requestType.id)}/field`,
  );
  const requestTypeFields = form?.requestTypeFields || [];
  const vendorFields = requestTypeFields.filter(
    (field) => field.name?.trim().toLowerCase() === "vendor" && field.fieldId?.startsWith("customfield_"),
  );
  if (vendorFields.length !== 1) {
    throw new Error(vendorFields.length ? "More than one custom field named Vendor is present on this request type; refusing to choose." : "No custom field named Vendor is present on this request type.");
  }

  const resolutions = await apiRequest(config, "/rest/api/3/resolution");
  const declinedResolution = (Array.isArray(resolutions) ? resolutions : []).find(
    (resolution) => resolution.name?.trim().toLowerCase() === "declined",
  );

  // A resolution in the global catalog may still be unavailable on this
  // request type's workflow. Inspect transitions on existing requests of the
  // same issue type when possible; this check is read-only.
  let workflowDeclined = null;
  const issueTypeId = requestType.issueTypeId || requestType.issueType?.id;
  if (issueTypeId) {
    const workflowSearch = await apiRequest(config, "/rest/api/3/search/jql", {
      method: "POST",
      body: JSON.stringify({
        jql: `project = ${PROJECT_KEY} AND issuetype = ${issueTypeId} ORDER BY created DESC`,
        maxResults: 5,
        fields: ["summary"],
      }),
    });
    for (const issue of workflowSearch?.issues || []) {
      const transitionData = await apiRequest(
        config,
        `/rest/api/3/issue/${encodeURIComponent(issue.key)}/transitions?expand=transitions.fields`,
      );
      const resolutionOptions = (transitionData?.transitions || [])
        .filter((transition) => {
          const category = transition.to?.statusCategory?.key;
          return category === "done" || ["done", "resolved", "closed"].includes(transition.to?.name?.toLowerCase());
        })
        .flatMap((transition) => transition.fields?.resolution?.allowedValues || []);
      if (resolutionOptions.length) {
        workflowDeclined = resolutionOptions.some((item) => item.name?.toLowerCase() === "declined");
        break;
      }
    }
  }

  const jql = `project = ${PROJECT_KEY} AND summary ~ "Afluente seed"`;
  const search = await apiRequest(config, "/rest/api/3/search/jql", {
    method: "POST",
    body: JSON.stringify({ jql, maxResults: 100, fields: ["summary", "labels"] }),
  });
  const existing = new Map(
    (search?.issues || [])
      .filter((issue) => issue.fields?.summary)
      .map((issue) => [issue.fields.summary, { key: issue.key, labels: issue.fields.labels || [] }]),
  );

  // Customer listing is currently an experimental JSM endpoint. Opt in
  // explicitly so dry-run can verify existing customer accounts before any
  // live invite or request creation is attempted.
  const customerStatus = new Map();
  for (const customer of customers) {
    const found = await findCustomer(config, serviceDesk.id, customer.email);
    customerStatus.set(customer.email, Boolean(found));
  }

  return {
    serviceDesk,
    requestType,
    vendorField: {
      id: vendorFields[0].fieldId,
      schema: vendorFields[0].jiraSchema,
    },
    declinedResolution,
    workflowDeclined,
    existingSummaries: existing,
    customerStatus,
  };
}

function printPlan(discovery = null, credentialsAvailable = false) {
  console.log("Afluente Jira seed plan (dry run; no changes will be made)");
  console.log(`Site: ${BASE_URL}`);
  console.log(`JSM project: ${PROJECT_KEY}`);
  console.log(`Request type: ${REQUEST_TYPE_NAME}`);
  console.log(`Seed label: ${SEED_LABEL}`);
  if (discovery) {
    console.log(`Resolved serviceDeskId: ${discovery.serviceDesk.id}`);
    console.log(`Resolved requestTypeId: ${discovery.requestType.id}`);
    console.log(`Resolved Vendor field: ${discovery.vendorField.id} (${discovery.vendorField.schema?.type || "field type not returned"})`);
    if (discovery.workflowDeclined === true) {
      console.log('ORD workflow preflight: "Declined" is available on an eligible transition for an existing Order problem ticket.');
    } else if (discovery.workflowDeclined === false) {
      console.log('ORD workflow preflight: "Declined" is not available on the inspected Order problem transitions; the Acme sample will be left unresolved.');
    } else if (!discovery.declinedResolution) {
      console.log('ORD workflow preflight: "Declined" is not in Jira\'s resolution catalog; the Acme sample will be left unresolved.');
    } else {
      console.log('ORD workflow preflight: no existing Order problem ticket exposed eligible transition fields, so availability of "Declined" could not be verified in dry-run. The Acme sample will be left unresolved unless available after creation.');
    }
  } else {
    console.log("API discovery: not run because one or more required process environment variables are missing.");
    console.log("serviceDeskId, requestTypeId, Vendor field id, existing seed tickets, and Declined resolution availability are therefore unverified.");
  }
  console.log("Customers and requests:");
  for (const customer of customers) {
    const ticketCount = customer.key === "zenith-01" ? 2 : 1;
    const customerState = discovery
      ? discovery.customerStatus.get(customer.email) ? "customer exists" : "invite required"
      : "customer status unverified";
    console.log(`  ${customer.email} | ${customer.vendor} | ${ticketCount} request${ticketCount === 1 ? "" : "s"} | ${customerState}`);
  }
  console.log(`Requests planned: ${requests.length}`);
  for (const request of requests) {
    const existing = discovery?.existingSummaries.get(request.summary);
    const action = existing
      ? request.key === "acme-04-declined"
        ? `EXISTING ${existing.key}; ensure label and retry Declined transition`
        : existing.labels.includes(SEED_LABEL) ? `SKIP existing ${existing.key}` : `ADD label to existing ${existing.key}`
      : "CREATE";
    console.log(`  ${action} ${request.summary} | ${request.vendor} | customer ${request.email} | label ${SEED_LABEL}${request.key === "acme-04-declined" ? " | resolve as Declined if the workflow permits" : ""}`);
  }
  console.log("Missing seed customers will be created with the Service Desk invite endpoint, which sends invitation emails.");
  console.log("Labels will be added through Jira issue edit after each Service Desk request is created.");
  console.log("Dry run complete. No customers, requests, labels, or workflow transitions were created or changed.");
  if (!credentialsAvailable) process.exitCode = 2;
}

async function findCustomer(config, serviceDeskId, email) {
  const path = `/rest/servicedeskapi/servicedesk/${encodeURIComponent(serviceDeskId)}/customer?query=${encodeURIComponent(email)}&start=0&limit=100`;
  const data = await apiRequest(config, path, {
    headers: { "X-ExperimentalApi": "opt-in" },
  });
  const matches = data?.values || [];
  return matches.find((customer) => customer.emailAddress?.toLowerCase() === email.toLowerCase()) || null;
}

async function ensureCustomer(config, serviceDeskId, fixture) {
  const existing = await findCustomer(config, serviceDeskId, fixture.email);
  if (existing) return existing;
  // Use the project-scoped invite API so the new account is associated with
  // this service desk. Atlassian sends an invitation email for this operation.
  return apiRequest(config, `/rest/servicedeskapi/servicedesk/${encodeURIComponent(serviceDeskId)}/customer/invite`, {
    method: "POST",
    headers: { "X-ExperimentalApi": "opt-in" },
    body: JSON.stringify({ email: fixture.email, displayName: fixture.name }),
  });
}

async function findExistingSeedRequests(config, discovery) {
  return discovery.existingSummaries;
}

async function addLabel(config, issueKey) {
  await apiRequest(config, `/rest/api/3/issue/${encodeURIComponent(issueKey)}`, {
    method: "PUT",
    body: JSON.stringify({ update: { labels: [{ add: SEED_LABEL }] } }),
  });
}

async function resolveAsDeclined(config, issueKey) {
  const issue = await apiRequest(config, `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=resolution`);
  if (issue?.fields?.resolution?.name?.toLowerCase() === "declined") {
    console.log(`${issueKey} is already resolved as Declined.`);
    return;
  }

  const data = await apiRequest(config, `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions?expand=transitions.fields`);
  const eligible = (data?.transitions || []).find((transition) => {
    const status = transition.to?.statusCategory?.key;
    return status === "done" || ["done", "resolved", "closed"].includes(transition.to?.name?.toLowerCase());
  });
  if (!eligible) {
    console.log(`Manual follow-up: ${issueKey} has no available transition to a resolved/closed status; it was left unresolved.`);
    return;
  }

  const resolutionField = eligible.fields?.resolution;
  const allowed = resolutionField?.allowedValues || [];
  const declined = allowed.find((value) => value.name?.toLowerCase() === "declined");
  if (!declined) {
    console.log(`Manual follow-up: ORD workflow does not expose resolution "Declined" on ${eligible.name}; ${issueKey} was left unresolved.`);
    return;
  }

  await apiRequest(config, `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
    method: "POST",
    body: JSON.stringify({ transition: { id: eligible.id }, fields: { resolution: { id: declined.id } } }),
  });
}

async function applySeed(config, discovery) {
  const existing = await findExistingSeedRequests(config, discovery);

  const customersByEmail = new Map();
  for (const fixture of customers) {
    customersByEmail.set(fixture.email, await ensureCustomer(config, discovery.serviceDesk.id, fixture));
  }

  for (const request of requests) {
    const priorRequest = existing.get(request.summary);
    if (priorRequest) {
      if (!priorRequest.labels.includes(SEED_LABEL)) {
        await addLabel(config, priorRequest.key);
        console.log(`Added missing seed label to existing ${priorRequest.key}: ${request.summary}`);
      } else {
        console.log(`Skipping existing seed request: ${request.summary}`);
      }
      if (request.key === "acme-04-declined") {
        await resolveAsDeclined(config, priorRequest.key);
      }
      continue;
    }
    const customer = customersByEmail.get(request.email);
    const accountId = customer?.accountId;
    if (!accountId) throw new Error(`Jira did not return an accountId for seed customer ${request.email}; stopping before request creation.`);

    const created = await apiRequest(config, "/rest/servicedeskapi/request", {
      method: "POST",
      body: JSON.stringify({
        serviceDeskId: String(discovery.serviceDesk.id),
        requestTypeId: String(discovery.requestType.id),
        requestFieldValues: {
          summary: request.summary,
          description: request.complaint,
          [discovery.vendorField.id]: { value: request.vendor },
        },
        raiseOnBehalfOf: accountId,
      }),
    });
    const issueKey = created?.issueKey;
    if (!issueKey) throw new Error(`Service Desk API did not return an issue key for ${request.summary}.`);
    await addLabel(config, issueKey);
    console.log(`Created and labeled ${issueKey}: ${request.summary}`);
    if (request.key === "acme-04-declined") await resolveAsDeclined(config, issueKey);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["--dry-run", "--apply"].includes(args[0])) {
    printUsage();
    process.exitCode = 2;
    return;
  }

  const mode = args[0];
  const config = credentialConfig();
  if (config.missing) {
    if (mode === "--dry-run") {
      console.log(`Missing process environment variable(s): ${config.missing.join(", ")}`);
      printPlan(null, false);
      return;
    }
    throw new Error(`Missing required process environment variable(s): ${config.missing.join(", ")}.`);
  }

  const discovery = await discover(config);
  if (mode === "--dry-run") {
    printPlan(discovery, true);
    return;
  }

  console.log(`Applying seed to ${PROJECT_KEY} using request type "${REQUEST_TYPE_NAME}".`);
  await applySeed(config, discovery);
  console.log("Afluente sample data creation finished.");
}

main().catch((error) => {
  // Error messages intentionally contain no credentials or API response body.
  console.error(`Seed stopped: ${error.message}`);
  process.exitCode = 1;
});
