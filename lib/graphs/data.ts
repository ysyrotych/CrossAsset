// Deterministic data engine: fetch → resample → FX → derive → transform → stats.
// No LLM in here. Every number a chart or commentary uses originates in this file.

import { lookup } from "./catalog";
import type {
  BuiltChart, ChartConfig, CustomDataset, Fact, Freq, Point, Range, ResolvedSeries, SeriesDef, SeriesStats, Source,
} from "./types";

const DAY = 86_400_000;
const UA = { "User-Agent": "Mozilla/5.0 (CrossAsset Graph Builder)" };

// ── Cache (per warm server instance) ──────────────────────────────────────────

type Raw = { points: Point[]; currency: string | null; name?: string };
const cache = new Map<string, { at: number; p: Promise<Raw> }>();
const TTL = 30 * 60_000;

function cached(key: string, fn: () => Promise<Raw>): Promise<Raw> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = fn().catch((e) => { cache.delete(key); throw e; });
  cache.set(key, { at: Date.now(), p });
  return p;
}

// ── Dates ─────────────────────────────────────────────────────────────────────

export function rangeStart(range: Range, now = Date.now()): number {
  const years: Record<Range, number> = { "6M": 0.5, "1Y": 1, "2Y": 2, "3Y": 3, "5Y": 5, "10Y": 10, "20Y": 20, MAX: 60 };
  return now - Math.round(years[range] * 365.25) * DAY;
}
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);
export const fmtDate = (t: number) =>
  new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).replace("Sept", "Sep");

// ── Fetchers ──────────────────────────────────────────────────────────────────

async function fred(code: string, start: number): Promise<Raw> {
  return cached(`F:${code}:${iso(start)}`, async () => {
    const key = process.env.FRED_API_KEY;
    if (key) {
      const r = await fetch(
        `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(code)}&api_key=${key}&file_type=json&observation_start=${iso(start)}`,
        { cache: "no-store" },
      );
      if (r.ok) {
        const j = await r.json() as { observations?: { date: string; value: string }[] };
        const points = (j.observations ?? []).filter((o) => o.value !== ".").map((o) => ({ t: utc(o.date), v: +o.value }));
        if (points.length) return { points, currency: null };
      }
    }
    // Keyless public CSV endpoint — same data, no API key needed.
    const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(code)}&cosd=${iso(start)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`FRED ${code}: HTTP ${r.status}`);
    const lines = (await r.text()).trim().split("\n").slice(1);
    const points = lines.map((l) => l.split(",")).filter(([, v]) => v && v !== "." && !isNaN(+v)).map(([d, v]) => ({ t: utc(d), v: +v }));
    if (!points.length) throw new Error(`FRED ${code}: no observations`);
    return { points, currency: null };
  });
}

function yahooInterval(start: number): string {
  const years = (Date.now() - start) / (365.25 * DAY);
  return years <= 2.1 ? "1d" : years <= 10.5 ? "1wk" : "1mo";
}

