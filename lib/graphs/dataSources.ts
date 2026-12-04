// ── Graph Builder — Data Source Fetching ─────────────────────────────────────
// One source per series. Deterministic math only — no AI here.

import type { DataSeriesRequest, ResolvedSeries, DataPoint } from "./types";

const FRED_BASE = "https://api.stlouisfed.org/fred";
const UA = "CrossAsset-GraphBuilder/1.0 (contact@crossasset.com)";

// ── Helpers ───────────────────────────────────────────────────────────────────

function inferUnit(seriesId: string, metric?: string): string {
  const id = seriesId.toUpperCase();
  if (metric === "pe" || metric === "forward_pe") return "x";
  if (id.includes("RATE") || id.includes("UNRATE") || id.includes("FEDFUNDS") || id.endsWith("PCE")) return "%";
  if (id.includes("VIXCLS") || id.includes("VIX")) return "pts";
  if (id.includes("GDPC") || id.includes("GDP")) return "$bn";
  if (id.includes("CPI") || id.includes("CPIAUCSL")) return "index";
  if (metric === "close") return "$";
  return "value";
}

function applyTransform(data: DataPoint[], transform: DataSeriesRequest["transform"]): DataPoint[] {
  if (!transform || transform === "none") return data;
  if (transform === "indexed_100" && data.length > 0) {
    const base = data[0].value;
    if (base === 0) return data;
    return data.map((d) => ({ ...d, value: (d.value / base) * 100 }));
  }
  if (transform === "pct_change" && data.length > 1) {
    return data.slice(1).map((d, i) => ({
      date: d.date,
      value: data[i].value !== 0 ? ((d.value - data[i].value) / Math.abs(data[i].value)) * 100 : 0,
    }));
  }
  if (transform === "yoy" && data.length > 12) {
    return data.slice(12).map((d, i) => ({
      date: d.date,
      value: data[i].value !== 0 ? ((d.value - data[i].value) / Math.abs(data[i].value)) * 100 : 0,
    }));
  }
  return data;
}

function clamp252(data: DataPoint[], years: number): DataPoint[] {
  const pts = Math.round(years * 252);
  return data.slice(-pts);
}

// ── FRED ──────────────────────────────────────────────────────────────────────

async function fetchFRED(seriesId: string, years: number): Promise<DataPoint[]> {
  const key = process.env.FRED_API_KEY;
  if (!key) return [];
  const limit = Math.min(Math.ceil(years * 365), 2000);
  try {
    const r = await fetch(
      `${FRED_BASE}/series/observations?series_id=${seriesId}&api_key=${key}&file_type=json&sort_order=asc&limit=${limit}`,
      { cache: "no-store" }
    );
    if (!r.ok) return [];
    const json = await r.json() as { observations: { date: string; value: string }[] };
    return (json.observations ?? [])
      .filter((o) => o.value !== "." && o.value !== "")
      .map((o) => ({ date: o.date, value: parseFloat(o.value) }));
  } catch {
    return [];
  }
}

// ── Yahoo Finance ─────────────────────────────────────────────────────────────

