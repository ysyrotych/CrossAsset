"use client";

import { useState, useRef, useCallback } from "react";
import AppShell from "@/components/layout/AppShell";
import ChartRenderer from "@/components/graphs/ChartRenderer";
import FlowDiagram from "@/components/graphs/FlowDiagram";
import ExcelChart from "@/components/graphs/ExcelChart";
import { STYLES, CHART_TYPE_LABELS } from "@/lib/graphs/formatting";
import type {
  ChartProposal, ChartSpec, HouseStyle, DataSource, FlowDiagramSpec,
  ExcelChartSpec, BrandingOptions, ResearchRequest, DataSeriesRequest,
} from "@/lib/graphs/types";

// ── Default branding ──────────────────────────────────────────────────────────

const DEFAULT_BRANDING: BrandingOptions = {
  show_footer: true,
  author_name: "Yulian Syrotych",
  firm_name: "CrossAsset",
  tagline: "Yulian Syrotych × CrossAsset",
  show_logo: true,
};

// ── Source toggle ─────────────────────────────────────────────────────────────

const ALL_SOURCES: { id: DataSource; label: string }[] = [
  { id: "FRED", label: "FRED" },
  { id: "YahooFinance", label: "Yahoo Finance" },
  { id: "BLS", label: "BLS" },
  { id: "BEA", label: "BEA" },
  { id: "Finnhub", label: "Finnhub" },
  { id: "Custom", label: "Custom Data" },
];

// ── House style labels ────────────────────────────────────────────────────────

const STYLE_OPTIONS = Object.entries(STYLES).map(([k, v]) => ({ id: k as HouseStyle, label: v.name }));

// ── Flow diagram type options ─────────────────────────────────────────────────

const FLOW_TYPES: { id: FlowDiagramSpec["diagram_type"]; label: string }[] = [
  { id: "business_model", label: "Business Model" },
  { id: "supply_chain", label: "Supply Chain" },
  { id: "decision_tree", label: "Decision Tree" },
  { id: "org_chart", label: "Org Chart" },
  { id: "market_map", label: "Market Map" },
  { id: "process_flow", label: "Process Flow" },
];

// ── Main page ─────────────────────────────────────────────────────────────────

