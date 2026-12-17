# Afluente

**See the dealer problems no single support agent can see.**

Support agents handle one ticket at a time. A dealer that ships cracked lamps to three different customers looks like three unrelated tickets. Afluente traces each customer complaint to the dealer responsible and shows when the same complaint type keeps coming back for that dealer, so a pattern becomes visible after the third customer instead of the thirtieth.

It runs inside Jira as a Forge app: a panel on every ticket, a dealer overview page, and a Rovo agent you can simply ask.

> Afluente is Spanish for "tributary": many small streams (single complaints) feeding one visible river (a pattern).

---

## Try it in about three minutes

You need to be a site admin to install an app.

1. **Install** from the link in the Devpost submission and choose your Jira site.
2. Open **Apps → Afluente** in the left sidebar.
3. On an empty site you will see **Start with sample data**. Click the project you want. About 19 realistic tickets across 6 dealers are created, and the page refreshes by itself within seconds. Nothing has to be configured in Jira first.
4. Look around:
   - **Overview page:** dealers ranked by how serious their pattern is, with one bar per complaint type.
   - **Open any sample ticket:** the **Afluente** panel shows that ticket's complaint type, how many _different customers_ reported it for the same dealer, and the evidence.
   - **Order check card:** on wrong-item complaints it compares the ordered and shipped SKU.
   - **Ask Rovo:** switch to the **Afluente** agent and ask in your own words, for example _"Which dealer should I review first, and why?"_ or _"Were any wrong-item claims not the dealer's fault?"_
5. **Make it yours:** create a new ticket, open its panel, and use **Link this ticket to a dealer**. Edit a ticket's description and refresh to watch it be re-sorted.
6. **Clean up:** the overview page has **Remove sample data**, which deletes only the tickets labelled `afluente-sample`.

### What the sample data shows

| Dealer            | What happens                                                              | Case demonstrated                    |
| ----------------- | ------------------------------------------------------------------------- | ------------------------------------ |
| Acme Supply       | 3 customers report defective items, 1 late delivery                       | Defective pattern                    |
| Bluepeak Trading  | 3 genuine wrong items, all confirmed by order records, plus 1 false claim | Wrong item, and the order-check gate |
| Northwind Parts   | 3 customers report late deliveries                                        | Late delivery pattern                |
| Cedar Home Supply | 3 customers report items missing from their orders                        | Missing items pattern                |
| Zenith Goods      | 1 genuine wrong item, 1 false claim the order record disproves            | The gate filters the false claim     |
| Orbit Wholesale   | 2 defective reports and 1 customer mistake                                | One customer short of a pattern      |

---

## The rules that make it trustworthy

A wrong accusation against an innocent dealer is worse than showing nothing, so Afluente is deliberately conservative.

- **A complaint is a claim, not evidence.** Results always say _reported_, never _confirmed fault_.
- **Customers are counted once per type.** One customer filing five tickets, true or false, can never create a pattern. A pattern needs **3 distinct customers** with the same complaint type within **90 days**.
- **It never guesses a dealer.** The link between a ticket and a dealer is explicit (stored by Afluente, or a custom field you already have). If it is missing the panel says so. Afluente never infers a dealer from ticket text.
- **The order check filters false wrong-item claims.** If the order record shows the dealer shipped exactly what was ordered, a "wrong item" claim is moved out of the dealer's pattern. If SKUs differ, the claim is counted as _confirmed by order records_. If SKUs are missing, nothing is suppressed and nothing is confirmed.
- **Anything unclear stays unsorted.** Low-confidence or unrecognised classifier answers are never counted toward a pattern.
- **Counting is plain code, not AI.** The AI only reads free text and sorts it into a fixed list of categories. It does not identify dealers and does not count.

## Supported complaint types