async function fetchYahoo(ticker: string, metric: string, years: number): Promise<DataPoint[]> {
  try {
    const end = Math.floor(Date.now() / 1000);
    const start = end - Math.ceil(years * 365) * 86400;
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&period1=${start}&period2=${end}`;
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, cache: "no-store" });
    if (!r.ok) return [];
    const json = await r.json() as {
      chart: { result: { timestamp: number[]; indicators: { quote: { close?: number[]; volume?: number[] }[] } }[] }
    };
    const result = json.chart?.result?.[0];
    if (!result) return [];
    const ts = result.timestamp ?? [];
    const quote = result.indicators.quote?.[0] ?? {};
    const vals: number[] = metric === "volume" ? (quote.volume ?? []) : (quote.close ?? []);
    return ts.map((t, i) => ({
      date: new Date(t * 1000).toISOString().split("T")[0],
      value: parseFloat((vals[i] ?? 0).toFixed(4)),
    })).filter((p) => p.value > 0);
  } catch {
    return [];
  }
}

// ── BLS ───────────────────────────────────────────────────────────────────────

async function fetchBLS(seriesId: string, years: number): Promise<DataPoint[]> {
  const key = process.env.BLS_API_KEY;
  const startYear = new Date().getFullYear() - Math.min(Math.ceil(years), 20);
  const endYear = new Date().getFullYear();
  try {
    const body = { seriesid: [seriesId], startyear: String(startYear), endyear: String(endYear), ...(key ? { registrationkey: key } : {}) };
    const r = await fetch("https://api.bls.gov/publicAPI/v2/timeseries/data/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!r.ok) return [];
    const json = await r.json() as { Results?: { series?: { data?: { year: string; period: string; value: string }[] }[] } };
    const data = json.Results?.series?.[0]?.data ?? [];
    return data
      .filter((d) => d.period.startsWith("M") && d.value !== "-")
      .map((d) => ({
        date: `${d.year}-${d.period.replace("M", "").padStart(2, "0")}-01`,
        value: parseFloat(d.value),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

// ── BEA ───────────────────────────────────────────────────────────────────────

async function fetchBEA(seriesId: string): Promise<DataPoint[]> {
  const key = process.env.BEA_API_KEY;
  if (!key) return [];
  try {
    const url = `https://apps.bea.gov/api/data?UserID=${key}&method=GetData&DataSetName=NIPA&TableName=T10101&Frequency=Q&Year=ALL&ResultFormat=JSON`;
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return [];
    const json = await r.json() as { BEAAPI: { Results: { Data: { TimePeriod: string; DataValue: string; LineDescription: string }[] } } };
    const rows = json.BEAAPI?.Results?.Data ?? [];
    return rows
      .filter((d) => d.LineDescription.toLowerCase().includes(seriesId.toLowerCase()))
      .map((d) => ({
        date: d.TimePeriod.replace(/Q(\d)/, (_, q) => `-${String(parseInt(q) * 3).padStart(2, "0")}-01`),
        value: parseFloat(d.DataValue.replace(/,/g, "")),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

// ── Finnhub (spot price / index) ──────────────────────────────────────────────

async function fetchFinnhub(ticker: string, years: number): Promise<DataPoint[]> {
  const key = process.env.FINNHUB_API_KEY;
  if (!key) return [];
  const to = Math.floor(Date.now() / 1000);
  const from = to - Math.ceil(years * 365) * 86400;
  try {
    const url = `https://finnhub.io/api/v1/stock/candle?symbol=${encodeURIComponent(ticker)}&resolution=W&from=${from}&to=${to}&token=${key}`;
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return [];
    const json = await r.json() as { t?: number[]; c?: number[]; s?: string };
    if (json.s !== "ok") return [];
    return (json.t ?? []).map((t, i) => ({
      date: new Date(t * 1000).toISOString().split("T")[0],
      value: parseFloat((json.c?.[i] ?? 0).toFixed(2)),
    })).filter((p) => p.value > 0);
  } catch {
    return [];
  }
}

// ── Main resolver ─────────────────────────────────────────────────────────────

export async function resolveSeries(
  req: DataSeriesRequest,
  timeframeYears: number,
  customData?: { name: string; rows: DataPoint[] }[]
): Promise<ResolvedSeries> {
  let raw: DataPoint[] = [];

  try {
    switch (req.source) {
      case "FRED":
        raw = await fetchFRED(req.series_id, timeframeYears + 1);
        break;
      case "YahooFinance":
        raw = await fetchYahoo(req.series_id, req.metric ?? "close", timeframeYears + 1);
        break;
      case "BLS":
        raw = await fetchBLS(req.series_id, timeframeYears);
        break;
      case "BEA":
        raw = await fetchBEA(req.series_id);
        break;
      case "Finnhub":
        raw = await fetchFinnhub(req.series_id, timeframeYears + 1);
        break;
      case "Custom": {
        const match = customData?.find((d) => d.name === req.series_id);
        raw = match?.rows ?? [];
        break;
      }
    }
  } catch {
    raw = [];
  }

  // Clamp to timeframe then apply transform
  const clamped = clamp252(raw, timeframeYears);
  const transformed = applyTransform(clamped, req.transform);
  const unit = req.transform === "pct_change" || req.transform === "yoy" ? "%" : inferUnit(req.series_id, req.metric);
  const latest = transformed[transformed.length - 1];

  return {
    ...req,
    data: transformed,
    unit,
    latest_value: latest?.value ?? 0,
    latest_date: latest?.date ?? "",
    error: transformed.length === 0 ? "No data returned" : undefined,
  };
}

// ── Resolve all series in parallel ───────────────────────────────────────────

export async function resolveAllSeries(
  series: DataSeriesRequest[],
  timeframeYears: number,
  customData?: { name: string; rows: DataPoint[] }[]
): Promise<ResolvedSeries[]> {
  return Promise.all(series.map((s) => resolveSeries(s, timeframeYears, customData)));
}

// ── FRED search (for UI autocomplete) ────────────────────────────────────────

export interface FREDSearchResult {
  id: string;
  title: string;
  frequency: string;
  units: string;
  observation_start: string;
  observation_end: string;
}

export async function searchFRED(query: string, limit = 10): Promise<FREDSearchResult[]> {
  const key = process.env.FRED_API_KEY;
  if (!key) return [];
  try {
    const r = await fetch(
      `${FRED_BASE}/series/search?search_text=${encodeURIComponent(query)}&api_key=${key}&file_type=json&limit=${limit}`,
      { cache: "no-store" }
    );
    if (!r.ok) return [];
    const json = await r.json() as { seriess: FREDSearchResult[] };
    return json.seriess ?? [];
  } catch {
    return [];
  }
}

// ── Source display label ──────────────────────────────────────────────────────

export const SOURCE_LABELS: Record<string, string> = {
  FRED: "FRED",
  YahooFinance: "Yahoo Finance",
  Finnhub: "Finnhub",
  BLS: "BLS",
  BEA: "BEA",
  Custom: "Custom Data",
};
