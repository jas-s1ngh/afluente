import React, { useEffect, useState, useCallback } from "react";
import ForgeReconciler, {
  Text,
  Stack,
  Inline,
  Box,
  Lozenge,
  SectionMessage,
  Button,
  Link,
  Spinner,
  xcss,
} from "@forge/react";
import { invoke, view } from "@forge/bridge";
import { plural } from "../core/verdict";
import { SAMPLE_TICKETS, SAMPLE_DEALER_COUNT } from "../core/sample-data";

// Styles use Atlassian design tokens only, so the page matches Jira in light
// and dark mode.
const cardBase = {
  backgroundColor: "elevation.surface",
  borderWidth: "border.width",
  borderStyle: "solid",
  borderRadius: "radius.small",
  padding: "space.200",
};
const CARD = {
  pattern: xcss({ ...cardBase, borderColor: "color.border.danger" }),
  watch: xcss({ ...cardBase, borderColor: "color.border.warning" }),
  clear: xcss({ ...cardBase, borderColor: "color.border" }),
};
// Four equal tiles: identical width (they shrink equally to fit the row) and
// identical minimum height.
const tileStyle = xcss({
  backgroundColor: "elevation.surface",
  borderColor: "color.border",
  borderWidth: "border.width",
  borderStyle: "solid",
  borderRadius: "radius.small",
  padding: "space.150",
  width: "25%",
  minHeight: "100px",
});
const rowStyle = xcss({
  paddingBlock: "space.100",
  borderBottomColor: "color.border",
  borderBottomWidth: "border.width",
  borderBottomStyle: "solid",
});

const SEVERITY = {
  pattern: { label: "Pattern detected", lozenge: "removed" },
  watch: { label: "Watch", lozenge: "moved" },
  clear: { label: "No pattern", lozenge: "success" },
};

function typeLozenge(type) {
  if (type.level === "pattern") return "removed";
  if (type.level === "below_threshold") return "moved";
  return "default";
}

function formatDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
}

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