async function yahoo(code: string, start: number): Promise<Raw> {
  const interval = yahooInterval(start);
  return cached(`Y:${code}:${iso(start)}:${interval}`, async () => {
    const p1 = Math.floor(start / 1000);
    const p2 = Math.floor(Date.now() / 1000);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code)}?period1=${p1}&period2=${p2}&interval=${interval}&events=div%2Csplit`;
    let r = await fetch(url, { headers: UA, cache: "no-store" });
    if (!r.ok) r = await fetch(url.replace("query1", "query2"), { headers: UA, cache: "no-store" });
    if (!r.ok) throw new Error(`Yahoo ${code}: HTTP ${r.status}`);
    const j = await r.json() as {
      chart: { result?: { meta: { currency?: string; longName?: string; shortName?: string; gmtoffset?: number }; timestamp?: number[];
        indicators: { quote: { close?: (number | null)[] }[]; adjclose?: { adjclose?: (number | null)[] }[] } }[]; error?: { description?: string } };
    };
    const res = j.chart.result?.[0];
    if (!res?.timestamp) throw new Error(`Yahoo ${code}: ${j.chart.error?.description ?? "no data"}`);
    const closes = res.indicators.adjclose?.[0]?.adjclose ?? res.indicators.quote[0]?.close ?? [];
    // Bars are stamped at exchange-local midnight/open; shift by the exchange offset before taking the date,
    // otherwise European weekly bars land on the previous Sunday (UTC) and misalign by a week.
    const off = res.meta.gmtoffset ?? 0;
    const byDay = new Map<number, number>();
    res.timestamp.forEach((ts, i) => {
      const v = closes[i];
      if (v != null && isFinite(v) && v > 0) byDay.set(utc(new Date((ts + off) * 1000).toISOString()), v);
    });
    const points: Point[] = [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t, v }));
    if (!points.length) throw new Error(`Yahoo ${code}: empty series`);
    return { points, currency: res.meta.currency ?? lookup(code)?.ccy ?? null, name: res.meta.longName ?? res.meta.shortName };
  });
}

async function fetchRaw(source: Source, code: string, start: number, custom?: CustomDataset[]): Promise<Raw> {
  if (source === "FRED") return fred(code, start);
  if (source === "Yahoo") return yahoo(code, start);
  const ds = custom?.find((d) => d.name === code);
  if (!ds) throw new Error(`Custom dataset "${code}" not uploaded`);
  return { points: ds.points.filter((p) => p.t >= start), currency: null };
}

// ── Live search (catalog miss) ────────────────────────────────────────────────

export interface SearchHit { source: Source; code: string; label: string; detail: string }

export async function searchSeries(q: string): Promise<SearchHit[]> {
  const out: SearchHit[] = [];
  const [y, f] = await Promise.allSettled([
    fetch(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`, { headers: UA, cache: "no-store" })
      .then((r) => r.json() as Promise<{ quotes?: { symbol: string; shortname?: string; longname?: string; quoteType?: string; exchDisp?: string }[] }>),
    process.env.FRED_API_KEY
      ? fetch(`https://api.stlouisfed.org/fred/series/search?search_text=${encodeURIComponent(q)}&api_key=${process.env.FRED_API_KEY}&file_type=json&limit=6&order_by=popularity`, { cache: "no-store" })
          .then((r) => r.json() as Promise<{ seriess?: { id: string; title: string; frequency_short: string; units_short: string }[] }>)
      : Promise.resolve({ seriess: [] }),
  ]);
  if (y.status === "fulfilled") for (const qt of y.value.quotes ?? []) {
    if (!qt.symbol || !["INDEX", "ETF", "EQUITY", "FUTURE", "CURRENCY", "CRYPTOCURRENCY", "MUTUALFUND"].includes(qt.quoteType ?? "")) continue;
    out.push({ source: "Yahoo", code: qt.symbol, label: qt.longname ?? qt.shortname ?? qt.symbol, detail: `${qt.quoteType} · ${qt.exchDisp ?? ""}` });
  }
  if (f.status === "fulfilled") for (const s of f.value.seriess ?? []) {
    out.push({ source: "FRED", code: s.id, label: s.title, detail: `FRED · ${s.frequency_short} · ${s.units_short}` });
  }
  return out;
}

// ── Resampling ────────────────────────────────────────────────────────────────

const FREQ_RANK: Record<Freq, number> = { D: 0, W: 1, M: 2, Q: 3 };

function detectFreq(points: Point[]): Freq {
  if (points.length < 3) return "M";
  const gaps = points.slice(1).map((p, i) => p.t - points[i].t).sort((a, b) => a - b);
  const med = gaps[Math.floor(gaps.length / 2)] / DAY;
  return med <= 3 ? "D" : med <= 8 ? "W" : med <= 40 ? "M" : "Q";
}

