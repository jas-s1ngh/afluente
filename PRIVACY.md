# Afluente Privacy Policy

Effective December 2026. Afluente is an Atlassian Forge app built for Atlassian Codegeist 2026.

## What Afluente reads

When installed on a Jira site, Afluente reads tickets that the signed-in user is allowed to see: title, description, status, dates, labels, the reporter's display name, and dealer-related data (custom fields, or the `afluente` issue property). It acts only as the signed-in user and never with wider access.

## What is sent for processing

- To sort a complaint into a type, the ticket title and the first 600 characters of its description are sent to a processing service we operate on AWS (Sydney, `ap-southeast-2`), which uses Amazon Bedrock to classify the text.
- To answer a question put to the Afluente Rovo agent, the question and a compact summary are sent: dealer names, counts, ticket keys, titles cut to 100 characters, and anonymous customer references (C1, C2, and so on). No customer names or email addresses are sent for this.

Processing runs under AWS's data protection terms. We do not store ticket text. Our service logs only counts and error messages.

## What is stored

- **Forge storage** (hosted by Atlassian) holds, for each ticket, a complaint label and a confidence level. It contains no personal data and is removed by Atlassian when the app is uninstalled.
- **Dealer data** that you, the one-click dealer picker, or the sample loader link to a ticket (dealer name, SKUs, product name, customer name) is stored as an issue property inside your own Jira site, under your control. Removing the property or the ticket removes the data.

## What we do not do

We do not sell data, show advertising, track users, or use your data to train models.

## Your choices

Uninstalling the app stops all processing. The overview page can remove the sample tickets it created. You can delete the `afluente` issue property from any ticket at any time.

## Contact

Questions about this policy: **jaskiratsinghmaybach@gmail.com**