function DealerCard({ dealer, siteUrl }) {
  const [open, setOpen] = useState(false);
  const dealerSiteUrl = siteUrl;
  const severity = SEVERITY[dealer.severity] || SEVERITY.clear;

  return (
    <Box xcss={CARD[dealer.severity] || CARD.clear}>
      <Stack space="space.150">
        <Inline alignBlock="center" spread="space-between">
          <Inline space="space.150" alignBlock="center">
            <Text weight="bold" size="large">
              {dealer.vendor}
            </Text>
            <Lozenge
              appearance={severity.lozenge}
              isBold={dealer.severity === "pattern"}
            >
              {severity.label}
            </Lozenge>
          </Inline>
          <Text size="small" color="color.text.subtle">
            {`${plural(dealer.ticketCount, "ticket")}, ${plural(dealer.distinctCustomers, "customer")}`}
          </Text>
        </Inline>

        {dealer.types.length > 0 && (
          <Stack space="space.075">
            <Text size="small" color="color.text.subtle">
              Distinct customers by complaint type
            </Text>
            <Inline space="space.100" shouldWrap>
              {dealer.types.map((type) => (
                <Lozenge key={type.category} appearance={typeLozenge(type)}>
                  {`${type.label}: ${type.distinctCustomers}`}
                </Lozenge>
              ))}
            </Inline>
          </Stack>
        )}

        {(dealer.suppressedCount > 0 || dealer.unclassifiedCount > 0) && (
          <Stack space="space.025">
            {dealer.suppressedCount > 0 && (
              <Text size="small" color="color.text.subtle">
                {plural(dealer.suppressedCount, "wrong-item claim")} filtered:
                the order record matches what was shipped.
              </Text>
            )}
            {dealer.unclassifiedCount > 0 && (
              <Text size="small" color="color.text.subtle">
                {plural(dealer.unclassifiedCount, "ticket")} not sorted into a
                complaint type yet.
              </Text>
            )}
          </Stack>
        )}

        <Inline alignBlock="center" spread="space-between">
          <Text size="small" color="color.text.subtle">
            Each customer is counted once per type.
          </Text>
          <Button appearance="subtle" onClick={() => setOpen(!open)}>
            {open ? "Hide tickets" : `Show tickets (${dealer.ticketCount})`}
          </Button>
        </Inline>

        {open && (
          <Stack>
            {dealer.tickets.map((ticket) => (
              <Box key={ticket.key} xcss={rowStyle}>
                <Stack space="space.050">
                  <Inline
                    space="space.100"
                    alignBlock="center"
                    spread="space-between"
                  >
                    <Inline space="space.100" alignBlock="center">
                      <Link
                        href={`${dealerSiteUrl}/browse/${ticket.key}`}
                        openNewTab
                      >
                        {ticket.key}
                      </Link>
                      <Text>{ticket.summary}</Text>
                    </Inline>
                    <Lozenge>{ticket.categoryLabel || "Not sorted"}</Lozenge>
                  </Inline>
                  <Inline space="space.200" alignBlock="center">
                    <Text size="small" color="color.text.subtle">
                      {ticket.customerName}
                    </Text>
                    <Text size="small" color="color.text.subtle">
                      {ticket.status}
                    </Text>
                    <Text size="small" color="color.text.subtle">
                      {formatDate(ticket.created)}
                    </Text>
                  </Inline>
                </Stack>
              </Box>
            ))}
            {dealer.ticketsTruncated && (
              <Text size="small" color="color.text.subtle">
                Showing the most recent {dealer.tickets.length} tickets.
              </Text>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}

function setupMessage(result) {
  const field = result.fieldName || "Vendor";
  switch (result.state) {
    case "ambiguous_field":
      return `More than one custom field is named "${field}". Rename or remove the duplicate so Afluente can trace complaints without guessing.`;
    case "unsupported_field":
      return `The "${field}" field type is not supported. Use a Select list (single choice) or a Short text field.`;
    default:
      return `No SKU/vendor link configured. Afluente needs a custom field named "${field}" to trace each complaint to a dealer. It never guesses a dealer from the ticket text.`;
  }
}

function overviewNote(result) {
  const status = result.classification?.status;
  const unsorted = result.totals?.unclassified || 0;
  if (status === "unavailable") {
    return "Complaint types are unavailable right now, so no pattern can be shown by type.";
  }
  if (status === "partial" || unsorted > 0) {
    return `${plural(unsorted || result.classification?.skipped || 0, "ticket")} still to be sorted into a complaint type. Press Refresh to continue.`;
  }
  return null;
}

// Shown when no ticket is linked to a dealer yet: one click creates a realistic
// sample in a project of the person's choice.
function SampleCard({ onResult }) {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(null);
  const [busyKey, setBusyKey] = useState(null);

  useEffect(() => {
    invoke("listProjects")
      .then((res) => {
        if (res.state === "ok") setProjects(res.projects);
        else setError(res.message);
      })
      .catch(() => setError("Could not list your projects."));
  }, []);

  const load = async (projectKey) => {
    setBusyKey(projectKey);
    try {
      const res = await invoke("loadSampleData", { projectKey });
      if (res.state === "ok") {
        const partial = res.failed.length > 0;
        onResult({
          appearance: partial ? "warning" : "success",
          text: `Created ${res.created} sample tickets in ${res.projectKey}. ${
            partial ? `${res.failed[0]} ` : ""
          }Dealer search takes a few seconds to catch up, so this page refreshes by itself.`,
          reload: true,
        });
      } else {
        onResult({ appearance: "error", text: res.message, reload: false });
      }
    } catch (err) {
      console.error("loadSampleData failed:", err);
      onResult({
        appearance: "error",
        text: "Could not load the sample data.",
        reload: false,
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Box xcss={CARD.clear}>
      <Stack space="space.150">
        <Text weight="bold" size="large">
          Start with sample data
        </Text>
        <Text>
          {`No ticket is linked to a dealer yet. Load a realistic sample in one click: ${SAMPLE_DEALER_COUNT} dealers and ${SAMPLE_TICKETS.length} tickets, covering defective items, wrong items, late deliveries and missing items, plus false claims for the order check to filter out. Nothing needs to be set up first, and the tickets are labelled so you can remove them in one click.`}
        </Text>
        {error && (
          <Text size="small" color="color.text.subtle">
            {error}
          </Text>
        )}
        {!error && projects === null && (
          <Spinner label="Finding your projects" />
        )}
        {projects && projects.length === 0 && (
          <Text size="small" color="color.text.subtle">
            No projects were found that you can add tickets to.
          </Text>
        )}
        {projects && projects.length > 0 && (
          <Stack space="space.100">
            <Text size="small" color="color.text.subtle">
              Choose where to create the sample tickets:
            </Text>
            <Inline space="space.100" shouldWrap>
              {projects.slice(0, 6).map((project) => (
                <Button
                  key={project.key}
                  appearance="primary"
                  isDisabled={busyKey !== null}
                  onClick={() => load(project.key)}
                >
                  {busyKey === project.key
                    ? "Creating tickets..."
                    : `${project.name} (${project.key})`}
                </Button>
              ))}
            </Inline>
          </Stack>
        )}
      </Stack>
    </Box>
  );
}

// Shown under the dealers when sample tickets exist: one click (and one
// confirmation) removes them again.
function SampleFooter({ count, onResult }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      const res = await invoke("removeSampleData");
      if (res.state === "ok") {
        onResult({
          appearance: res.failed > 0 ? "warning" : "success",
          text: `Removed ${res.removed} sample tickets${
            res.failed > 0 ? `; ${res.failed} could not be removed` : ""
          }.`,
          reload: true,
        });
      } else {
        onResult({ appearance: "error", text: res.message, reload: false });
      }
    } catch (err) {
      console.error("removeSampleData failed:", err);
      onResult({
        appearance: "error",
        text: "Could not remove the sample data.",
        reload: false,
      });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <Inline alignBlock="center" spread="space-between">
      <Text size="small" color="color.text.subtle">
        {plural(count, "sample ticket")} included (label afluente-sample).
      </Text>
      {confirming ? (
        <Inline space="space.100">
          <Button appearance="danger" isDisabled={busy} onClick={remove}>
            {busy ? "Removing..." : `Yes, delete ${count}`}
          </Button>
          <Button
            appearance="subtle"
            isDisabled={busy}
            onClick={() => setConfirming(false)}
          >
            Cancel
          </Button>
        </Inline>
      ) : (
        <Button appearance="subtle" onClick={() => setConfirming(true)}>
          Remove sample data
        </Button>
      )}
    </Inline>
  );
}

const App = () => {
  const [result, setResult] = useState(null);
  const [siteUrl, setSiteUrl] = useState("");
  const [loading, setLoading] = useState(true);

  const [sampleNote, setSampleNote] = useState(null);

  // A silent load refreshes the data without flashing the spinner.
  const load = useCallback(async (silent = false) => {
    if (silent !== true) setLoading(true);
    try {
      setResult(await invoke("getOverview"));
    } catch (err) {
      console.error("getOverview invoke failed:", err);
      setResult({
        state: "error",
        message: "Could not load the dealer overview.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    view.getContext().then((ctx) => setSiteUrl(ctx.siteUrl || ""));
    load();
  }, [load]);

  // After the sample is created or removed: show what happened, then refresh
  // again a little later, because Jira's search index takes a few seconds.
  const handleSampleResult = useCallback(
    (outcome) => {
      setSampleNote(outcome);
      if (!outcome.reload) return;
      load(true);
      if (typeof setTimeout === "function") {
        setTimeout(() => load(true), 6000);
        setTimeout(() => load(true), 14000);
      }
    },
    [load],
  );

  const ok = !loading && result?.state === "ok";
  const note = ok ? overviewNote(result) : null;

  return (
    <Stack space="space.250">
      <Inline alignBlock="center" spread="space-between">
        <Text color="color.text.subtle">
          Recurring complaints per dealer
          {ok ? `, last ${result.windowDays} days` : ""}
        </Text>
        <Button appearance="subtle" onClick={() => load()} isDisabled={loading}>
          Refresh
        </Button>
      </Inline>

      {sampleNote && (
        <SectionMessage appearance={sampleNote.appearance}>
          <Text>{sampleNote.text}</Text>
        </SectionMessage>
      )}

      {loading && <Spinner label="Building the overview" />}

      {!loading && result?.state === "error" && (
        <SectionMessage appearance="error">
          <Text>{result.message}</Text>
        </SectionMessage>
      )}

      {!loading &&
        ["not_configured", "ambiguous_field", "unsupported_field"].includes(
          result?.state,
        ) && (
          <SectionMessage title="Overview unavailable" appearance="information">
            <Text>{setupMessage(result)}</Text>
          </SectionMessage>
        )}

      {ok && (
        <Stack space="space.250">
          {result.dealers.length > 0 && (
            <Inline space="space.100" alignBlock="stretch">
              <Tile
                value={result.totals.dealers}
                label="Dealers with complaints"
                hint={`Last ${result.windowDays} days`}
              />
              <Tile
                value={result.totals.dealersWithPattern}
                label="Dealers with a pattern"
                hint={`${result.minDistinctCustomers} customers, one type`}
              />
              <Tile
                value={result.totals.tickets}
                label="Tickets analysed"
                hint="All complaint types"
              />
              <Tile
                value={result.totals.falseClaimsFiltered}
                label="False claims filtered"
                hint="Order matches shipment"
              />
            </Inline>
          )}

          {note && (
            <Text size="small" color="color.text.subtle">
              {note}
            </Text>
          )}

          {result.dealers.length === 0 ? (
            <SampleCard onResult={handleSampleResult} />
          ) : (
            <Stack space="space.150">
              {result.dealers.map((dealer) => (
                <DealerCard
                  key={dealer.vendor}
                  dealer={dealer}
                  siteUrl={result.siteUrl || siteUrl}
                />
              ))}
              {result.dealersTruncated && (
                <Text size="small" color="color.text.subtle">
                  Showing the {result.dealers.length} most serious dealers.
                </Text>
              )}
            </Stack>
          )}

          {result.scanLimitReached && (
            <Text size="small" color="color.text.subtle">
              Only the most recent tickets were scanned, so counts may be
              higher.
            </Text>
          )}
          {result.sampleCount > 0 && (
            <SampleFooter
              count={result.sampleCount}
              onResult={handleSampleResult}
            />
          )}
          <Text size="small" color="color.text.subtle">
            Reports are customer claims, not confirmed faults. A pattern needs{" "}
            {result.minDistinctCustomers} distinct customers with the same
            complaint type.
          </Text>
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
