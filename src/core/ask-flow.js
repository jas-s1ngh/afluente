// Afluente Rovo action flow. All I/O comes in through function arguments, so
// this is unit-tested without Forge, the network or a language model.
//
// What happens when someone asks the agent a question:
//   1. The overview is computed deterministically from live tickets.
//   2. The language model (running in our Lambda) reads that data and answers
//      the question in plain language, restricted to the data it was given.
//   3. If the model is unavailable, the plain figures are returned instead, so
//      the agent still answers truthfully. It never answers from guesses.

const MAX_QUESTION_CHARS = 500;
const TICKET_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;

// Turns ticket keys into real links on THIS site. The agent's own model must
// never build a link, so the action hands it finished ones. Without a site
// address the keys are returned without links.
export function linkTickets(keys, siteUrl) {
  const base = typeof siteUrl === "string" ? siteUrl.replace(/\/+$/, "") : "";
  return (Array.isArray(keys) ? keys : [])
    .filter((key) => typeof key === "string" && TICKET_KEY.test(key))
    .map((key) => ({ key, url: base ? `${base}/browse/${key}` : null }));
}

function ticketsLine(tickets) {
  if (tickets.length === 0) return "";
  const parts = tickets.map((t) => (t.url ? `[${t.key}](${t.url})` : t.key));
  return `\nTickets: ${parts.join(", ")}`;
}

export function setupProblemMessage(overview) {
  const field = overview?.fieldName || "Vendor";
  switch (overview?.state) {
    case "not_configured":
      return `I can't answer yet: this site has no custom field named "${field}", so complaints can't be traced to a dealer. Afluente never guesses a dealer from ticket text.`;
    case "ambiguous_field":
      return `I can't answer yet: more than one custom field is named "${field}". Rename or remove the duplicate so complaints can be traced without guessing.`;
    case "unsupported_field":
      return `I can't answer yet: the "${field}" field type isn't supported. Use a Select list (single choice) or a Short text field.`;
    default:
      return "I couldn't read the dealer data just now. Please try again in a moment.";
  }
}

// deps: {
//   loadOverview(): Promise<overview>,
//   buildSnapshot(overview): object,
//   plainSummary(overview): string,
//   analyze(question, snapshot): Promise<{ answer, citedTickets: [keys] }>  (or null when not configured)
// }
export async function answerQuestion({
  question,
  loadOverview,
  buildSnapshot,
  plainSummary,
  analyze,
}) {
  const asked =
    typeof question === "string"
      ? question.trim().slice(0, MAX_QUESTION_CHARS)
      : "";
  if (!asked) {
    return {
      source: "none",
      answer:
        "Ask me about your dealers, for example: which dealers have a complaint pattern right now?",
      tickets: [],
    };
  }

  let overview;
  try {
    overview = await loadOverview();
  } catch (err) {
    console.error("Dealer data could not be loaded:", err);
    return {
      source: "error",
      answer: setupProblemMessage({ state: "error" }),
      tickets: [],
    };
  }
  if (!overview || overview.state !== "ok") {
    return {
      source: "setup",
      answer: setupProblemMessage(overview),
      tickets: [],
    };
  }

  // Nothing linked to a dealer yet: say how to get data, instead of a blank answer.
  if ((overview.totals?.dealers || 0) === 0) {
    return {
      source: "empty",
      answer:
        "No tickets are linked to a dealer yet, so there is nothing to analyse. Open Apps > Afluente and choose Load sample data to explore, or link your own tickets to dealers.",
      tickets: [],
    };
  }

  // Be upfront when some tickets are not sorted into complaint types yet.
  const unsorted = overview.totals?.unclassified || 0;
  const caveat =
    unsorted > 0
      ? `\nNote: ${unsorted} ticket${unsorted === 1 ? " is" : "s are"} not yet sorted into a complaint type, so type counts may be incomplete.`
      : "";

  if (typeof analyze === "function") {
    try {
      const result = await analyze(asked, buildSnapshot(overview));
      const tickets = linkTickets(result.citedTickets, overview.siteUrl);
      return {
        source: "analysis",
        answer: result.answer + caveat + ticketsLine(tickets),
        tickets,
      };
    } catch (err) {
      console.warn(
        `Analyst unavailable, answering with plain figures: ${err.message}`,
      );
    }
  }

  return {
    source: "plain",
    answer: `${plainSummary(overview)}${caveat}\n(The written analysis is unavailable right now, so these are the plain figures.)`,
    tickets: [],
  };
}