| #    | Case                                                                                                                                  | Status  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| 1    | Defective item                                                                                                                        | Built   |
| 2    | Wrong item shipped (with order check)                                                                                                 | Built   |
| 3    | Customer ordering error (the false-claim gate)                                                                                        | Built   |
| 4    | Late delivery                                                                                                                         | Built   |
| 5    | Missing or incomplete shipment                                                                                                        | Built   |
| 6–10 | Wrong quantity, packaging or transit damage, counterfeit or mismatched item, size or variant mismatch, expired or near-expiry product | Roadmap |

Each case is an independent rule in a registry (`src/core/rule-registry.js`) with its own tests. Adding one does not touch the counting pipeline.

---

## How it works

```
Jira ticket ─► Forge resolver ─► deterministic JQL + exact-match counting
                    │
                    ├─► complaint type: AWS Lambda ─► Amazon Bedrock model (sorts text into 6 labels)
                    │        results cached per ticket in Forge storage
                    │
                    └─► Rovo agent action ─► same data ─► Lambda analyst (answers only from the data)
```

- **Forge modules:** `jira:issuePanel`, `jira:globalPage`, `jira:entityProperty`, `rovo:agent`, `action`, UI Kit (React).
- **Dealer data:** stored on each ticket as the app-owned `afluente` issue property and indexed for search, so no admin setup is needed. If your site already has a custom field named **Vendor**, **Dealer** or **Supplier** (plus optionally **Ordered SKU**, **Shipped SKU**, **Product name**), Afluente uses that too. A field wins over stored data.
- **The Rovo agent** passes your question, in your own words, to an action. The action computes the dealer overview from live tickets and sends your question plus that data to a language model that may answer only from it. Ticket keys it cites are checked against the real data, and the action returns real links built from your site's address. If the model is unavailable, the agent answers with the plain figures and says so. The agent runs as the person asking, never as the app.
- **Boundaries:** the agent stays on dealer complaints, does not reveal how it works (whoever asks), does not invent facts, and gives no legal, medical, financial or HR advice.

## Data handling

- Ticket **title and description** (first 600 characters) are sent to an AWS Lambda we operate (AWS ap-southeast-2), which calls Amazon Bedrock to sort the text into a category. The Lambda does not store ticket text and logs only counts and error messages.
- For questions to the agent, a compact summary is sent: dealer names, counts, ticket keys, titles cut to 100 characters, and **anonymous customer references** (C1, C2...). No customer names or emails.
- Category labels are cached per ticket in Forge storage so a ticket is only sorted once.
- The Lambda requires a shared secret held in the app's encrypted environment. Nothing is configured by the person installing the app.

The full policy is in [PRIVACY.md](PRIVACY.md).

## Using it with real tickets

Three ways to link a ticket to a dealer, all explicit:

1. **Panel:** open an unlinked ticket and choose an existing dealer.
2. **Custom fields:** create a field named `Vendor` (or `Dealer` or `Supplier`), plus optionally `Ordered SKU`, `Shipped SKU` and `Product name`, and fill them from your order system with automation.
3. **API:** set the `afluente` issue property from any integration:

```
PUT /rest/api/3/issue/{issueKey}/properties/afluente
{ "vendor": "Acme Supply", "orderedSku": "LAMP-01", "shippedSku": "LAMP-01",
  "productName": "Ceramic lamp", "customer": "Maria Santos" }
```

If `customer` is omitted, the ticket's reporter is the customer.

## Honest limits

- Complaint sorting works best on English text.
- The overview analyses the most recent 300 linked tickets from the last 90 days, and sorts up to 75 new tickets per load (press Refresh to continue).
- Jira's search index takes a few seconds to catch up after tickets are linked.
- The panel's dealer picker only offers dealers that already exist; adding a brand-new dealer is done through a custom field or the API.
- No trend-over-time view yet: the agent will say it has no history rather than invent one.

## Roadmap

Five more cases (listed above), a month-over-month trend, agent-side correction of a ticket's complaint type, and an admin setting for the field vocabulary.

## Development

```
npm install
npm test          # 137 tests: counting rules, order check, gate, sample story, agent flow, manifest wiring
forge lint
forge deploy -e development
```

The classification and analysis Lambda lives in `lambda-afluente/` with its own tests (`node test.mjs`).
