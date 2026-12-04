// Deterministic data engine: fetch → resample → FX → derive → transform → stats.
// No LLM in here. Every number a chart or commentary uses originates in this file.

import { lookup } from "./catalog";
import { fmtValue } from "./styles";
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

async function yahoo(code: string, start: number, intervalOverride?: string): Promise<Raw> {
  const interval = intervalOverride ?? yahooInterval(start);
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
    // otherwise European weekly bars land on the previous Sunday (UTC) and misalign by a week. meta.gmtoffset is
    // TODAY's offset, so in the other DST season a midnight stamp would fall an hour short into the previous day
    // (gold/futures closes were filed one day early) — a 3h margin absorbs DST without crossing into the next day.
    const off = (res.meta.gmtoffset ?? 0) + 3 * 3600;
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

export async function fetchRaw(source: Source, code: string, start: number, custom?: CustomDataset[], interval?: string): Promise<Raw> {
  if (source === "FRED") return fred(code, start);
  if (source === "Yahoo") return yahoo(code, start, interval);
  const ds = custom?.find((d) => d.name === code);
  if (!ds) throw new Error(`Custom dataset "${code}" not uploaded`);
  return { points: ds.points.filter((p) => p.t >= start), currency: null };
}

// ── Live search (catalog miss) ────────────────────────────────────────────────

export interface SearchHit { source: Source; code: string; label: string; detail: string }

type YQuote = { symbol: string; shortname?: string; longname?: string; quoteType?: string; exchDisp?: string };
const ysearch = (q: string) => fetch(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`, { headers: UA, cache: "no-store" })
  .then((r) => r.json() as Promise<{ quotes?: YQuote[] }>).then((j) => j.quotes ?? []).catch(() => [] as YQuote[]);

// Rank so the obvious instrument wins: the common stock for a company, the index for "index", never single-stock futures.
export async function searchSeries(q: string): Promise<SearchHit[]> {
  const out: SearchHit[] = [];
  const clean = q.replace(/\b(stock|stocks|share|shares|price|prices|equity|ticker|inc\.?|corp\.?|plc|ltd|the|of|chart|performance|platforms?)\b/gi, " ").replace(/\s+/g, " ").trim() || q;
  const tickers = [...new Set((q.match(/\b[A-Z]{1,5}(?:[.\-][A-Z]{1,2})?\b/g) ?? []).filter((t) => !["THE", "ETF", "USD", "INC", "AND", "VS", "S", "P"].includes(t)))];
  const wantsFuture = /future|commodit|crude|oil|gold|copper|wheat|corn/i.test(q);
  const wantsIndex = /\bindex\b|^\^/i.test(q);
  const [y, f] = await Promise.allSettled([
    Promise.all([ysearch(clean), ...tickers.slice(0, 3).map(ysearch)]).then((lists) => {
      const seen = new Set<string>(); const quotes: YQuote[] = [];
      for (const l of lists) for (const x of l) if (x.symbol && !seen.has(x.symbol)) { seen.add(x.symbol); quotes.push(x); }
      const score = (x: YQuote) => {
        const name = `${x.longname ?? ""} ${x.shortname ?? ""}`;
        let s = 0;
        if (tickers.includes(x.symbol)) s += 100;
        if (x.quoteType === "EQUITY") s += 20;
        if (x.quoteType === "INDEX") s += wantsIndex ? 40 : 12;
        if (x.quoteType === "ETF") s += 14;
        if (x.quoteType === "CURRENCY" || x.quoteType === "CRYPTOCURRENCY") s += 10;
        if (x.quoteType === "FUTURE") s += wantsFuture ? 25 : -30;
        if (/single stock futures?/i.test(name)) s -= 200;
        // A dated contract (MGC=F "Feb-2027", "NQZ26", "Dec 26") has months of history, not years — continuous =F only.
        if (x.quoteType === "FUTURE" && (/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[- ]?'?\d{2,4}\b/i.test(name) || /[FGHJKMNQUVXZ]\d{2}\b/.test(x.symbol))) s -= 60;
        if (x.quoteType === "FUTURE" && /^(M|MICRO)/i.test(x.symbol) && /micro/i.test(name)) s -= 15;
        if (/[.\-]/.test(x.symbol) && x.quoteType === "EQUITY") s -= 12;      // foreign line of a US name
        if (/nasdaq|nyse/i.test(x.exchDisp ?? "")) s += 6;
        // "Goldman Sachs" → the Group, not Goldman Sachs BDC / a trust / preferred line.
        if (/\b(BDC|trust|fund|notes?|preferred|depositary|warrants?|income|ETN|acquisition|units?)\b/i.test(name) && !/\b(BDC|trust|fund|notes?|preferred|income|ETN)\b/i.test(q)) s -= 10;
        if (/^[a-z]{2,5}$/.test(q.trim()) && x.symbol === q.trim().toUpperCase()) s += 30;   // lowercase ticker ("hyg")
        if (clean && name.toLowerCase().includes(clean.toLowerCase())) s += 8;
        return s;
      };
      return { quotes: quotes.map((x) => ({ x, s: score(x) })).filter((o) => o.s > -100).sort((a, b) => b.s - a.s).map((o) => o.x) };
    }),
    process.env.FRED_API_KEY
      ? fetch(`https://api.stlouisfed.org/fred/series/search?search_text=${encodeURIComponent(q)}&api_key=${process.env.FRED_API_KEY}&file_type=json&limit=6&order_by=popularity`, { cache: "no-store" })
          .then((r) => r.json() as Promise<{ seriess?: { id: string; title: string; frequency_short: string; units_short: string }[] }>)
      : Promise.resolve({ seriess: [] }),
  ]);
  if (y.status === "fulfilled") for (const qt of y.value.quotes.slice(0, 8)) {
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
const isLevelOnly = (unit: string) => isRate(unit) || unit === "corr" || unit === "σ" || unit === "pts";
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
  const rate = isLevelOnly(unit);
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
const PPM: Record<Freq, number> = { D: 21, W: 4.345, M: 1, Q: 1 / 3 };
const addMonths = (t: number, k: number) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, Math.min(d.getUTCDate(), 28)); };

