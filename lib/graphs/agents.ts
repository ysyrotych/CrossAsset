// ── Graph Builder — Multi-Agent Pipeline ─────────────────────────────────────
// Token-efficient: Haiku for routing/scoring, Sonnet only for deep analysis.
// Each agent is a pure function: input JSON → output JSON.

import type { ChartProposal, ChartSpec, ResearchRequest, FlowDiagramSpec, BrandingOptions } from "./types";
import { buildSourceText, buildCaption } from "./formatting";
import { SOURCE_LABELS } from "./dataSources";

const ANTHROPIC_BASE = "https://api.anthropic.com/v1/messages";
const HAIKU = "claude-haiku-4-5-20251001";
const SONNET = "claude-sonnet-4-6";

function headers() {
  return {
    "Content-Type": "application/json",
    "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
    "anthropic-version": "2023-06-01",
  };
}

async function callClaude(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 1024
): Promise<{ text: string; input_tokens: number; output_tokens: number }> {
  const r = await fetch(ANTHROPIC_BASE, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });
  if (!r.ok) {
    const err = await r.text();
    throw new Error(`Claude ${model} error ${r.status}: ${err}`);
  }
  const json = await r.json() as {
    content: { type: string; text: string }[];
    usage: { input_tokens: number; output_tokens: number };
  };
  const text = json.content.find((c) => c.type === "text")?.text ?? "";
  return { text, input_tokens: json.usage.input_tokens, output_tokens: json.usage.output_tokens };
}

function extractJSON<T>(text: string): T {
  const m = text.match(/```json\s*([\s\S]*?)```/) ?? text.match(/\{[\s\S]*\}/);
  const raw = m ? (m[1] ?? m[0]) : text;
  return JSON.parse(raw) as T;
}

// ── Agent 1: Idea Parser (Haiku) ──────────────────────────────────────────────
// Input: free-text research idea
// Output: 3-5 chart proposals

const IDEA_SYSTEM = `You are a senior equity research analyst and quant at a top-tier investment bank.
You propose institutional-quality data visualizations to support investment theses.
Always respond with valid JSON only, no commentary outside the JSON block.

AVAILABLE DATA SOURCES:
- FRED: Macroeconomic data (GDP, CPI, unemployment, Fed Funds, yield curve, etc.)
- YahooFinance: Stock prices, indices, ETFs. Use ticker symbols.
- BLS: Labor statistics (payrolls, CPI components, PPI)
- BEA: GDP components, personal income
- Finnhub: Stock prices and financial data
- Custom: User-uploaded custom CSV data

CHART TYPES AVAILABLE:
line, area, bar, bar_stacked, combo (bar+line dual axis), scatter, waterfall, heatmap, dot_plot

TRANSFORM OPTIONS: none, pct_change, indexed_100, yoy

RULES:
1. Each data series must use EXACTLY ONE source
2. Propose 3-5 chart candidates, ranked best to worst
3. Use real FRED series IDs (e.g. FEDFUNDS, CPIAUCSL, UNRATE, GS10, T10Y2Y, GDP)
4. Use real Yahoo Finance tickers (e.g. ^GSPC, ^NDX, ^VIX, TLT, GLD)
5. Use real BLS series IDs (e.g. CES0000000001, LNS14000000)
6. Make charts that tell a CLEAR STORY with real insight, not just data display
7. For combo charts: bars on left axis, line on right axis`;

