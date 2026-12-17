import api from "@forge/api";
import { CONFIG } from "../config";
import { loadOverview } from "./index";
import { buildSnapshot, plainSummary } from "../core/overview";
import { answerQuestion } from "../core/ask-flow";
import { withTimeout } from "../core/classify-flow";

// Everything here runs as the person asking (asUser inside loadOverview), never
// as the app, so the agent can only see tickets that person may see. A test
// guards against asApp ever appearing in this folder.

// Sends the question plus the computed dealer data to the Lambda analyst.
// Returns null when the Lambda is not configured, which makes the flow fall
// back to plain figures.
function buildAnalyze() {
  const proxyUrl = process.env.AFLUENTE_PROXY_URL;
  const proxySecret = process.env.AFLUENTE_PROXY_SECRET;
  if (!proxyUrl || !proxySecret) return null;

  return async (question, snapshot) => {
    const res = await withTimeout(
      api.fetch(proxyUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-afluente-secret": proxySecret,
        },
        body: JSON.stringify({ mode: "analyze", question, snapshot }),
      }),
      CONFIG.ANALYZE_TIMEOUT_MS,
    );
    if (!res.ok) throw new Error(`Analyst returned HTTP ${res.status}`);
    const data = await res.json();
    if (!data || typeof data.answer !== "string" || !data.answer.trim()) {
      throw new Error("Analyst returned an unexpected response");
    }
    return {
      answer: data.answer,
      citedTickets: Array.isArray(data.citedTickets) ? data.citedTickets : [],
    };
  };
}

// The action the Rovo agent calls. The question arrives in the person's own
// words; it is never reduced to keywords.
export async function askDealerData(payload) {
  const result = await answerQuestion({
    question: payload?.question,
    loadOverview,
    buildSnapshot: (overview) => buildSnapshot(overview, CONFIG),
    plainSummary: (overview) => plainSummary(overview, CONFIG),
    analyze: buildAnalyze(),
  });
  // Only what the agent needs to answer. Internal workings stay internal.
  return { answer: result.answer, tickets: result.tickets };
}
