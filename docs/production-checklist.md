# Deployment and sharing checklist

## Before a release

- [ ] Confirm `npm test` passes and `forge lint` reports no issues.
- [ ] Review the final diff and confirm no credentials, customer data, or temporary files are committed.
- [ ] Confirm the app name, support contact, privacy statement, and data handling description are ready for reviewers.
- [ ] Confirm the exact target Forge environment and Jira site. Use a dedicated demo site for sample data.
- [ ] Confirm Vendor field setup, request form visibility, and agent permissions on the target site.
- [ ] Confirm all synthetic customers use reserved `example.com` addresses and all demo tickets are labeled `afluente-seed`.
- [ ] Confirm whether a Declined transition is available in the demo workflow; describe the limitation accurately if it is not.
- [ ] Confirm the seven roadmap cases are described as future work, not live behavior.
- [ ] Confirm the classifier and Customer Ordering Error gate are described according to their actual implementation and approval status.

## Forge deployment and installation

- [ ] Review the manifest scopes and outbound network permissions. Add only the permissions required by implemented features.
- [ ] Deploy first to the development environment and review Forge's validation output.
- [ ] Install or upgrade the app on a test site and verify the issue panel on: a populated Vendor field, a missing Vendor value, multiple reporters, repeated tickets from one reporter, an excluded resolution, and a capped search result.
- [ ] Verify current-user permissions govern issue search and that errors do not expose API response bodies or secrets.
- [ ] Run the same checks after any manifest change; redeploy and reinstall when scopes or egress controls change.
- [ ] Only after stakeholder approval, deploy to the intended production environment and install there.

## Demo data and sharing

- [ ] Review the seed plan with `node scripts/seed.mjs --dry-run` before any writes.
- [ ] Obtain explicit approval before running `--apply`; customer invitations send email.
- [ ] Verify the six planned ORD issues, Vendor values, and labels from Jira after seeding.
- [ ] Treat ORD-4 as unresolved unless Jira confirms a valid Declined resolution transition.
- [ ] Generate and test the Forge installation link from the intended environment; replace the README placeholder only with that verified link.
- [ ] Confirm the link installs into the correct Atlassian product and does not grant broader access than needed.
- [ ] Share the README, demo narration, and verified install link with judges; do not share API tokens or admin credentials.
- [ ] Rehearse the demo and ensure it stays under 4:30.

## After the event

- [ ] Remove synthetic tickets and example customers if the site is not retained as a demo environment.
- [ ] Revoke temporary credentials and review app access and installed environments.
- [ ] Capture feedback without treating customer complaints as validated vendor fault data.