export async function ideaAgent(
  idea: string,
  enabledSources: string[]
): Promise<{ proposals: ChartProposal[]; thesis_summary: string; timeframe: string; tokens: number }> {
  const sourcesStr = enabledSources.map((s) => SOURCE_LABELS[s] ?? s).join(", ");
  const prompt = `Research idea: "${idea}"

Available sources for this request: ${sourcesStr}

Respond with this exact JSON structure:
{
  "thesis_summary": "2-sentence description of what this chart set is trying to show",
  "timeframe": "e.g. 10Y, 5Y, 3Y, 1Y, 6M",
  "proposals": [
    {
      "id": "chart_1",
      "chart_type": "line",
      "title": "Federal Funds Rate vs. 10-Year Treasury Yield",
      "subtitle": "Basis points, 2015-2025",
      "x_label": "Date",
      "y_left_label": "Rate (%)",
      "y_right_label": null,
      "series": [
        {
          "id": "s1",
          "label": "Fed Funds Rate",
          "source": "FRED",
          "series_id": "FEDFUNDS",
          "metric": null,
          "transform": "none",
          "axis": "left"
        }
      ],
      "timeframe_years": 10,
      "rationale": "Why this chart supports the thesis",
      "insight": "The key observation this chart makes — the 'so what'",
      "difficulty": "simple"
    }
  ]
}`;

  const result = await callClaude(HAIKU, IDEA_SYSTEM, prompt, 2000);
  const parsed = extractJSON<{ thesis_summary: string; timeframe: string; proposals: ChartProposal[] }>(result.text);

  // Assign exhibit numbers
  parsed.proposals = parsed.proposals.map((p, i) => ({ ...p, exhibit_number: i + 1 }));

  return {
    proposals: parsed.proposals,
    thesis_summary: parsed.thesis_summary,
    timeframe: parsed.timeframe,
    tokens: result.input_tokens + result.output_tokens,
  };
}

// ── Agent 2: Chart Analyst (Sonnet) ───────────────────────────────────────────
// Input: proposal + resolved data
// Output: enriched chart spec with insight text, annotations, source attribution

const ANALYST_SYSTEM = `You are a senior equity research analyst at Goldman Sachs writing institutional chart commentary.
Your job is to look at the data and generate:
1. A sharp, specific insight (1-2 sentences, like you would write under a GS exhibit)
2. 1-3 annotations marking the most important turning points or events on the chart
3. Final formatting decisions

Output valid JSON only. Be specific — reference actual numbers and dates from the data.`;

export async function analystAgent(
  proposal: ChartProposal,
  resolvedSeries: { id: string; label: string; latest_value: number; latest_date: string; data: { date: string; value: number }[] }[],
  houseStyle: string
): Promise<{ insight_text: string; annotations: ChartSpec["annotations"]; final_title: string; source_text: string }> {
  const dataPreview = resolvedSeries.map((s) => {
    const pts = s.data.slice(-24); // last 24 points for context
    const vals = pts.map((p) => `${p.date}:${p.value.toFixed(2)}`).join(", ");
    return `${s.label} (latest: ${s.latest_value.toFixed(2)} on ${s.latest_date}): ${vals}`;
  }).join("\n");

  const sources = [...new Set(proposal.series.map((s) => SOURCE_LABELS[s.source] ?? s.source))];
  const sourceText = buildSourceText(sources, houseStyle as never);

  // For simple charts skip Sonnet and use Haiku
  if (proposal.difficulty === "simple") {
    const prompt = `Chart: "${proposal.title}"
Thesis insight to convey: "${proposal.insight}"
Data preview:
${dataPreview}

Generate a 1-2 sentence institutional-quality insight commentary for this chart.
JSON: { "insight_text": "...", "annotations": [], "final_title": "${proposal.title}", "source_text": "${sourceText}" }`;

    const result = await callClaude(HAIKU, ANALYST_SYSTEM, prompt, 400);
    return extractJSON(result.text);
  }

  // Complex/moderate charts use Sonnet
  const prompt = `Chart: "${proposal.title}"
Type: ${proposal.chart_type}
Thesis: "${proposal.insight}"

Data:
${dataPreview}

Identify the 2-3 most important moments in this data and write sharp institutional commentary.
JSON format:
{
  "insight_text": "1-2 sentences. Be specific with numbers and dates.",
  "annotations": [
    { "series_id": "s1", "date": "2022-03-16", "label": "Fed begins hiking", "position": "top" }
  ],
  "final_title": "Refined chart title if needed, else keep original",
  "source_text": "${sourceText}"
}`;

  const result = await callClaude(SONNET, ANALYST_SYSTEM, prompt, 600);
  return extractJSON(result.text);
}