function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length; if (n < 8) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

function rollingCorr(a: Point[], b: Point[], aRate: boolean, bRate: boolean, n: number): Point[] {
  const chg = (p0: number, p1: number, rate: boolean) => (rate ? p1 - p0 : p0 ? p1 / p0 - 1 : NaN);
  const xs: number[] = [], ys: number[] = [], ts: number[] = [];
  for (let i = 1; i < a.length; i++) {
    const b0 = valueAtOrBefore(b, a[i - 1].t), b1 = valueAtOrBefore(b, a[i].t);
    if (b0 == null || b1 == null || a[i - 1].t < b[0].t) continue;
    const x = chg(a[i - 1].v, a[i].v, aRate), y = chg(b0, b1, bRate);
    if (isFinite(x) && isFinite(y)) { xs.push(x); ys.push(y); ts.push(a[i].t); }
  }
  const out: Point[] = [];
  for (let i = n; i <= xs.length; i++) { const r = pearson(xs.slice(i - n, i), ys.slice(i - n, i)); if (r != null) out.push({ t: ts[i - 1], v: r }); }
  return out;
}

// Which series leads, and by how many months? Monthly levels for rates, YoY % for price-like series.
function bestLag(a: Point[], b: Point[], ua: string, ub: string) {
  const monthly = (p: Point[], rate: boolean) => {
    const m = resample(p, "M");
    if (rate) return m;
    return m.slice(12).map((x, i) => ({ t: x.t, v: (x.v / m[i].v - 1) * 100 }));
  };
  const A = monthly(a, isRate(ua)), B = monthly(b, isRate(ub));
  const mb = new Map(B.map((p) => [p.t, p.v]));
  const corrAt = (k: number) => { // k>0: B leads A by k months
    const xs: number[] = [], ys: number[] = [];
    for (const p of A) { const v = mb.get(addMonths(p.t, -k)); if (v != null) { xs.push(p.v); ys.push(v); } }
    return xs.length >= 36 ? pearson(xs, ys) : null;
  };
  const r0 = corrAt(0); if (r0 == null) return null;
  let best = { k: 0, r: r0 };
  for (let k = -24; k <= 24; k++) { const r = corrAt(k); if (r != null && Math.abs(r) > Math.abs(best.r)) best = { k, r }; }
  return { ...best, r0, basis: `${isRate(ua) ? "levels" : "YoY %"} vs ${isRate(ub) ? "levels" : "YoY %"}, monthly` };
}

