import React, { useEffect, useState, useCallback } from "react";
import ForgeReconciler, {
  Text,
  Stack,
  Inline,
  Lozenge,
  SectionMessage,
  Heading,
  Button,
  Link,
  Spinner,
} from "@forge/react";
import { invoke, view } from "@forge/bridge";

// Small helper: "1 customer" / "3 customers".
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Formats an ISO date for display, tolerating missing or invalid values.
function formatDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

// Honest "we can't tell" messages. These are a deliberate design choice:
// Afluente never guesses a dealer from ticket text, so when the link is
// missing it says so plainly.
function UnavailableMessage({ result }) {
  const field = result.fieldName || "Vendor";

  if (result.state === "not_configured") {
    return (
      <SectionMessage
        title="Pattern detection unavailable"
        appearance="information"
      >
        <Text>
          No SKU/vendor link configured. Afluente needs a custom field named "
          {field}" on this ticket to trace a complaint to a dealer. It never
          guesses a dealer from the ticket text.
        </Text>
      </SectionMessage>
    );
  }

  if (result.state === "ambiguous_field") {
    return (
      <SectionMessage
        title="Pattern detection unavailable"
        appearance="warning"
      >
        <Text>
          More than one custom field is named "{field}". Rename or remove the
          duplicate so Afluente can trace complaints without guessing.
        </Text>
      </SectionMessage>
    );
  }

  if (result.state === "unsupported_field") {
    return (
      <SectionMessage
        title="Pattern detection unavailable"
        appearance="warning"
      >
        <Text>
          The "{field}" field type is not supported. Use a Select list (single
          choice) or a Short text field.
        </Text>
      </SectionMessage>
    );
  }

  // no_value
  return (
    <SectionMessage
      title="Pattern detection unavailable"
      appearance="information"
    >
      <Text>
        No vendor is recorded on this ticket, so Afluente cannot trace it to a
        dealer. Set the "{field}" field to see whether this is part of a
        pattern.
      </Text>
    </SectionMessage>
  );
}

// The badge text and colour for each pattern level.
const LEVEL_BADGE = {
  pattern: { label: "Pattern", appearance: "removed" },
  below_threshold: { label: "Below threshold", appearance: "default" },
  isolated: { label: "Isolated report", appearance: "default" },
  none: { label: "No countable reports", appearance: "default" },
};

function headline(result) {
  const { vendor, distinctCustomers, windowDays, minDistinctCustomers } =
    result;
  const who = plural(distinctCustomers, "customer");

  switch (result.level) {
    case "pattern":
      return `${who} reported issues with ${vendor} in the last ${windowDays} days.`;
    case "below_threshold":
      return `${who} reported issues with ${vendor} in the last ${windowDays} days. A pattern needs ${minDistinctCustomers}.`;
    case "isolated":
      return `Only ${who} has reported an issue with ${vendor} in the last ${windowDays} days.`;
    default:
      return `No countable reports for ${vendor} in the last ${windowDays} days.`;
  }
}

function PatternView({ result, siteUrl }) {
  const [showTickets, setShowTickets] = useState(false);
  const badge = LEVEL_BADGE[result.level] || LEVEL_BADGE.none;

  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={badge.appearance} isBold>
          {badge.label}
        </Lozenge>
        <Text weight="bold">{result.vendor}</Text>
      </Inline>

      <Text>{headline(result)}</Text>

      <Text size="small" color="color.text.subtle">
        {plural(result.ticketCount, "counted ticket")}, each customer counted
        once. Reports are customer claims, not confirmed faults, and include all
        complaint types.
      </Text>

      {result.currentExcluded && (
        <Text size="small" color="color.text.subtle">
          This ticket was resolved as not the vendor's fault, so it is not
          counted.
        </Text>
      )}
      {result.excludedCount > 0 && !result.currentExcluded && (
        <Text size="small" color="color.text.subtle">
          {plural(result.excludedCount, "ticket")} resolved as not the vendor's
          fault {result.excludedCount === 1 ? "is" : "are"} excluded.
        </Text>
      )}
      {result.unattributedCount > 0 && (
        <Text size="small" color="color.text.subtle">
          {plural(result.unattributedCount, "ticket")} with no identifiable
          customer {result.unattributedCount === 1 ? "is" : "are"} not counted.
        </Text>
      )}
      {result.scanLimitReached && (
        <Text size="small" color="color.text.subtle">
          Only the most recent tickets were scanned, so the real count may be
          higher.
        </Text>
      )}

      {result.rows.length > 0 && (
        <Button
          appearance="subtle"
          onClick={() => setShowTickets(!showTickets)}
        >
          {showTickets
            ? "Hide tickets"
            : `Show tickets (${result.ticketCount})`}
        </Button>
      )}

      {showTickets && (
        <Stack space="space.075">
          {result.rows.map((row) => (
            <Stack key={row.key} space="space.025">
              <Inline space="space.075" alignBlock="center">
                <Link href={`${siteUrl}/browse/${row.key}`} openNewTab>
                  {row.key}
                </Link>
                <Text>{row.summary}</Text>
                {row.isCurrent && <Lozenge>This ticket</Lozenge>}
              </Inline>
              <Text size="small" color="color.text.subtle">
                {[row.customerName, row.status, formatDate(row.created)]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </Stack>
          ))}
          {result.rowsTruncated && (
            <Text size="small" color="color.text.subtle">
              Showing the most recent {result.rows.length} tickets.
            </Text>
          )}
        </Stack>
      )}
    </Stack>
  );
}

const App = () => {
  const [result, setResult] = useState(null);
  const [siteUrl, setSiteUrl] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (issueKey) => {
    setLoading(true);
    try {
      setResult(await invoke("getPattern", { issueKey }));
    } catch (err) {
      console.error("getPattern invoke failed:", err);
      setResult({ state: "error", message: "Could not load Afluente." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    view.getContext().then((ctx) => {
      setSiteUrl(ctx.siteUrl || "");
      load(ctx.extension.issue.key);
    });
  }, [load]);

  const refresh = async () => {
    const ctx = await view.getContext();
    load(ctx.extension.issue.key);
  };

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center" spread="space-between">
        <Heading size="small">Dealer pattern</Heading>
        <Button appearance="subtle" onClick={refresh} isDisabled={loading}>
          Refresh
        </Button>
      </Inline>

      {loading && <Spinner label="Checking for a pattern" />}

      {!loading && result?.state === "ok" && (
        <PatternView result={result} siteUrl={siteUrl} />
      )}

      {!loading && result?.state === "error" && (
        <SectionMessage appearance="error">
          <Text>{result.message}</Text>
        </SectionMessage>
      )}

      {!loading &&
        result &&
        [
          "not_configured",
          "ambiguous_field",
          "unsupported_field",
          "no_value",
        ].includes(result.state) && <UnavailableMessage result={result} />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
