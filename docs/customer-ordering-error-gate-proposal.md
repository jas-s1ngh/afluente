# Case 3 proposal: Customer Ordering Error suppression gate

**Status: proposed; do not implement until approved.** This gate is intended to suppress a Wrong Item report only when verified order evidence shows that the delivered item matches what the customer actually ordered. A delivered SKU matching the ordered SKU does not, by itself, disprove a Defective report.

## Proposed order record

Represent an order as a dedicated, read-only Jira issue of type **Order Record**, linked to the customer request with a typed issue link. Populate the order record from the system that accepted the customer's order, not by copying values from the complaint text.

Required fields:

- `External Order ID`: stable identifier from the order system.
- `Customer Account ID`: stable Jira account ID or a protected external customer ID, used only to confirm the record belongs to the requester.
- `Intended SKU`: product or SKU the customer selected/expected to buy, recorded at checkout or explicitly confirmed by an authoritative order source.
- `Ordered SKU`: SKU on the accepted order line.
- `Ordered Quantity`: accepted quantity on that line.
- `Shipped SKU`: SKU recorded by fulfillment for the corresponding line.
- `Shipped Quantity`: quantity recorded as dispatched for that line.
- `Record Source`: source-system identifier and source record URL or immutable reference.
- `Verified At`: timestamp for the latest successful import/verification.

If an order contains multiple lines, each line must have its own SKU and quantity values (for example, structured Assets records or separate linked line records); do not compare an ambiguous multi-value field as if it were one line.

## Suppression condition

Suppress **Wrong Item** only when all of these are true:

1. Exactly one authoritative order record is linked to the request and belongs to the same customer.
2. The record is current and has a valid source reference.
3. The relevant order line has non-empty `Intended SKU`, `Ordered SKU`, and `Shipped SKU`, with `Ordered Quantity` and `Shipped Quantity` as positive numbers.
4. The accepted `Ordered SKU` equals the fulfilled `Shipped SKU`, and the fulfillment quantity matches the order quantity.
5. The record proves that the customer selected/confirmed the intended product, so the customer did not order a different product than they meant to receive.

This final point is important: an order containing and shipping the same SKU only proves fulfillment matched the order. It does not prove the customer selected the intended SKU. Without an authoritative `Intended SKU` or equivalent customer selection evidence, the gate must return **unknown** and must not suppress the report.

## Failure behavior and auditability

- Missing, stale, conflicting, or inaccessible order data returns `unknown`; it never counts as Customer Ordering Error and never suppresses a vendor case.
- A verified customer-ordering error suppresses only the case(s) explicitly approved for that evidence. It must not suppress Defective or Late Delivery solely because the order and shipment SKUs match.
- Store the gate result and source order-record key in the evaluation output so an agent can inspect why a case was suppressed.
- Keep agent override available and record the override separately from the source order evidence.

## Acceptance test before implementation

Seed a synthetic Wrong Item report whose verified record shows the customer selected SKU-A, the accepted order is SKU-A, and fulfillment shipped SKU-A. The report should be suppressed as a wrong-item case. A second fixture with missing or conflicting order evidence must remain unknown and unsuppressed. A Defective report with the same order/shipment match must remain eligible for its own case matcher.

## Approval requested

Please approve or revise the record representation (dedicated linked Order Record Jira issue with imported, read-only order-line evidence), the required fields above, and the conservative suppression behavior before Case 3 is coded. Until then the rule is absent from the executable registry.