function sourceLineFor(config: ChartConfig, lastT: number, withNber: boolean) {
  const srcs: string[] = [...new Set(config.series.map((s) => s.source === "Yahoo" ? "Yahoo Finance" : s.source === "FRED" ? "FRED (Federal Reserve Bank of St. Louis)" : "User-provided data"))];
  if (withNber) srcs.push("NBER");
  return `Source: ${srcs.join(", ")}. Data as of ${fmtDate(lastT || Date.now())}.`;
}

// ── Event study (analog paths aligned on event day) ─────────────────────────

const MONTH_D = 30.44;

async function buildAnalog(config: ChartConfig, custom?: CustomDataset[]): Promise<BuiltChart> {
  const warnings: string[] = [];
  const s0 = config.series.find((s) => !s.hidden) ?? config.series[0];
  const events = (config.events ?? []).filter((e) => isFinite(utc(e.date))).sort((a, b) => utc(a.date) - utc(b.date)).slice(0, 10);
  const empty = (msg: string): BuiltChart => ({ config, series: [], rows: [], stats: [], facts: [], subtitle: "", sourceLine: "", recessions: [], warnings: [msg], xKind: "offset", refLines: [] });
  if (!s0) return empty("Event study needs one series.");
  if (!events.length) return empty("Event study needs at least one event date.");
  const win = Math.min(60, Math.max(1, config.eventWindow ?? 12));
  const before = Math.max(1, Math.round(win / 4));
  const interval = win <= 12 ? "1d" : win <= 36 ? "1wk" : "1mo";
  const stepDays = interval === "1d" ? 1 : interval === "1wk" ? 7 : 30;
  const earliest = addMonths(utc(events[0].date), -before - 1);
  let raw: Raw;
  try { raw = await fetchRaw(s0.source, s0.code, earliest, custom, interval); } catch (e) { return empty(`${s0.label}: ${e instanceof Error ? e.message : e}`); }
  const pts = raw.points;
  const unit = lookup(s0.code)?.unit ?? "value";
  const rate = isRate(unit);
  const lastT = pts.at(-1)!.t;
  const bDays = Math.round(before * MONTH_D), aDays = Math.round(win * MONTH_D);
  const offs: number[] = []; for (let o = -bDays; o <= aDays; o += stepDays) offs.push(o);

  const paths: { id: string; label: string; t0: number; complete: boolean; vals: (number | null)[] }[] = [];
  events.forEach((e, i) => {
    const t0 = utc(e.date);
    if (pts[0].t > t0 - 3 * DAY) { warnings.push(`${e.label}: no ${s0.label} data before ${fmtDate(t0)}.`); return; }
    if (t0 > lastT) { warnings.push(`${e.label}: event is after the latest data.`); return; }
    const base = valueAtOrBefore(pts, t0)!;
    const vals = offs.map((o) => {
      const t = t0 + o * DAY; if (t > lastT) return null;
      const v = valueAtOrBefore(pts, t); if (v == null) return null;
      return rate ? (v - base) * 100 : (v / base) * 100;
    });
    paths.push({ id: `e${i + 1}`, label: e.label, t0, complete: t0 + aDays * DAY <= lastT, vals });
  });
  if (!paths.length) return empty(warnings.join(" ") || "No usable events.");
  const done = paths.filter((p) => p.complete);
  const avg = offs.map((_, j) => { const v = done.map((p) => p.vals[j]).filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; });
  const rows = offs.map((o, j) => {
    const r: Record<string, number | null> = { t: o };
    for (const p of paths) r[p.id] = p.vals[j];
    if (done.length >= 2) r.avg = avg[j];
    return r;
  });
  const u = rate ? "bp" : "index";
  const mk = (id: string, label: string, emphasis: ResolvedSeries["emphasis"]): ResolvedSeries => ({
    id, label, source: s0.source, code: s0.code, axis: "left", render: "line", unit: u, currency: null, freq: interval === "1d" ? "D" : interval === "1wk" ? "W" : "M",
    points: rows.filter((r) => r[id] != null).map((r) => ({ t: r.t as number, v: r[id] as number })), derived: id === "avg", emphasis,
  });
  const series = paths.map((p) => mk(p.id, p.label, p.complete ? "muted" : "primary"));
  if (done.length >= 2) series.push(mk("avg", `Average (${done.length} events)`, "average"));

  // Facts: forward outcomes at standard horizons + where the live cycle sits vs history.
  const facts: Fact[] = [];
  const add = (text: string) => facts.push({ id: `F${facts.length + 1}`, text });
  const chg = (v: number) => (rate ? `${v >= 0 ? "+" : ""}${v.toFixed(0)}bp` : `${v - 100 >= 0 ? "+" : ""}${(v - 100).toFixed(1)}%`);
  const idxAt = (days: number) => offs.findIndex((o) => o >= days);
  for (const h of [1, 3, 6, 12, 24].filter((h) => h <= win)) {
    const j = idxAt(Math.round(h * MONTH_D)); if (j < 0) continue;
    const outs = paths.map((p) => ({ p, v: p.vals[j] })).filter((x): x is { p: typeof paths[number]; v: number } => x.v != null && x.p.complete);
    if (outs.length < 2) continue;
    const vs = outs.map((x) => x.v).sort((a, b) => a - b);
    const med = vs.length % 2 ? vs[(vs.length - 1) / 2] : (vs[vs.length / 2 - 1] + vs[vs.length / 2]) / 2, mean = vs.reduce((a, b) => a + b, 0) / vs.length;
    const up = outs.filter((x) => (rate ? x.v > 0 : x.v > 100)).length;
    const best = outs.reduce((a, b) => (b.v > a.v ? b : a)), worst = outs.reduce((a, b) => (b.v < a.v ? b : a));
    add(`${h} month${h > 1 ? "s" : ""} after the event, ${s0.label} was ${rate ? "higher" : "up"} in ${up} of ${outs.length} cases; average ${chg(mean)}, median ${chg(med)}; best ${chg(best.v)} (${best.p.label}), worst ${chg(worst.v)} (${worst.p.label}).`);
  }
  for (const p of paths.filter((x) => !x.complete)) {
    let j = -1; for (let k = p.vals.length - 1; k >= 0; k--) if (p.vals[k] != null) { j = k; break; }
    if (j < 0 || offs[j] < 5) continue;
    const a = avg[j];
    add(`Current cycle (${p.label}): ${chg(p.vals[j]!)} after ${offs[j]} days${a != null ? `, versus the historical average of ${chg(a)} at the same point` : ""}.`);
  }
  const freqWord = interval === "1d" ? "Daily" : interval === "1wk" ? "Weekly" : "Monthly";
  return {
    config, series, rows, stats: [], facts,
    subtitle: `${rate ? `Change in ${s0.label} from event day, bp` : `${s0.label}, indexed to 100 on event day`} · x-axis: days from event · ${freqWord}`,
    sourceLine: sourceLineFor(config, lastT, false), recessions: [], warnings, xKind: "offset",
    refLines: [{ y: rate ? 0 : 100, label: "", axis: "left", strong: true }],
  };
}