function bucket(t: number, f: Freq): number {
  if (f === "D") return t;
  const d = new Date(t);
  if (f === "W") { const dow = (d.getUTCDay() + 6) % 7; return t - dow * DAY; }
  if (f === "M") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1);
}

function resample(points: Point[], f: Freq): Point[] {
  if (f === "D") return points;
  const m = new Map<number, number>();
  for (const p of points) m.set(bucket(p.t, f), p.v); // last observation in period wins
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t, v }));
}

function rangeFreqCap(start: number): Freq {
  const years = (Date.now() - start) / (365.25 * DAY);
  return years <= 2.1 ? "D" : years <= 10.5 ? "W" : "M";
}

function valueAtOrBefore(points: Point[], t: number): number | null {
  let lo = 0, hi = points.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (points[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans >= 0 ? points[ans].v : null;
}

// ── Stats ─────────────────────────────────────────────────────────────────────

const isRate = (unit: string) => unit === "%" || unit === "bp" || unit === "0/1";
const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${x.toFixed(d)}%`;
const num = (x: number) => Math.abs(x) >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 0 }) : x.toFixed(Math.abs(x) < 10 ? 2 : 1);

function computeStats(id: string, label: string, pts: Point[], unit: string, freq: Freq): SeriesStats | null {
  if (pts.length < 2) return null;
  const first = pts[0], last = pts[pts.length - 1];
  const years = (last.t - first.t) / (365.25 * DAY);
  let hi = first, lo = first, peak = first.v, mdd = 0;
  for (const p of pts) {
    if (p.v > hi.v) hi = p; if (p.v < lo.v) lo = p;
    peak = Math.max(peak, p.v); if (peak > 0) mdd = Math.min(mdd, p.v / peak - 1);
  }
  const rate = isRate(unit);
  const rets = rate ? [] : pts.slice(1).map((p, i) => Math.log(p.v / pts[i].v)).filter(isFinite);
  const ppy = { D: 252, W: 52, M: 12, Q: 4 }[freq];
  const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1));
  return {
    id, label,
    first: first.v, firstDate: iso(first.t), last: last.v, lastDate: iso(last.t),
    change: rate ? last.v - first.v : (last.v / first.v - 1) * 100,
    cagr: !rate && years > 0.9 && first.v > 0 ? ((last.v / first.v) ** (1 / years) - 1) * 100 : null,
    vol: rets.length > 10 ? sd * Math.sqrt(ppy) * 100 : null,
    maxDrawdown: rate ? null : mdd * 100,
    high: hi.v, highDate: iso(hi.t), low: lo.v, lowDate: iso(lo.t),
  };
}

function correlation(a: Point[], b: Point[]): number | null {
  const mb = new Map(b.map((p) => [p.t, p.v]));
  const xs: number[] = [], ys: number[] = [];
  for (let i = 1; i < a.length; i++) {
    const b0 = mb.get(a[i - 1].t), b1 = mb.get(a[i].t);
    if (b0 == null || b1 == null || b0 === 0 || a[i - 1].v === 0) continue;
    xs.push(a[i].v / a[i - 1].v - 1); ys.push(b1 / b0 - 1);
  }
  if (xs.length < 12) return null;
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length, my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let sxy = 0, sxx = 0, syy = 0;
  xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// ── Build ─────────────────────────────────────────────────────────────────────

const FX_CODE = (ccy: string) => (ccy === "GBp" ? "GBPUSD=X" : `${ccy}USD=X`);

export async function buildChart(config: ChartConfig, custom?: CustomDataset[]): Promise<BuiltChart> {
  const start = config.start && isFinite(utc(config.start)) ? utc(config.start) : rangeStart(config.range);
  const warnings: string[] = [];

  // 1. Fetch every base series in parallel.
  const raws = await Promise.all(config.series.map(async (s) => {
    try { return { s, raw: await fetchRaw(s.source, s.code, start, custom) }; }
    catch (e) { return { s, raw: null, err: e instanceof Error ? e.message : String(e) }; }
  }));

  // 2. Target frequency = coarsest of the series and the range cap.
  let freq: Freq = rangeFreqCap(start);
  for (const { raw } of raws) if (raw) { const f = detectFreq(raw.points); if (FREQ_RANK[f] > FREQ_RANK[freq]) freq = f; }
  if (config.chartType === "bar" && FREQ_RANK[freq] < FREQ_RANK.M) freq = "M";

  // 3. FX conversion to USD where requested.
  const fxNeeded = new Set<string>();
  if (config.currency === "USD") for (const { s, raw } of raws) {
    if (raw?.currency && raw.currency !== "USD" && s.source === "Yahoo" && !s.code.includes("=X")) fxNeeded.add(raw.currency);
  }
  const fx = new Map<string, Point[]>();
  await Promise.all([...fxNeeded].map(async (ccy) => {
    try { fx.set(ccy, resample((await yahoo(FX_CODE(ccy), start)).points, freq)); }
    catch { warnings.push(`Could not fetch ${ccy}/USD — ${ccy} series left in local currency.`); }
  }));

  const base = new Map<string, { def: SeriesDef; pts: Point[]; unit: string; ccy: string | null; err?: string }>();
  for (const { s, raw, err } of raws) {
    const cat = lookup(s.code);
    let unit = cat?.unit ?? (s.source === "Custom" ? custom?.find((d) => d.name === s.code)?.unit ?? "value" : "value");
    if (!raw) { base.set(s.id, { def: s, pts: [], unit, ccy: null, err }); warnings.push(`${s.label}: ${err}`); continue; }
    let pts = resample(raw.points, freq);
    let ccy = raw.currency;
    if (ccy && fx.has(ccy)) {
      const fxp = fx.get(ccy)!;
      const div = ccy === "GBp" ? 100 : 1;
      pts = pts.map((p) => { const r = valueAtOrBefore(fxp, p.t); return r ? { t: p.t, v: (p.v * r) / div } : null; }).filter((p): p is Point => !!p);
      ccy = "USD";
      if (unit === "index") unit = "index (USD)";
      s.label = s.label.replace(/\s*\((EUR|GBP|GBp|JPY|CHF|HKD|CNY|INR|KRW|TWD|AUD|CAD|BRL|local( ccy| currency)?)\)/i, " (USD)");
    }
    base.set(s.id, { def: s, pts, unit, ccy });
  }

  // 4. Derived series on levels (relative performance, spreads).
  const series: ResolvedSeries[] = [];
  for (const { def, pts, unit, ccy, err } of base.values()) {
    series.push({ id: def.id, label: def.label, source: def.source, code: def.code, axis: def.axis, render: def.render ?? "line",
      unit, currency: ccy, freq, points: pts, derived: false, error: err });
  }
  for (const d of config.derived) {
    const a = base.get(d.a), b = base.get(d.b);
    if (!a?.pts.length || !b?.pts.length) { warnings.push(`${d.label}: missing input series`); continue; }
    const pts: Point[] = [];
    for (const p of a.pts) {
      const bv = valueAtOrBefore(b.pts, p.t);
      if (bv == null || p.t < b.pts[0].t) continue;
      if (d.op === "ratio" && bv !== 0) pts.push({ t: p.t, v: p.v / bv });
      if (d.op === "spread") pts.push({ t: p.t, v: p.v - bv });
    }
    series.push({ id: d.id, label: d.label, source: a.def.source, code: `${a.def.code}${d.op === "ratio" ? "/" : "−"}${b.def.code}`,
      axis: d.axis, render: "line", unit: d.op === "ratio" ? "ratio" : a.unit, currency: null, freq, points: pts, derived: true });
  }

  for (const s of series) {
    if (!s.points.length || (config.range === "MAX" && !config.start)) continue;
    const span = Date.now() - start;
    if (s.points[0].t - start > span * 0.15) warnings.push(`${s.label}: history only available from ${fmtDate(s.points[0].t)}${s.source === "FRED" && s.code.startsWith("BAML") ? " (ICE BofA data on FRED is limited to ~3 years)" : ""}.`);
  }
  const hiddenIds = new Set(config.series.filter((s) => s.hidden).map((s) => s.id));
  const visible = series.filter((s) => !hiddenIds.has(s.id) && s.points.length);

  // 5. Common start for rebased comparisons — the first date every visible series has data.
  const relative = config.transform === "rebase100" || config.transform === "pct_from_start";
  const commonStart = visible.length ? Math.max(...visible.map((s) => s.points[0].t)) : start;

  const levels = new Map(visible.map((s) => [s.id, relative ? s.points.filter((p) => p.t >= commonStart) : s.points]));
  const stats: SeriesStats[] = [];
  for (const s of visible) {
    const st = computeStats(s.id, s.label, levels.get(s.id)!, s.unit, freq);
    if (st) stats.push(st);
  }

  // 6. Transform for display.
  const preUnit = new Map(visible.map((s) => [s.id, s.unit]));
  const converted = new Set(visible.filter((s) => s.unit.includes("USD") || (config.currency === "USD" && fxNeeded.size > 0 && s.currency === "USD" && !lookup(s.code)?.ccy?.startsWith("USD"))).map((s) => s.id));
  for (const s of visible) {
    let pts = levels.get(s.id)!;
    const rate = isRate(s.unit);
    if (relative && rate) {
      warnings.push(`${s.label} is a rate, so it is shown as a level on the right axis rather than rebased.`);
      s.axis = "right";
    } else if (config.transform === "rebase100" && pts.length) {
      const b0 = pts[0].v; pts = pts.map((p) => ({ t: p.t, v: (p.v / b0) * 100 })); s.unit = "index";
    } else if (config.transform === "pct_from_start" && pts.length) {
      const b0 = pts[0].v; pts = pts.map((p) => ({ t: p.t, v: (p.v / b0 - 1) * 100 })); s.unit = "%";
    } else if (config.transform === "yoy") {
      const src = s.points;
      pts = pts.filter((p) => p.t - 365 * DAY >= src[0].t).map((p) => {
        const prev = valueAtOrBefore(src, p.t - 365 * DAY)!;
        return { t: p.t, v: rate ? p.v - prev : (p.v / prev - 1) * 100 };
      });
      s.unit = rate ? "pp" : "%";
    } else if (config.transform === "drawdown" && !rate) {
      let peak = -Infinity; pts = pts.map((p) => { peak = Math.max(peak, p.v); return { t: p.t, v: (p.v / peak - 1) * 100 }; }); s.unit = "%";
    }
    s.points = pts;
  }

  // 7. Aligned frame for the renderer (forward-fill across holidays, never before a series starts).
  const ts = [...new Set(visible.flatMap((s) => s.points.map((p) => p.t)))].sort((a, b) => a - b);
  const maps = visible.map((s) => ({ id: s.id, m: new Map(s.points.map((p) => [p.t, p.v])), first: s.points[0]?.t ?? Infinity, lastT: s.points.at(-1)?.t ?? 0 }));
  const lastSeen: Record<string, number | null> = {};
  const rows = ts.map((t) => {
    const row: Record<string, number | null> = { t };
    for (const { id, m, first, lastT } of maps) {
      const v = m.get(t);
      if (v != null) lastSeen[id] = v;
      row[id] = t < first || t > lastT ? null : v ?? lastSeen[id] ?? null;
    }
    return row;
  });

  // 8. Facts the analyst is allowed to cite.
  const facts: Fact[] = [];
  const addFact = (text: string) => facts.push({ id: `F${facts.length + 1}`, text });
  for (const st of stats) {
    const s = visible.find((v) => v.id === st.id)!;
    const unit0 = preUnit.get(s.id)!;
    const ccy = s.currency && s.currency !== "USD" ? ` (${s.currency})` : converted.has(s.id) ? " (USD terms)" : "";
    if (isRate(unit0)) {
      addFact(`${st.label}: ${num(st.first)}% on ${fmtDate(utc(st.firstDate))} → ${num(st.last)}% on ${fmtDate(utc(st.lastDate))} (${st.change >= 0 ? "+" : ""}${(st.change * 100).toFixed(0)}bp).`);
      addFact(`${st.label}: range high ${num(st.high)}% (${fmtDate(utc(st.highDate))}), low ${num(st.low)}% (${fmtDate(utc(st.lowDate))}).`);
    } else {
      addFact(`${st.label}${ccy}: ${pct(st.change)} from ${fmtDate(utc(st.firstDate))} to ${fmtDate(utc(st.lastDate))}${st.cagr != null ? `, ${pct(st.cagr)} annualised` : ""}.`);
      if (st.vol != null || st.maxDrawdown != null)
        addFact(`${st.label}${ccy}: ${st.vol != null ? `annualised volatility ${st.vol.toFixed(1)}%` : ""}${st.vol != null && st.maxDrawdown != null ? ", " : ""}${st.maxDrawdown != null ? `max drawdown ${st.maxDrawdown.toFixed(1)}%` : ""}; peak ${num(st.high)} on ${fmtDate(utc(st.highDate))}.`);
    }
  }
  const assetLike = (id: string) => { const u = preUnit.get(id)!; const v = visible.find((x) => x.id === id)!; return !isRate(u) && u !== "rate" && u !== "ratio" && !v.derived; };
  const eq = stats.filter((st) => assetLike(st.id));
  if (eq.length >= 2) {
    const [a, b] = eq;
    addFact(`${a.label} ${a.change >= b.change ? "outperformed" : "underperformed"} ${b.label} by ${Math.abs(a.change - b.change).toFixed(1)} percentage points over the window (from common start ${fmtDate(commonStart)}).`);
  }
  const corrPair = eq.length >= 2 ? eq : stats.filter((st) => !isRate(preUnit.get(st.id)!));
  if (corrPair.length >= 2) {
    const [a, b] = corrPair;
    const c = correlation(levels.get(a.id)!, levels.get(b.id)!);
    if (c != null) addFact(`Correlation of ${freq === "D" ? "daily" : freq === "W" ? "weekly" : "monthly"} returns between ${a.label} and ${b.label}: ${c.toFixed(2)}.`);
  }

  // 9. Optional views.
  let snapshot: BuiltChart["snapshot"];
  if (config.chartType === "snapshot") {
    const m = config.snapshotMetric ?? "total_return";
    snapshot = stats.map((st) => ({ id: st.id, label: st.label,
      value: m === "total_return" ? st.change : m === "cagr" ? st.cagr ?? 0 : m === "volatility" ? st.vol ?? 0 : m === "max_drawdown" ? st.maxDrawdown ?? 0 : st.last }))
      .sort((a, b) => b.value - a.value);
  }
  let scatter: BuiltChart["scatter"];
  if (config.chartType === "scatter" && visible.length >= 2) {
    const [xs, ys] = visible;
    const my = new Map(ys.points.map((p) => [p.t, p.v]));
    const pts = xs.points.map((p) => ({ x: p.v, y: my.get(p.t) ?? valueAtOrBefore(ys.points, p.t) ?? NaN, t: p.t })).filter((p) => isFinite(p.y));
    const n = pts.length, sx = pts.reduce((a, p) => a + p.x, 0), sy = pts.reduce((a, p) => a + p.y, 0);
    const sxx = pts.reduce((a, p) => a + p.x * p.x, 0), sxy = pts.reduce((a, p) => a + p.x * p.y, 0), syy = pts.reduce((a, p) => a + p.y * p.y, 0);
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), intercept = (sy - slope * sx) / (n || 1);
    const r = (n * sxy - sx * sy) / Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy) || 1);
    scatter = { points: pts, slope, intercept, r2: r * r };
    addFact(`Regression of ${ys.label} on ${xs.label}: slope ${slope.toFixed(2)}, R² ${(r * r).toFixed(2)}, n=${n}.`);
  }

  let recessions: BuiltChart["recessions"] = [];
  if (config.options.recessions && config.chartType !== "snapshot" && config.chartType !== "scatter") {
    try {
      const rec = (await fred("USREC", start)).points;
      let open: number | null = null;
      for (const p of rec) {
        if (p.v === 1 && open == null) open = p.t;
        if (p.v === 0 && open != null) { recessions.push({ start: open, end: p.t }); open = null; }
      }
      if (open != null) recessions.push({ start: open, end: Date.now() });
    } catch { recessions = []; }
  }

  // 10. Deterministic subtitle and source line.
  const freqWord = { D: "Daily", W: "Weekly", M: "Monthly", Q: "Quarterly" }[freq];
  const tWord = config.transform === "rebase100" ? `Indexed to 100 at ${fmtDate(commonStart)}`
    : config.transform === "pct_from_start" ? `% change since ${fmtDate(commonStart)}`
    : config.transform === "yoy" ? "Year-over-year change"
    : config.transform === "drawdown" ? "% below running peak"
    : [...new Set(visible.map((s) => unitWord(s.unit)))].join(" / ");
  const ccyWord = config.currency === "USD" && fxNeeded.size ? "USD terms" : "";
  const subtitle = [tWord, ccyWord, freqWord].filter(Boolean).join(" · ");
  const yUnits = config.series.filter((s) => s.source === "Yahoo").map((s) => lookup(s.code)?.unit ?? "$");
  const basis = [yUnits.includes("index") ? "index levels are price returns" : "", yUnits.includes("$") ? "ETF/stock series use dividend-adjusted closes" : ""].filter(Boolean).join("; ");
  const srcs: string[] = [...new Set(config.series.map((s) => s.source === "Yahoo" ? "Yahoo Finance" : s.source === "FRED" ? "FRED (Federal Reserve Bank of St. Louis)" : "User-provided data"))];
  if (recessions.length) srcs.push("NBER");
  const sourceLine = `Source: ${srcs.join(", ")}.${basis ? ` Note: ${basis}.` : ""} Data as of ${fmtDate(Math.max(...visible.map((s) => s.points.at(-1)?.t ?? 0), 0) || Date.now())}.`;

  return { config, series, rows, stats, facts, subtitle, sourceLine, recessions, snapshot, scatter, warnings };
}

function unitWord(u: string): string {
  if (u === "%") return "Percent";
  if (u === "index" || u === "index (USD)") return u === "index" ? "Index level" : "Index level (USD)";
  if (u.startsWith("$")) return `US dollars${u.length > 1 ? ` (${u})` : ""}`;
  return u.charAt(0).toUpperCase() + u.slice(1);
}

// Sparkline preview for proposal cards (cheap: reuses cache).
export async function previewSeries(config: ChartConfig, custom?: CustomDataset[]) {
  const built = await buildChart({ ...config, transform: config.chartType === "snapshot" ? "rebase100" : config.transform, options: { ...config.options, recessions: false } }, custom);
  const visible = built.series.filter((s) => s.points.length && !config.series.find((d) => d.id === s.id)?.hidden);
  return {
    built,
    preview: visible.map((s) => {
      const step = Math.max(1, Math.ceil(s.points.length / 60));
      return { id: s.id, label: s.label, points: s.points.filter((_, i) => i % step === 0 || i === s.points.length - 1).map((p) => [p.t, +p.v.toFixed(3)] as [number, number]) };
    }),
  };
}
