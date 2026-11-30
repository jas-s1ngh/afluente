# Afluente demo narration (target: 3:45)

## 0:00–0:25 — The blind spot

“A support agent normally sees one ticket at a time. A customer says an order arrived with a problem, and the agent handles that request. But if several different customers report fulfillment problems tied to the same dealer, that pattern can be invisible across the queue.”

## 0:25–0:55 — The trust rule

“Afluente starts with an explicit Vendor field on the ticket. It does not guess the dealer from a product name or use AI to connect a complaint to a vendor. If the field is missing, the panel says it cannot detect a pattern. That is a deliberate safety choice: a wrong accusation is worse than an honest unknown.”

## 0:55–1:45 — Open a seeded request

“Here is a synthetic request in our demo Jira Service Management project. The Vendor field links it to Acme Supply. I’ll open the Afluente panel. It searches the recent Jira reports for that exact vendor value and shows the ticket evidence behind the count.”

“The key number is distinct customers, not tickets. One person filing repeatedly still counts once. The wording is ‘reported’ because these are customer claims, not confirmed vendor faults.”

## 1:45–2:30 — Explain the result

“The panel shows the matching requests, their status, and who reported them. Tickets resolved with an excluded resolution are left out. If the Jira search reaches its safety cap, Afluente tells the agent that the count may be higher instead of pretending the sample is complete.”

## 2:30–3:05 — Missing data and safety

“If I open a ticket with no Vendor value, the panel explains what is missing. It never falls back to text matching. That makes the system useful without hiding uncertainty or turning an AI guess into a dealer attribution.”

## 3:05–3:45 — Close and roadmap

“The current rule registry has independent cases for defective items, wrong items, and late delivery, while the vendor link and customer counting remain deterministic. We are designing an order-record suppression gate before coding it, because confirming what was actually ordered is the most important safeguard against false claims. Our next step is bounded text classification with agent override, while keeping vendor attribution and pattern counting out of the model.”

**Demo operator note:** Use only the labeled synthetic tickets in a dedicated test site. Do not claim the Lambda classifier or ordering-error gate is live until each has been implemented, tested, and approved for demo use. Keep narration and interaction under 4:30.