// ── Seasonality (this year vs history, by day of year) ──────────────────────

async function buildSeasonal(config: ChartConfig, custom?: CustomDataset[]): Promise<BuiltChart> {
  const s0 = config.series.find((s) => !s.hidden) ?? config.series[0];
  const yearsBack = ({ "6M": 5, "1Y": 5, "2Y": 5, "3Y": 5, "5Y": 5, "10Y": 10, "20Y": 20, MAX: 30 } as Record<Range, number>)[config.range] ?? 10;
  const thisYear = new Date().getUTCFullYear();
  const start = Date.UTC(thisYear - yearsBack - 1, 11, 1);
  const empty = (msg: string): BuiltChart => ({ config, series: [], rows: [], stats: [], facts: [], subtitle: "", sourceLine: "", recessions: [], warnings: [msg], xKind: "season", refLines: [] });
  if (!s0) return empty("Seasonality needs one series.");
  let raw: Raw;
  try { raw = await fetchRaw(s0.source, s0.code, start, custom, "1d"); } catch (e) { return empty(`${s0.label}: ${e instanceof Error ? e.message : e}`); }
  const pts = raw.points, lastT = pts.at(-1)!.t;
  const unit = lookup(s0.code)?.unit ?? "value", rate = isRate(unit);
  const days: number[] = []; for (let d = 0; d <= 364; d += 3) days.push(d);
  const pathFor = (y: number) => {
    const jan1 = Date.UTC(y, 0, 1);
    const base = valueAtOrBefore(pts, jan1 - DAY);
    if (base == null || pts[0].t > jan1 - 5 * DAY) return null;
    return days.map((d) => { const t = jan1 + d * DAY; if (t > lastT) return null; const v = valueAtOrBefore(pts, t); return v == null ? null : rate ? (v - base) * 100 : (v / base - 1) * 100; });
  };
  const years: { y: number; vals: (number | null)[] }[] = [];
  for (let y = thisYear - yearsBack; y <= thisYear; y++) { const v = pathFor(y); if (v) years.push({ y, vals: v }); }
  const cur = years.find((x) => x.y === thisYear);
  const hist = years.filter((x) => x.y < thisYear);
  if (hist.length < 3) return empty(`Not enough history for ${s0.label} seasonality.`);
  const stat = (j: number) => { const v = hist.map((h) => h.vals[j]).filter((x): x is number => x != null); return { mean: v.reduce((a, b) => a + b, 0) / v.length, lo: Math.min(...v), hi: Math.max(...v) }; };
  const rows = days.map((d, j) => { const st = stat(j); return { t: d + 1, cur: cur?.vals[j] ?? null, prev: hist.at(-1)!.vals[j], avg: st.mean, lo: st.lo, hi: st.hi } as Record<string, number | null>; });
  const u = rate ? "bp" : "%";
  const mk = (id: string, label: string, emphasis: ResolvedSeries["emphasis"]): ResolvedSeries => ({
    id, label, source: s0.source, code: s0.code, axis: "left", render: "line", unit: u, currency: null, freq: "D",
    points: rows.filter((r) => r[id] != null).map((r) => ({ t: r.t as number, v: r[id] as number })), derived: id !== "cur", emphasis,
  });
  const series = [mk("cur", `${thisYear} YTD`, "primary"), mk("avg", `${hist[0].y}–${hist.at(-1)!.y} average`, "average"), mk("prev", String(hist.at(-1)!.y), "muted")];
  const facts: Fact[] = [];
  const add = (text: string) => facts.push({ id: `F${facts.length + 1}`, text });
  const fmt = (v: number) => (rate ? `${v >= 0 ? "+" : ""}${v.toFixed(0)}bp` : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`);
  let j = -1; if (cur) for (let k = cur.vals.length - 1; k >= 0; k--) if (cur.vals[k] != null) { j = k; break; }
  if (cur && j >= 0) {
    const st = stat(j);
    const rank = hist.filter((h) => (h.vals[j] ?? -Infinity) < cur.vals[j]!).length;
    add(`${s0.label} ${thisYear} YTD: ${fmt(cur.vals[j]!)} as of ${fmtDate(lastT)}, versus a ${hist.length}-year average of ${fmt(st.mean)} at the same point (range ${fmt(st.lo)} to ${fmt(st.hi)}); better than ${rank} of ${hist.length} prior years.`);
    const rest = hist.map((h) => { const a = h.vals[j], z = h.vals.at(-1); return a != null && z != null ? (rate ? z - a : ((1 + z / 100) / (1 + a / 100) - 1) * 100) : null; }).filter((x): x is number => x != null);
    if (rest.length) add(`From this point to year-end, ${s0.label} historically averaged ${fmt(rest.reduce((a, b) => a + b, 0) / rest.length)} and rose in ${rest.filter((x) => x > 0).length} of ${rest.length} years.`);
  }
  const full = hist.map((h) => ({ y: h.y, v: h.vals.at(-1) })).filter((x): x is { y: number; v: number } => x.v != null);
  if (full.length) {
    const b = full.reduce((a, c) => (c.v > a.v ? c : a)), w = full.reduce((a, c) => (c.v < a.v ? c : a));
    add(`Full-year ${s0.label} over ${full.length} years: average ${fmt(full.reduce((a, c) => a + c.v, 0) / full.length)}, positive in ${full.filter((x) => x.v > 0).length}; best ${b.y} (${fmt(b.v)}), worst ${w.y} (${fmt(w.v)}).`);
  }
  return {
    config, series, rows, stats: [], facts,
    subtitle: `${s0.label}, ${rate ? "change since Dec 31, bp" : "% change since Dec 31"} · ${thisYear} vs ${hist.length}-year history`,
    sourceLine: sourceLineFor(config, lastT, false), recessions: [], warnings: [], xKind: "season",
    refLines: [{ y: 0, label: "", axis: "left", strong: true }], band: { label: `${hist.length}-yr range` },
  };
}

export async function buildChart(config: ChartConfig, custom?: CustomDataset[]): Promise<BuiltChart> {
  if (config.chartType === "analog") return buildAnalog(config, custom);
  if (config.chartType === "seasonal") return buildSeasonal(config, custom);
  const start = config.start && isFinite(utc(config.start)) ? utc(config.start) : rangeStart(config.range);
  const warnings: string[] = [];

  // 1. Fetch every base series in parallel.
  const raws = await Promise.all(config.series.map(async (s) => {
    try { return { s, raw: await fetchRaw(s.source, s.code, s.shift ? addMonths(start, -Math.abs(s.shift)) : start, custom) }; }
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
  const unshifted = new Map<string, Point[]>();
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
    if (s.shift) {
      unshifted.set(s.id, pts);
      pts = pts.map((p) => ({ t: addMonths(p.t, s.shift!), v: p.v })).filter((p) => p.t >= start);
      if (!/advanced|lagged/i.test(s.label)) s.label = `${s.label} (${s.shift > 0 ? "advanced" : "lagged"} ${Math.abs(s.shift)}m)`;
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
    const pts: Point[] = d.op === "corr" ? rollingCorr(a.pts, b.pts, isRate(a.unit), isRate(b.unit), Math.max(6, Math.round((d.window ?? 12) * PPM[freq]))) : [];
    if (d.op !== "corr") for (const p of a.pts) {
      const bv = valueAtOrBefore(b.pts, p.t);
      if (bv == null || p.t < b.pts[0].t) continue;
      if (d.op === "ratio" && bv !== 0) pts.push({ t: p.t, v: p.v / bv });
      if (d.op === "spread") pts.push({ t: p.t, v: p.v - bv });
    }
    series.push({ id: d.id, label: d.label, source: a.def.source, code: `${a.def.code}${d.op === "ratio" ? "/" : d.op === "corr" ? "~" : "−"}${b.def.code}`,
      axis: d.axis, render: "line", unit: d.op === "ratio" ? "ratio" : d.op === "corr" ? "corr" : a.unit, currency: null, freq, points: pts, derived: true });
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
    } else if (config.transform === "zscore" && pts.length > 2) {
      const m = pts.reduce((x, p) => x + p.v, 0) / pts.length;
      const sd = Math.sqrt(pts.reduce((x, p) => x + (p.v - m) ** 2, 0) / (pts.length - 1)) || 1;
      pts = pts.map((p) => ({ t: p.t, v: (p.v - m) / sd })); s.unit = "σ";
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
    if (isLevelOnly(unit0) && !isRate(unit0)) {
      addFact(`${st.label}: ${fmtValue(st.first, unit0)} on ${fmtDate(utc(st.firstDate))} → ${fmtValue(st.last, unit0)} on ${fmtDate(utc(st.lastDate))}; range high ${fmtValue(st.high, unit0)} (${fmtDate(utc(st.highDate))}), low ${fmtValue(st.low, unit0)} (${fmtDate(utc(st.lowDate))}).`);
    } else if (isRate(unit0)) {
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

  // 8b. Context facts: where the latest value sits in its history, and lead/lag fit.
  const refLines: BuiltChart["refLines"] = [];
  if (visible.length <= 3 && config.chartType !== "snapshot") for (const s of visible) {
    const lv = levels.get(s.id)!, u0 = preUnit.get(s.id)!;
    const vals = lv.map((p) => p.v);
    if (vals.length < 20) continue;
    const last = vals.at(-1)!, mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1));
    const pctile = (vals.filter((v) => v <= last).length / vals.length) * 100;
    const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
    addFact(`${s.label}: latest ${fmtValue(last, u0)} sits at the ${ord(Math.round(pctile))} percentile of its history since ${fmtDate(lv[0].t)}; average ${fmtValue(mean, u0)}, latest is ${sd ? ((last - mean) / sd).toFixed(1) : "0"}σ from the mean.`);
  }
  if (config.transform === "zscore") {
    refLines.push({ y: 0, label: "Mean", axis: "left", strong: true }, { y: 1, label: "+1σ", axis: "left" }, { y: -1, label: "−1σ", axis: "left" }, { y: 2, label: "+2σ", axis: "left" }, { y: -2, label: "−2σ", axis: "left" });
  } else if (config.options.bands && visible.length) {
    const s = visible.find((v) => v.axis === "left") ?? visible[0];
    const vals = s.points.map((p) => p.v);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length - 1));
    refLines.push({ y: mean, label: `Avg ${fmtValue(mean, s.unit)}`, axis: s.axis, strong: true },
      { y: mean + sd, label: "+1σ", axis: s.axis }, { y: mean - sd, label: "−1σ", axis: s.axis });
    if (vals.some((v) => Math.abs(v - mean) > 1.8 * sd)) refLines.push({ y: mean + 2 * sd, label: "+2σ", axis: s.axis }, { y: mean - 2 * sd, label: "−2σ", axis: s.axis });
  }
  const pair = visible.filter((s) => !s.derived);
  if (pair.length === 2 && (Date.now() - start) / (365.25 * DAY) >= 4 && config.chartType !== "scatter") {
    const A = base.get(pair[0].id)!, B = base.get(pair[1].id)!;
    const lag = bestLag(unshifted.get(pair[0].id) ?? A.pts, unshifted.get(pair[1].id) ?? B.pts, A.unit, B.unit);
    const name = (s: ResolvedSeries) => s.label.replace(/\s*\((advanced|lagged)[^)]*\)/i, "");
    if (lag && lag.k !== 0 && Math.abs(lag.r) > Math.abs(lag.r0) + 0.05) {
      const [lead, follow] = lag.k > 0 ? [pair[1], pair[0]] : [pair[0], pair[1]];
      addFact(`Lead/lag (raw data, before any shift on the chart): ${name(lead)} leads ${name(follow)} by about ${Math.abs(lag.k)} months — correlation ${lag.r.toFixed(2)} at that lag vs ${lag.r0.toFixed(2)} with no lag (${lag.basis}${lag.r < 0 ? "; inverse relationship" : ""}).`);
    }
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
    : config.transform === "zscore" ? "Standard deviations from the period average (z-score)"
    : [...new Set(visible.map((s) => unitWord(s.unit)))].join(" / ");
  const ccyWord = config.currency === "USD" && fxNeeded.size ? "USD terms" : "";
  const subtitle = [tWord, ccyWord, freqWord].filter(Boolean).join(" · ");
  const yUnits = config.series.filter((s) => s.source === "Yahoo").map((s) => lookup(s.code)?.unit ?? "$");
  const basis = [yUnits.includes("index") ? "index levels are price returns" : "", yUnits.includes("$") ? "ETF/stock series use dividend-adjusted closes" : ""].filter(Boolean).join("; ");
  const srcs: string[] = [...new Set(config.series.map((s) => s.source === "Yahoo" ? "Yahoo Finance" : s.source === "FRED" ? "FRED (Federal Reserve Bank of St. Louis)" : "User-provided data"))];
  if (recessions.length) srcs.push("NBER");
  const sourceLine = `Source: ${srcs.join(", ")}.${basis ? ` Note: ${basis}.` : ""} Data as of ${fmtDate(Math.max(...visible.map((s) => s.points.at(-1)?.t ?? 0), 0) || Date.now())}.`;

  return { config, series, rows, stats, facts, subtitle, sourceLine, recessions, snapshot, scatter, warnings, xKind: "time", refLines };
}

function unitWord(u: string): string {
  if (u === "%") return "Percent";
  if (u === "corr") return "Rolling correlation of returns";
  if (u === "σ") return "Z-score";
  if (u === "pts") return "Index points";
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