export default function GraphBuilderPage() {
  const [tab, setTab] = useState<"studio" | "excel" | "flows">("studio");

  return (
    <AppShell>
      <div className="p-6 max-w-[1400px] mx-auto">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-[var(--ca-text)] tracking-tight">Graph Builder</h1>
          <p className="text-sm text-[var(--ca-text-2)] mt-1">
            Institutional-quality charts powered by AI · Goldman Sachs & JPMorgan formatting standards
          </p>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 mb-6 border-b border-[var(--ca-border)]">
          {[
            { id: "studio", label: "AI Chart Studio" },
            { id: "excel", label: "Excel-Style Charts" },
            { id: "flows", label: "Logic Maps & Flows" },
          ].map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setTab(id as typeof tab)}
              className={[
                "px-5 py-2.5 text-[13px] font-medium border-b-2 transition-all -mb-px",
                tab === id
                  ? "border-[var(--ca-accent)] text-[var(--ca-text)]"
                  : "border-transparent text-[var(--ca-text-2)] hover:text-[var(--ca-text)]",
              ].join(" ")}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "studio" && <AIStudio />}
        {tab === "excel" && <ExcelTab />}
        {tab === "flows" && <FlowsTab />}
      </div>
    </AppShell>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB 1: AI Chart Studio
// ═══════════════════════════════════════════════════════════════════════════════

function AIStudio() {
  const [idea, setIdea] = useState("");
  const [sources, setSources] = useState<DataSource[]>(["FRED", "YahooFinance"]);
  const [style, setStyle] = useState<HouseStyle>("crossasset");
  const [branding, setBranding] = useState<BrandingOptions>(DEFAULT_BRANDING);
  const [loading, setLoading] = useState<"idle" | "parsing" | "building">("idle");
  const [phase, setPhase] = useState("");
  const [proposals, setProposals] = useState<ChartProposal[]>([]);
  const [thesis, setThesis] = useState("");
  const [selected, setSelected] = useState<ChartProposal | null>(null);
  const [chartSpec, setChartSpec] = useState<ChartSpec | null>(null);
  const [error, setError] = useState("");
  const [chat, setChat] = useState("");
  const [chatMessages, setChatMessages] = useState<{ role: "user" | "ai"; text: string }[]>([]);
  const [customData, setCustomData] = useState<{ name: string; rows: { date: string; value: number }[] }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const toggleSource = (s: DataSource) => {
    setSources((prev) => prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]);
  };

  // Phase 1: Parse idea → proposals
  const parseIdea = async () => {
    if (!idea.trim()) return;
    setError("");
    setLoading("parsing");
    setPhase("Parsing research idea…");
    setProposals([]);
    setSelected(null);
    setChartSpec(null);

    try {
      const r = await fetch("/api/graphs/idea", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea, enabled_sources: sources, house_style: style }),
      });
      const json = await r.json() as { proposals?: ChartProposal[]; thesis_summary?: string; error?: string };
      if (!r.ok || json.error) throw new Error(json.error ?? "Failed");
      setThesis(json.thesis_summary ?? "");
      setProposals(json.proposals ?? []);
      setPhase("Select a chart concept below");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading("idle");
    }
  };

  // Phase 2: Build selected chart
  const buildChart = useCallback(async (proposal: ChartProposal) => {
    setSelected(proposal);
    setChartSpec(null);
    setLoading("building");
    setPhase(`Fetching data & analyzing "${proposal.title}"…`);

    try {
      const req: ResearchRequest = {
        proposal,
        house_style: style,
        branding,
        custom_data: customData,
      };
      const r = await fetch("/api/graphs/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      const json = await r.json() as { chart_spec?: ChartSpec; error?: string };
      if (!r.ok || json.error) throw new Error(json.error ?? "Failed");
      setChartSpec(json.chart_spec ?? null);
      setPhase("Chart ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading("idle");
    }
  }, [style, branding, customData]);

  // Chat refinement
  const sendChat = async () => {
    if (!chat.trim() || !selected) return;
    const userMsg = chat.trim();
    setChat("");
    setChatMessages((prev) => [...prev, { role: "user", text: userMsg }]);

    try {
      const r = await fetch("/api/graphs/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposal: selected,
          house_style: style,
          branding,
          custom_data: customData,
          user_feedback: userMsg,
        } satisfies ResearchRequest),
      });
      const json = await r.json() as { chart_spec?: ChartSpec };
      if (json.chart_spec) {
        setChartSpec(json.chart_spec);
        setChatMessages((prev) => [...prev, { role: "ai", text: "Chart updated based on your feedback." }]);
      }
    } catch {
      setChatMessages((prev) => [...prev, { role: "ai", text: "Failed to refine chart." }]);
    }
  };

  // Export
  const exportChart = async (format: "excel" | "code") => {
    if (!chartSpec) return;
    const r = await fetch("/api/graphs/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chart_spec: chartSpec, format }),
    });
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = format === "code" ? `chart_${chartSpec.exhibit_number}.tsx` : `${chartSpec.final_title.replace(/[^a-z0-9]/gi, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Custom file upload (CSV)
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const lines = text.trim().split("\n");
      if (lines.length < 2) return;
      const headers = lines[0].split(",").map((h) => h.trim());
      const dateIdx = headers.findIndex((h) => h.toLowerCase().includes("date") || h.toLowerCase() === "period");
      if (dateIdx < 0) return;
      for (let col = 0; col < headers.length; col++) {
        if (col === dateIdx) continue;
        const name = headers[col];
        const rows = lines.slice(1).map((line) => {
          const cells = line.split(",");
          return { date: (cells[dateIdx] ?? "").trim(), value: parseFloat((cells[col] ?? "0").trim()) };
        }).filter((r) => r.date && !isNaN(r.value));
        if (rows.length > 0) {
          setCustomData((prev) => [...prev.filter((d) => d.name !== name), { name, rows }]);
        }
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="grid grid-cols-[380px,1fr] gap-6">
      {/* ── Left panel ── */}
      <div className="space-y-5">
        {/* Idea input */}
        <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4">
          <label className="block text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest mb-2">
            Research Idea / Thesis
          </label>
          <textarea
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="e.g. The yield curve inversion predicts recession within 18 months. Show the relationship between the 2Y-10Y spread and subsequent GDP growth."
            className="w-full text-sm border border-[var(--ca-border)] rounded-lg p-3 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/30 bg-[var(--ca-bg)]"
            rows={5}
          />
          <button
            onClick={parseIdea}
            disabled={loading !== "idle" || !idea.trim()}
            className="mt-3 w-full py-2.5 bg-[var(--ca-accent)] text-white text-sm font-semibold rounded-lg hover:opacity-90 transition disabled:opacity-40"
          >
            {loading === "parsing" ? "Analyzing…" : "Propose Charts"}
          </button>
        </div>

        {/* Data sources */}
        <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4">
          <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest mb-3">Data Sources</p>
          <div className="flex flex-wrap gap-2">
            {ALL_SOURCES.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => toggleSource(id)}
                className={[
                  "px-2.5 py-1 text-xs rounded-md border font-medium transition",
                  sources.includes(id)
                    ? "bg-[var(--ca-accent)] text-white border-[var(--ca-accent)]"
                    : "bg-transparent text-[var(--ca-text-2)] border-[var(--ca-border)] hover:border-[var(--ca-text-2)]",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Custom upload */}
          <div className="mt-3 pt-3 border-t border-[var(--ca-border)]">
            <button
              onClick={() => fileRef.current?.click()}
              className="text-xs text-blue-600 underline"
            >
              Upload custom CSV data
            </button>
            <input ref={fileRef} type="file" accept=".csv" onChange={handleFile} className="hidden" />
            {customData.length > 0 && (
              <div className="mt-2 space-y-1">
                {customData.map((d) => (
                  <div key={d.name} className="flex items-center gap-2 text-xs text-[var(--ca-text-2)]">
                    <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
                    {d.name} ({d.rows.length} rows)
                    <button onClick={() => setCustomData((p) => p.filter((x) => x.name !== d.name))} className="text-red-400 ml-auto">×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* House style */}
        <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4">
          <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest mb-3">House Style</p>
          <div className="grid grid-cols-2 gap-2">
            {STYLE_OPTIONS.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => setStyle(id)}
                className={[
                  "px-3 py-2 text-xs rounded-lg border font-medium text-left transition",
                  style === id
                    ? "bg-[var(--ca-accent)] text-white border-[var(--ca-accent)]"
                    : "bg-transparent text-[var(--ca-text-2)] border-[var(--ca-border)] hover:border-[var(--ca-text-2)]",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Branding */}
        <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4">
          <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest mb-3">Branding</p>
          <label className="flex items-center gap-2 cursor-pointer mb-2">
            <input
              type="checkbox"
              checked={branding.show_footer}
              onChange={(e) => setBranding((b) => ({ ...b, show_footer: e.target.checked }))}
              className="rounded"
            />
            <span className="text-xs text-[var(--ca-text-2)]">Show footer</span>
          </label>
          <input
            type="text"
            value={branding.tagline}
            onChange={(e) => setBranding((b) => ({ ...b, tagline: e.target.value }))}
            className="w-full text-xs border border-[var(--ca-border)] rounded px-2 py-1.5 bg-[var(--ca-bg)] focus:outline-none"
            placeholder="Yulian Syrotych × CrossAsset"
          />
        </div>
      </div>

      {/* ── Right panel ── */}
      <div className="space-y-5">
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
        )}

        {/* Thesis summary */}
        {thesis && (
          <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
            <p className="text-xs font-semibold text-blue-900 uppercase tracking-widest mb-1">Thesis</p>
            <p className="text-sm text-blue-900 leading-relaxed">{thesis}</p>
          </div>
        )}

        {/* Progress */}
        {loading !== "idle" && (
          <div className="flex items-center gap-3 bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4">
            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-[var(--ca-text-2)]">{phase}</span>
          </div>
        )}

        {/* Proposals */}
        {proposals.length > 0 && !chartSpec && (
          <div>
            <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest mb-3">Chart Proposals — Select One</p>
            <div className="grid grid-cols-1 gap-3">
              {proposals.map((p) => (
                <ProposalCard
                  key={p.id}
                  proposal={p}
                  selected={selected?.id === p.id}
                  loading={loading === "building" && selected?.id === p.id}
                  onClick={() => buildChart(p)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Chart output */}
        {chartSpec && (
          <div>
            {/* Back button */}
            <button
              onClick={() => { setChartSpec(null); setSelected(null); }}
              className="text-xs text-[var(--ca-text-2)] hover:text-[var(--ca-text)] mb-4 flex items-center gap-1"
            >
              ← Back to proposals
            </button>

            {/* The chart */}
            <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-5">
              <ChartRenderer spec={chartSpec} height={340} />
            </div>

            {/* Export actions */}
            <div className="mt-3 flex gap-2">
              <button
                onClick={() => exportChart("excel")}
                className="px-3 py-1.5 text-xs border border-[var(--ca-border)] rounded-lg text-[var(--ca-text-2)] hover:border-green-600 hover:text-green-700 transition"
              >
                Export CSV (Excel)
              </button>
              <button
                onClick={() => exportChart("code")}
                className="px-3 py-1.5 text-xs border border-[var(--ca-border)] rounded-lg text-[var(--ca-text-2)] hover:border-blue-600 hover:text-blue-700 transition"
              >
                Export Code (.tsx)
              </button>
            </div>

            {/* Chat refinement */}
            <div className="mt-5 bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4">
              <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest mb-3">Refine with AI</p>
              {chatMessages.length > 0 && (
                <div className="space-y-2 mb-3 max-h-40 overflow-y-auto">
                  {chatMessages.map((m, i) => (
                    <div key={i} className={`text-xs rounded-lg px-3 py-2 ${m.role === "user" ? "bg-blue-50 text-blue-900 ml-8" : "bg-[var(--ca-bg)] text-[var(--ca-text-2)] mr-8"}`}>
                      {m.text}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={chat}
                  onChange={(e) => setChat(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && sendChat()}
                  placeholder="e.g. Add the 30-year yield. Change to indexed. Annotate 2008 crisis."
                  className="flex-1 text-xs border border-[var(--ca-border)] rounded-lg px-3 py-2 bg-[var(--ca-bg)] focus:outline-none"
                />
                <button
                  onClick={sendChat}
                  className="px-3 py-2 bg-[var(--ca-accent)] text-white text-xs rounded-lg hover:opacity-90 transition"
                >
                  Send
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Empty state */}
        {loading === "idle" && !proposals.length && !chartSpec && (
          <div className="flex flex-col items-center justify-center h-80 text-center text-[var(--ca-text-3)]">
            <div className="text-5xl mb-4 opacity-30">📊</div>
            <p className="text-sm font-medium">Write a research idea and click Propose Charts</p>
            <p className="text-xs mt-1 max-w-xs">AI will propose 3-5 institutional-quality chart concepts backed by real data</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Proposal card component ───────────────────────────────────────────────────

function ProposalCard({
  proposal, selected, loading, onClick,
}: {
  proposal: ChartProposal;
  selected: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className={[
        "text-left w-full border rounded-xl p-4 transition-all",
        selected
          ? "border-blue-500 bg-blue-50 ring-2 ring-blue-500/20"
          : "border-[var(--ca-border)] bg-[var(--ca-surface)] hover:border-blue-300",
        loading ? "opacity-60" : "",
      ].join(" ")}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs bg-[var(--ca-accent)] text-white px-1.5 py-0.5 rounded font-mono">
              {CHART_TYPE_LABELS[proposal.chart_type]}
            </span>
            <span className={[
              "text-xs px-1.5 py-0.5 rounded",
              proposal.difficulty === "simple" ? "bg-green-100 text-green-700"
                : proposal.difficulty === "moderate" ? "bg-yellow-100 text-yellow-700"
                : "bg-red-100 text-red-700",
            ].join(" ")}>
              {proposal.difficulty}
            </span>
          </div>
          <p className="text-sm font-semibold text-[var(--ca-text)] mb-1">{proposal.title}</p>
          <p className="text-xs text-[var(--ca-text-2)] leading-relaxed">{proposal.insight}</p>
          <div className="flex flex-wrap gap-1 mt-2">
            {proposal.series.map((s) => (
              <span key={s.id} className="text-[10px] bg-[var(--ca-bg)] border border-[var(--ca-border)] px-1.5 py-0.5 rounded text-[var(--ca-text-3)]">
                {s.source}: {s.series_id}
              </span>
            ))}
          </div>
        </div>
        {loading && <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin shrink-0 mt-1" />}
      </div>
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB 2: Excel-Style Charts
// ═══════════════════════════════════════════════════════════════════════════════

function ExcelTab() {
  const [spec, setSpec] = useState<ExcelChartSpec>({
    chart_type: "line",
    title: "My Chart",
    series: [],
    show_data_table: true,
    show_legend: true,
    show_gridlines: true,
  });
  const [loading, setLoading] = useState(false);
  const [chartSpec, setChartSpec] = useState<ExcelChartSpec | null>(null);

  const addSeries = () => {
    const newSeries: DataSeriesRequest = {
      id: `s${spec.series.length + 1}`,
      label: `Series ${spec.series.length + 1}`,
      source: "FRED",
      series_id: "",
      transform: "none",
      axis: "left",
    };
    setSpec((s) => ({ ...s, series: [...s.series, newSeries] }));
  };

  const updateSeries = (idx: number, field: keyof DataSeriesRequest, value: string) => {
    setSpec((s) => ({
      ...s,
      series: s.series.map((sr, i) => i === idx ? { ...sr, [field]: value } : sr),
    }));
  };

  const removeSeries = (idx: number) => {
    setSpec((s) => ({ ...s, series: s.series.filter((_, i) => i !== idx) }));
  };

  const build = async () => {
    if (!spec.series.some((s) => s.series_id)) return;
    setLoading(true);
    try {
      const r = await fetch("/api/graphs/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposal: {
            id: "excel",
            chart_type: spec.chart_type,
            title: spec.title,
            x_label: "Date",
            y_left_label: "",
            series: spec.series.filter((s) => s.series_id),
            timeframe_years: 5,
            rationale: "",
            insight: "",
            difficulty: "simple",
            exhibit_number: 1,
          },
          house_style: "crossasset",
          branding: DEFAULT_BRANDING,
        }),
      });
      const json = await r.json() as { chart_spec?: { resolved_series?: ExcelChartSpec["resolved_series"] }; error?: string };
      if (json.chart_spec) {
        setChartSpec({ ...spec, resolved_series: json.chart_spec.resolved_series });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-[320px,1fr] gap-6">
      <div className="space-y-4">
        <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4 space-y-3">
          <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest">Chart Settings</p>

          <div>
            <label className="text-xs text-[var(--ca-text-2)] mb-1 block">Title</label>
            <input
              value={spec.title}
              onChange={(e) => setSpec((s) => ({ ...s, title: e.target.value }))}
              className="w-full text-xs border border-[var(--ca-border)] rounded px-2 py-1.5 bg-[var(--ca-bg)] focus:outline-none"
            />
          </div>

          <div>
            <label className="text-xs text-[var(--ca-text-2)] mb-1 block">Chart Type</label>
            <select
              value={spec.chart_type}
              onChange={(e) => setSpec((s) => ({ ...s, chart_type: e.target.value as ExcelChartSpec["chart_type"] }))}
              className="w-full text-xs border border-[var(--ca-border)] rounded px-2 py-1.5 bg-[var(--ca-bg)] focus:outline-none"
            >
              {["line", "bar", "bar_stacked", "combo", "scatter"].map((t) => (
                <option key={t} value={t}>{CHART_TYPE_LABELS[t as keyof typeof CHART_TYPE_LABELS] ?? t}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            {["show_data_table", "show_legend", "show_gridlines"].map((k) => (
              <label key={k} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={spec[k as keyof ExcelChartSpec] as boolean}
                  onChange={(e) => setSpec((s) => ({ ...s, [k]: e.target.checked }))}
                  className="rounded"
                />
                <span className="text-xs text-[var(--ca-text-2)]">{k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Series */}
        <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest">Data Series</p>
            <button onClick={addSeries} className="text-xs text-blue-600 hover:underline">+ Add</button>
          </div>
          {spec.series.map((s, idx) => (
            <div key={s.id} className="border border-[var(--ca-border)] rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--ca-text)]">{s.label}</span>
                <button onClick={() => removeSeries(idx)} className="text-red-400 text-xs">×</button>
              </div>
              <input
                value={s.label}
                onChange={(e) => updateSeries(idx, "label", e.target.value)}
                placeholder="Label"
                className="w-full text-xs border border-[var(--ca-border)] rounded px-2 py-1 bg-[var(--ca-bg)] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1">
                <select
                  value={s.source}
                  onChange={(e) => updateSeries(idx, "source", e.target.value)}
                  className="text-xs border border-[var(--ca-border)] rounded px-1.5 py-1 bg-[var(--ca-bg)] focus:outline-none"
                >
                  {ALL_SOURCES.map(({ id }) => <option key={id} value={id}>{id}</option>)}
                </select>
                <input
                  value={s.series_id}
                  onChange={(e) => updateSeries(idx, "series_id", e.target.value)}
                  placeholder="Series ID / Ticker"
                  className="text-xs border border-[var(--ca-border)] rounded px-2 py-1 bg-[var(--ca-bg)] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-1">
                <select
                  value={s.transform ?? "none"}
                  onChange={(e) => updateSeries(idx, "transform", e.target.value)}
                  className="text-xs border border-[var(--ca-border)] rounded px-1.5 py-1 bg-[var(--ca-bg)] focus:outline-none"
                >
                  <option value="none">No transform</option>
                  <option value="pct_change">% Change</option>
                  <option value="indexed_100">Indexed 100</option>
                  <option value="yoy">YoY %</option>
                </select>
                <select
                  value={s.axis}
                  onChange={(e) => updateSeries(idx, "axis", e.target.value)}
                  className="text-xs border border-[var(--ca-border)] rounded px-1.5 py-1 bg-[var(--ca-bg)] focus:outline-none"
                >
                  <option value="left">Left axis</option>
                  <option value="right">Right axis</option>
                </select>
              </div>
            </div>
          ))}
          {spec.series.length === 0 && (
            <p className="text-xs text-[var(--ca-text-3)] text-center py-2">Click + Add to add a data series</p>
          )}
        </div>

        <button
          onClick={build}
          disabled={loading || !spec.series.some((s) => s.series_id)}
          className="w-full py-2.5 bg-[var(--ca-accent)] text-white text-sm font-semibold rounded-lg hover:opacity-90 transition disabled:opacity-40"
        >
          {loading ? "Building…" : "Build Excel Chart"}
        </button>
      </div>

      <div>
        {chartSpec ? (
          <div className="bg-white border border-[#ccc] rounded">
            <ExcelChart spec={chartSpec} height={350} />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-80 text-center text-[var(--ca-text-3)]">
            <div className="text-5xl mb-4 opacity-30">📈</div>
            <p className="text-sm">Configure your series and click Build Excel Chart</p>
            <p className="text-xs mt-1 opacity-60">Charts render in Excel color palette with Calibri font style</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// TAB 3: Logic Maps & Flows
// ═══════════════════════════════════════════════════════════════════════════════

function FlowsTab() {
  const [description, setDescription] = useState("");
  const [diagramType, setDiagramType] = useState<FlowDiagramSpec["diagram_type"]>("business_model");
  const [branding, setBranding] = useState<BrandingOptions>(DEFAULT_BRANDING);
  const [loading, setLoading] = useState(false);
  const [spec, setSpec] = useState<FlowDiagramSpec | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [docText, setDocText] = useState("");

  const handleDocUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setDocText((ev.target?.result as string).slice(0, 8000));
    reader.readAsText(file);
  };

  const generate = async () => {
    if (!description.trim()) return;
    setError("");
    setLoading(true);
    try {
      const r = await fetch("/api/graphs/flow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description, diagram_type: diagramType, branding, document_text: docText || undefined }),
      });
      const json = await r.json() as { spec?: FlowDiagramSpec; error?: string };
      if (!r.ok || json.error) throw new Error(json.error ?? "Failed");
      setSpec(json.spec ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const exportSVG = () => {
    const svgEl = document.querySelector(".flow-svg svg");
    if (!svgEl) return;
    const blob = new Blob([svgEl.outerHTML], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${spec?.title ?? "flow"}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-[320px,1fr] gap-6">
      <div className="space-y-4">
        <div className="bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4 space-y-4">
          <p className="text-xs font-semibold text-[var(--ca-text)] uppercase tracking-widest">Logic Map Generator</p>

          <div>
            <label className="text-xs text-[var(--ca-text-2)] mb-1 block">Describe what to map</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. CoreWeave's business model: NVIDIA supplies GPUs → CoreWeave builds data centers → AI labs and hyperscalers rent compute under take-or-pay contracts → CoreWeave earns spread over depreciation and financing costs"
              className="w-full text-sm border border-[var(--ca-border)] rounded-lg p-3 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/30 bg-[var(--ca-bg)]"
              rows={5}
            />
          </div>

          <div>
            <label className="text-xs text-[var(--ca-text-2)] mb-1 block">Diagram Type</label>
            <div className="grid grid-cols-2 gap-1.5">
              {FLOW_TYPES.map(({ id, label }) => (
                <button
                  key={id}
                  onClick={() => setDiagramType(id)}
                  className={[
                    "text-xs px-2.5 py-1.5 rounded-lg border font-medium transition text-left",
                    diagramType === id
                      ? "bg-[var(--ca-accent)] text-white border-[var(--ca-accent)]"
                      : "bg-transparent text-[var(--ca-text-2)] border-[var(--ca-border)] hover:border-[var(--ca-text-2)]",
                  ].join(" ")}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Document upload for context */}
          <div>
            <button
              onClick={() => fileRef.current?.click()}
              className="text-xs text-blue-600 underline"
            >
              Upload document for context (TXT)
            </button>
            <input ref={fileRef} type="file" accept=".txt,.md" onChange={handleDocUpload} className="hidden" />
            {docText && (
              <p className="text-xs text-green-600 mt-1">Document loaded ({docText.length} chars)</p>
            )}
          </div>

          {/* Branding */}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={branding.show_footer}
              onChange={(e) => setBranding((b) => ({ ...b, show_footer: e.target.checked }))}
              className="rounded"
            />
            <span className="text-xs text-[var(--ca-text-2)]">Show branding footer</span>
          </label>

          <button
            onClick={generate}
            disabled={loading || !description.trim()}
            className="w-full py-2.5 bg-[var(--ca-accent)] text-white text-sm font-semibold rounded-lg hover:opacity-90 transition disabled:opacity-40"
          >
            {loading ? "Generating…" : "Generate Diagram"}
          </button>
        </div>

        {spec && (
          <button
            onClick={exportSVG}
            className="w-full py-2 text-xs border border-[var(--ca-border)] rounded-lg text-[var(--ca-text-2)] hover:border-blue-600 hover:text-blue-700 transition"
          >
            Export SVG
          </button>
        )}
      </div>

      <div>
        {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 mb-4">{error}</div>}
        {loading && (
          <div className="flex items-center gap-3 bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-4">
            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm text-[var(--ca-text-2)]">Generating diagram…</span>
          </div>
        )}
        {spec ? (
          <div className="flow-svg bg-[var(--ca-surface)] border border-[var(--ca-border)] rounded-xl p-5">
            <FlowDiagram spec={spec} />
          </div>
        ) : !loading && (
          <div className="flex flex-col items-center justify-center h-80 text-center text-[var(--ca-text-3)]">
            <div className="text-5xl mb-4 opacity-30">🗺️</div>
            <p className="text-sm">Describe a business model, process, or structure</p>
            <p className="text-xs mt-1 opacity-60">AI generates institutional-quality flow diagrams as SVG</p>
          </div>
        )}
      </div>
    </div>
  );
}
