# Devpost submission draft

## Afluente: make hidden fulfillment patterns visible

Support agents usually investigate one request at a time. That makes it hard to notice when several customers report the same fulfillment problem with the same dealer. Afluente adds a Jira Service Management issue panel that links a ticket to a dealer through an explicit Vendor field and summarizes recent reports across distinct customers.

### The problem

When a package arrives late, contains the wrong item, or arrives damaged, the report often stays inside one support ticket. Agents lack a quick, trustworthy view of whether other customers have reported similar fulfillment issues with that vendor.

### What Afluente does

Afluente reads the ticket's Vendor field, searches recent Jira issues for that same value, filters the results to exact matches, and counts unique reporters rather than ticket volume. It excludes issues resolved with configured resolutions that indicate the vendor was not responsible. Agents can inspect the matching tickets from the panel.

The implementation is deterministic where it matters: Jira supplies the vendor link and customer identity, and code applies the exact matching and counting rules. The user interface says “reported,” because a complaint is a claim and not a verified finding. The rule registry currently has independent matchers for Defective, Wrong Item, and Late Delivery. Text classification and the ordering-error suppression gate remain planned work and are not part of the current running build.

### Why the explicit Vendor field matters

Afluente refuses to guess a dealer from a product name or complaint description. Similar text is not reliable evidence that two orders involved the same vendor. Requiring an explicit Jira field prevents a plausible-looking but incorrect accusation and makes missing data visible to the agent.

### Built with

- Jira Service Management and Atlassian Forge
- Forge UI Kit for the issue panel
- Jira REST API calls scoped to the current user's permissions
- Pure JavaScript matching and aggregation functions with Node's built-in test runner

### Impact

By showing cross-ticket context at the point where an agent handles a request, Afluente can help teams spot repeated customer reports sooner and investigate with the relevant ticket evidence in view. It does not claim to establish fault or replace a human review.

### Demo setup

The demo uses a dedicated Jira Service Management site with a single-choice Vendor field, example vendor options, and clearly labeled synthetic sample requests. See the repository README for installation and seed details. The Forge installation link and any public demo URL should be inserted only after they have been created and verified.

### Next steps

Add bounded text classification behind a separately owned Lambda, require agent override, and evaluate the proposed order-record suppression gate before implementing it. Further fulfillment cases can then be added as independent matchers without changing the aggregation rules.
