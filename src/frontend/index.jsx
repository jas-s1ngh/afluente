import React, { useEffect, useState, useCallback } from "react";
import ForgeReconciler, {
  Text,
  Stack,
  Inline,
  Box,
  Lozenge,
  SectionMessage,
  Heading,
  Button,
  Link,
  Spinner,
  xcss,
} from "@forge/react";
import { invoke, view } from "@forge/bridge";
import {
  plural,
  buildVerdict,
  buildBars,
  buildNotes,
  buildOrderCheck,
} from "../core/verdict";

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

  if (result.state === "unlinked") {
    return (
      <SectionMessage title="Not linked to a dealer" appearance="information">
        <Text>
          Afluente needs to know which dealer this ticket is about, and it never
          guesses one from the ticket text. Pick one below, or open Apps, then
          Afluente, to load sample data and explore.
        </Text>
      </SectionMessage>
    );
  }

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

// One-click linking of an unlinked ticket to an EXISTING dealer. Nothing is
// typed, so nothing can be misspelt or guessed.
function LinkTicket({ dealers, onLinked }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  if (!dealers || dealers.length === 0) return null;

  const link = async (vendor) => {
    setBusy(vendor);
    setError(null);
    try {
      const ctx = await view.getContext();
      const res = await invoke("linkTicket", {
        issueKey: ctx.extension.issue.key,
        vendor,
      });
      if (res.state === "ok") onLinked();
      else setError(res.message);
    } catch (err) {
      console.error("linkTicket failed:", err);
      setError("Could not link this ticket.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack space="space.100">
      <Text weight="bold">Link this ticket to a dealer</Text>
      <Inline space="space.100" shouldWrap>
        {dealers.map((name) => (
          <Button
            key={name}
            isDisabled={busy !== null}
            onClick={() => link(name)}
          >
            {busy === name ? "Linking..." : name}
          </Button>
        ))}
      </Inline>
      {error && (
        <Text size="small" color="color.text.subtle">
          {error}
        </Text>
      )}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Styles. Only Atlassian design tokens (via XCSS), so the panel matches Jira
// in light and dark mode.
// ---------------------------------------------------------------------------
const bannerBase = {
  borderWidth: "border.width",
  borderStyle: "solid",
  borderRadius: "radius.small",
  padding: "space.200",
};
const BANNER = {
  danger: xcss({
    ...bannerBase,
    backgroundColor: "color.background.danger",
    borderColor: "color.border.danger",
  }),
  warning: xcss({
    ...bannerBase,
    backgroundColor: "color.background.warning",
    borderColor: "color.border.warning",
  }),
  neutral: xcss({
    ...bannerBase,
    backgroundColor: "color.background.neutral",
    borderColor: "color.border",
  }),
};

const tileStyle = xcss({
  backgroundColor: "elevation.surface",
  borderColor: "color.border",
  borderWidth: "border.width",
  borderStyle: "solid",
  borderRadius: "radius.small",
  padding: "space.150",
  flexGrow: 1,
});

const labelColumn = xcss({ width: "150px" });
const barColumn = xcss({ flexGrow: 1 });
const countColumn = xcss({ width: "90px", textAlign: "right" });
const trackStyle = xcss({
  backgroundColor: "color.background.neutral",
  borderRadius: "radius.small",
  height: "8px",
  width: "100%",
});

// Bar fills come in 10% steps, defined once up front.
const FILL = { danger: {}, neutral: {} };
for (let step = 0; step <= 100; step += 10) {
  FILL.danger[step] = xcss({
    backgroundColor: "color.background.danger.bold",
    borderRadius: "radius.small",
    height: "8px",
    width: `${step}%`,
  });
  FILL.neutral[step] = xcss({
    backgroundColor: "color.background.information.bold",
    borderRadius: "radius.small",
    height: "8px",
    width: `${step}%`,
  });
}

const rowBase = {
  paddingBlock: "space.100",
  borderBottomColor: "color.border",
  borderBottomWidth: "border.width",
  borderBottomStyle: "solid",
};
const rowStyle = xcss(rowBase);
const rowCurrentStyle = xcss({
  ...rowBase,
  backgroundColor: "color.background.selected",
  paddingInline: "space.100",
  borderRadius: "radius.small",
});

function Tile({ value, label, hint }) {
  return (
    <Box xcss={tileStyle}>
      <Stack space="space.025">
        <Text weight="bold" size="large">
          {value}
        </Text>
        <Text weight="bold" size="small">
          {label}
        </Text>
        {hint && (
          <Text size="small" color="color.text.subtle">
            {hint}
          </Text>
        )}
      </Stack>
    </Box>
  );
}

// "Ordered / Shipped" side by side, with the outcome of the comparison.
function OrderCheck({ check }) {
  return (
    <Box xcss={tileStyle}>
      <Stack space="space.100">
        <Inline alignBlock="center" spread="space-between">
          <Text weight="bold">Order check</Text>
          <Lozenge
            appearance={check.lozenge}
            isBold={check.lozenge === "removed"}
          >
            {check.label}
          </Lozenge>
        </Inline>
        <Inline space="space.100">
          <Box xcss={barColumn}>
            <Stack space="space.025">
              <Text size="small" color="color.text.subtle">
                Ordered
              </Text>
              <Text weight="bold">{check.ordered}</Text>
              {check.productName && (
                <Text size="small">{check.productName}</Text>
              )}
            </Stack>
          </Box>
          <Box xcss={barColumn}>
            <Stack space="space.025">
              <Text size="small" color="color.text.subtle">
                Shipped
              </Text>
              <Text weight="bold">{check.shipped}</Text>
            </Stack>
          </Box>
        </Inline>
        <Text size="small" color="color.text.subtle">
          {check.hint}
        </Text>
      </Stack>
    </Box>
  );
}

function TypeBar({ bar }) {
  const tone = bar.isPattern ? "danger" : "neutral";
  return (
    <Inline space="space.150" alignBlock="center">
      <Box xcss={labelColumn}>
        <Text>{bar.label}</Text>
      </Box>
      <Box xcss={barColumn}>
        <Box xcss={trackStyle}>
          <Box xcss={FILL[tone][bar.step]} />
        </Box>
      </Box>
      <Box xcss={countColumn}>
        <Text>{plural(bar.distinctCustomers, "customer")}</Text>
      </Box>
    </Inline>
  );
}

function TicketRow({ row, siteUrl, patternCategories }) {
  const isPatternType = row.category && patternCategories.has(row.category);
  return (
    <Box xcss={row.isCurrent ? rowCurrentStyle : rowStyle}>
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Inline space="space.100" alignBlock="center">
            <Link href={`${siteUrl}/browse/${row.key}`} openNewTab>
              {row.key}
            </Link>
            <Text>{row.summary}</Text>
          </Inline>
          <Lozenge appearance={isPatternType ? "removed" : "default"}>
            {row.categoryLabel || "Not sorted"}
          </Lozenge>
        </Inline>
        <Inline space="space.200" alignBlock="center">
          <Text size="small" color="color.text.subtle">
            {row.customerName}
          </Text>
          <Text size="small" color="color.text.subtle">
            {row.status}
          </Text>
          <Text size="small" color="color.text.subtle">
            {formatDate(row.created)}
          </Text>
          {row.isCurrent && <Lozenge appearance="new">This ticket</Lozenge>}
        </Inline>
      </Stack>
    </Box>
  );
}

function PatternView({ result, siteUrl }) {
  const [showTickets, setShowTickets] = useState(false);

  const verdict = buildVerdict(result);
  const bars = buildBars(result.report, result.minDistinctCustomers);
  const notes = buildNotes(result);
  const orderCheck = buildOrderCheck(result);
  const patternCategories = new Set(
    bars.filter((bar) => bar.isPattern).map((bar) => bar.category),
  );

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Text weight="bold">{result.vendor}</Text>
        <Text color="color.text.subtle">last {result.windowDays} days</Text>
      </Inline>

      <Box xcss={BANNER[verdict.tone]}>
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={verdict.lozenge} isBold>
              {verdict.title}
            </Lozenge>
            {verdict.typeLabel && <Lozenge>{verdict.typeLabel}</Lozenge>}
          </Inline>
          <Text>{verdict.body}</Text>
        </Stack>
      </Box>

      <Inline space="space.100">
        <Tile
          value={verdict.customers}
          label={`Customers: ${verdict.scopeLabel}`}
          hint={`${verdict.needed} needed for a pattern`}
        />
        <Tile
          value={result.ticketCount}
          label="Tickets for this dealer"
          hint="All complaint types"
        />
      </Inline>

      {orderCheck && <OrderCheck check={orderCheck} />}

      {bars.length > 0 && (
        <Stack space="space.100">
          <Text weight="bold">By complaint type</Text>
          {bars.map((bar) => (
            <TypeBar key={bar.category} bar={bar} />
          ))}
        </Stack>
      )}

      {notes.length > 0 && (
        <Stack space="space.050">
          {notes.map((note) => (
            <Text key={note} size="small" color="color.text.subtle">
              {note}
            </Text>
          ))}
        </Stack>
      )}

      {result.rows.length > 0 && (
        <Stack space="space.100">
          <Inline alignBlock="center" spread="space-between">
            <Text weight="bold">Evidence</Text>
            <Button
              appearance="subtle"
              onClick={() => setShowTickets(!showTickets)}
            >
              {showTickets
                ? "Hide tickets"
                : `Show tickets (${result.ticketCount})`}
            </Button>
          </Inline>
          {showTickets && (
            <Stack>
              {result.rows.map((row) => (
                <TicketRow
                  key={row.key}
                  row={row}
                  siteUrl={siteUrl}
                  patternCategories={patternCategories}
                />
              ))}
              {result.rowsTruncated && (
                <Text size="small" color="color.text.subtle">
                  Showing the most recent {result.rows.length} tickets.
                </Text>
              )}
            </Stack>
          )}
        </Stack>
      )}

      <Text size="small" color="color.text.subtle">
        Each customer is counted once per type. Reports are customer claims, not
        confirmed faults.
      </Text>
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
    <Stack space="space.200">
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
          "unlinked",
          "not_configured",
          "ambiguous_field",
          "unsupported_field",
          "no_value",
        ].includes(result.state) && <UnavailableMessage result={result} />}

      {!loading && result?.state === "unlinked" && (
        <LinkTicket dealers={result.dealers} onLinked={refresh} />
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
