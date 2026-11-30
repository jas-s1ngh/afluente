# Afluente

Afluente helps Jira Service Management agents see whether a customer-reported fulfillment problem is part of a broader pattern tied to a vendor. It reads the Jira **Vendor** field, finds recent matching tickets, and counts distinct customers. A ticket is a report, not proof that a vendor caused a problem.

## What works today

- A Jira issue panel reads the Vendor field from the current issue and reports when that link is missing, unsupported, or ambiguous.
- For supported single-value text and select-list fields, it searches recent Jira issues, checks the vendor value exactly, and counts each reporter once.
- Tickets with configured excluded resolutions are left out. The threshold, time window, scan cap, and excluded resolutions are in `src/config.js`.
- Case matching for Defective, Wrong Item, and Late Delivery is isolated in `src/core/rule-registry.js`. The ordering-error suppression gate and AI text-classification service are not yet implemented.

## Jira setup

1. Install the app from the organizer-provided Forge installation link: **[Afluente installation link]**. The link is generated for the deployed Forge environment; this repository does not contain a public installation link.
2. In the target Jira site, create or select a Jira Service Management project and add a single-choice select field named **Vendor** to the issue type used for fulfillment requests.
3. Add the vendors used in the demo as options, for example **Acme Supply** and **Zenith Goods**. Put the field on both the issue create/request form and the agent issue view.
4. Ensure the installing user and support agents can browse the relevant issues. The app uses the current agent's Jira permissions when it searches.
5. Open a ticket with Vendor populated and open the Afluente issue panel. Tickets without a usable Vendor value intentionally show an unavailable message rather than guessing from text.

The sample site used during development is `one-atlas-xltb.atlassian.net`, with JSM project `ORD`, request type `Order problem`, and Vendor options Acme Supply and Zenith Goods. Do not point a judge install at that site; use a dedicated test site and installation link.

## Sample data

`scripts/seed.mjs` plans or creates six requests in `ORD` using example.com customer addresses: four Acme Supply reports from four distinct customers (one designated for Declined resolution) and two Zenith Goods reports from one customer. All seeded tickets receive the `afluente-seed` label. The script is idempotent and requires explicit `--apply` for writes; `--dry-run` is read-only. Applying the seed may send invitation emails for newly created customer accounts. It does not create an additional project or seed a ticket in a project without the Vendor field.

The Declined example remains unresolved when the project workflow does not expose a valid transition and resolution. Enable that transition in a disposable demo workflow before using it to demonstrate exclusion. Never alter a production workflow for a demo.

For local seed setup, set `JIRA_BASE_URL`, `JIRA_EMAIL`, and `JIRA_API_TOKEN` in the same PowerShell process, then run `node scripts/seed.mjs --dry-run`. Review the plan before running `node scripts/seed.mjs --apply`. Keep the token in the environment; do not put it in a file or command transcript.

## Trust and data requirements

Afluente does not infer a dealer from product names, descriptions, or AI output. Jira must contain an explicit, populated Vendor field on the ticket, and the field must link the report to the dealer. If there is no reliable link, Afluente says so. This requirement avoids turning text similarity into an unsupported accusation.

The current implementation uses the reporter's Jira account ID to count distinct customers. Issues with no identifiable reporter are shown as unattributed and do not increase the customer count. The result describes customer reports, not confirmed vendor faults.

## Development

```powershell
npm install
npm test
forge lint
```

The issue panel is implemented with Forge UI Kit in `src/frontend/index.jsx`. Pure matching and counting logic is under `src/core/`; Jira API access is in `src/resolvers/`.

## Future Extensibility

The registry is designed so a case matcher can be added independently. These seven cases are roadmap items, not active detection today:

1. Customer Ordering Error — suppression gate; requires an approved order-record data model before implementation.
2. Incomplete Shipment.
3. Quantity Mismatch.
4. Damaged Packaging.
5. Missing Components.
6. Expired or Out-of-Date Product.
7. Delivery Address or Routing Error.

Any future category must stay within customer-reported fulfillment problems, use explicit evidence, and preserve the deterministic Vendor link and distinct-customer counting rules. AI may classify free text into the approved enum only; it must not identify vendors or count patterns.

## Current limitations

- The panel scan is capped for response time; when the cap is reached it tells the agent that the count may be higher.
- A Jira workflow must provide a valid done transition and resolution field to resolve the designated Declined sample.
- Classification currently has no deployed Afluente Lambda integration. The rule registry accepts a validated category but does not classify ticket text.
- The ordering-error gate is intentionally withheld pending approval of the source-of-truth order fields and representation.
