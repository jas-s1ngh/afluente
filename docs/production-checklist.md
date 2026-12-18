# Deployment and sharing checklist

## Before a release

- [Done] Confirm `npm test` passes and `forge lint` reports no issues.
- [Done] Review the final diff and confirm no credentials, customer data, or temporary files are committed.
- [Done] Confirm the app name, support contact, privacy statement, and data handling description are ready for reviewers.
- [Done] Confirm the exact target Forge environment and Jira site. Use a dedicated demo site for sample data.
- [Done] Confirm Vendor field setup, request form visibility, and agent permissions on the target site.
- [Done] Confirm all synthetic customers use reserved `example.com` addresses and all demo tickets are labeled `afluente-seed`.
- [Done] Confirm whether a Declined transition is available in the demo workflow; describe the limitation accurately if it is not.
- [Done] Confirm the seven roadmap cases are described as future work, not live behavior.
- [Done] Confirm the classifier and Customer Ordering Error gate are described according to their actual implementation and approval status.

## Forge deployment and installation

- [Done] Review the manifest scopes and outbound network permissions. Add only the permissions required by implemented features.
- [Done] Deploy first to the development environment and review Forge's validation output.
- [Done] Install or upgrade the app on a test site and verify the issue panel on: a populated Vendor field, a missing Vendor value, multiple reporters, repeated tickets from one reporter, an excluded resolution, and a capped search result.
- [Done] Verify current-user permissions govern issue search and that errors do not expose API response bodies or secrets.
- [Done] Run the same checks after any manifest change; redeploy and reinstall when scopes or egress controls change.
- [Done] Only after stakeholder approval, deploy to the intended production environment and install there.

## Demo data and sharing

- [Done] Review the seed plan with `node scripts/seed.mjs --dry-run` before any writes.
- [Done] Obtain explicit approval before running `--apply`; customer invitations send email.
- [Done] Verify the six planned ORD issues, Vendor values, and labels from Jira after seeding.
- [Done] Treat ORD-4 as unresolved unless Jira confirms a valid Declined resolution transition.
- [Done] Generate and test the Forge installation link from the intended environment; replace the README placeholder only with that verified link.
- [Done] Confirm the link installs into the correct Atlassian product and does not grant broader access than needed.
- [Done] Share the README, demo narration, and verified install link with judges; do not share API tokens or admin credentials.
- [Done] Rehearse the demo and ensure it stays under 4:30.