// ── Agent 3: Flow Diagram Generator (Haiku) ───────────────────────────────────

const FLOW_SYSTEM = `You are a visual analyst creating institutional flow diagrams for equity research.
Generate precise node and edge specifications for SVG rendering.
Nodes have x,y positions on a 900x600 canvas (nodes are 140x50px by default).
Layout the diagram left-to-right or top-down based on diagram_type.
Output valid JSON only.`;

export async function flowAgent(
  description: string,
  diagramType: FlowDiagramSpec["diagram_type"],
  branding: BrandingOptions,
  documentText?: string
): Promise<FlowDiagramSpec> {
  const context = documentText ? `\nDocument context:\n${documentText.slice(0, 3000)}` : "";
  const prompt = `Create a ${diagramType.replace(/_/g, " ")} diagram for:
"${description}"${context}

Use these node types: entity, process, metric, decision, external
Layout: ${diagramType === "org_chart" || diagramType === "decision_tree" ? "top_down" : "left_right"}

JSON format:
{
  "title": "Diagram title",
  "subtitle": "optional subtitle",
  "nodes": [
    { "id": "n1", "type": "entity", "label": "NVIDIA", "sublabel": "GPU Supplier", "x": 50, "y": 250, "width": 140, "height": 50 }
  ],
  "edges": [
    { "id": "e1", "from": "n1", "to": "n2", "label": "GPUs", "style": "solid", "arrow": "forward" }
  ],
  "layout": "left_right",
  "diagram_type": "${diagramType}",
  "source_text": ""
}`;

  const result = await callClaude(HAIKU, FLOW_SYSTEM, prompt, 1500);
  const parsed = extractJSON<Omit<FlowDiagramSpec, "branding">>(result.text);
  return { ...parsed, branding };
}

// ── Agent 4: Chat Refinement (Haiku or Sonnet) ────────────────────────────────

const REFINE_SYSTEM = `You are a senior research analyst refining a data visualization.
Given the current chart specification and user feedback, suggest specific changes.
Be precise: suggest different series IDs, transforms, annotations, or titles.
Output JSON only: { "changes": string, "updated_proposal": {...partial ChartProposal fields to update...} }`;

export async function refineAgent(
  currentProposal: ChartProposal,
  feedback: string
): Promise<{ changes: string; updated_proposal: Partial<ChartProposal> }> {
  const prompt = `Current chart:
${JSON.stringify(currentProposal, null, 2)}

User feedback: "${feedback}"

What specific changes should be made? Output JSON.`;

  const result = await callClaude(HAIKU, REFINE_SYSTEM, prompt, 800);
  return extractJSON(result.text);
}

// ── Insight text for export fallback ─────────────────────────────────────────

export function buildFallbackInsight(proposal: ChartProposal): string {
  return proposal.insight || `This chart illustrates ${proposal.title.toLowerCase()}.`;
}

// ── Build final ChartSpec from parts ─────────────────────────────────────────

export function buildChartSpec(
  req: ResearchRequest,
  resolvedSeries: ChartSpec["resolved_series"],
  analystOutput: { insight_text: string; annotations: ChartSpec["annotations"]; final_title: string; source_text: string },
  exhibitNumber: number
): ChartSpec {
  const style = req.house_style;
  const prefix = style === "jpmorgan" || style === "evercore" ? "Figure" as const
    : style === "bofa" ? "Chart" as const : "Exhibit" as const;

  return {
    proposal: req.proposal,
    resolved_series: resolvedSeries,
    house_style: style,
    exhibit_prefix: prefix,
    exhibit_number: exhibitNumber,
    final_title: analystOutput.final_title || req.proposal.title,
    final_subtitle: req.proposal.subtitle,
    source_text: analystOutput.source_text,
    annotations: analystOutput.annotations ?? [],
    insight_text: analystOutput.insight_text,
    branding: req.branding,
  };
}

export { buildCaption };
