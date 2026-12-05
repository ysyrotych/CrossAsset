// Topic sources for the Notes planner, so daily notes stop circling the same five tickers.
// 1) Unusual movers across a ~90-instrument cross-asset universe (moves scored against each one's own volatility)
// 2) Real headlines (Yahoo Finance news search across market themes)
// 3) Mystery-stock dossiers computed from full price history (for the Guess the Stock series)
// 4) An evergreen concept bank (explainers) and anniversaries of market events
// Everything numeric is computed here, so the writer never needs to recall a figure.

import { fetchRaw } from "@/lib/graphs/data";

const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36" };

export const UNIVERSE: [string, string, string][] = [
  // [ticker, name, group]
  ["^GSPC", "S&P 500", "US equity"], ["^NDX", "Nasdaq 100", "US equity"], ["^RUT", "Russell 2000", "US equity"], ["RSP", "S&P 500 equal weight", "US equity"], ["^DJI", "Dow Jones", "US equity"],
  ["^STOXX", "STOXX Europe 600", "Intl equity"], ["^GDAXI", "DAX", "Intl equity"], ["^FTSE", "FTSE 100", "Intl equity"], ["^N225", "Nikkei 225", "Intl equity"], ["^HSI", "Hang Seng", "Intl equity"],
  ["000300.SS", "CSI 300", "Intl equity"], ["^BSESN", "Sensex", "Intl equity"], ["^KS11", "KOSPI", "Intl equity"], ["EWZ", "Brazil (EWZ)", "Intl equity"], ["EEM", "Emerging markets", "Intl equity"], ["^TWII", "Taiwan", "Intl equity"],
  ["XLK", "Tech sector", "Sector"], ["XLF", "Financials", "Sector"], ["XLE", "Energy", "Sector"], ["XLV", "Health care", "Sector"], ["XLI", "Industrials", "Sector"], ["XLU", "Utilities", "Sector"],
  ["XLP", "Staples", "Sector"], ["XLY", "Discretionary", "Sector"], ["XLB", "Materials", "Sector"], ["XLRE", "Real estate", "Sector"], ["XLC", "Communication", "Sector"],
  ["SMH", "Semiconductors", "Theme"], ["IGV", "Software", "Theme"], ["KRE", "Regional banks", "Theme"], ["XBI", "Biotech", "Theme"], ["ITA", "Defense", "Theme"], ["URA", "Uranium", "Theme"], ["TAN", "Solar", "Theme"], ["ARKK", "ARK Innovation", "Theme"], ["IPO", "Recent IPOs", "Theme"],
  ["AAPL", "Apple", "Mega cap"], ["MSFT", "Microsoft", "Mega cap"], ["NVDA", "Nvidia", "Mega cap"], ["AMZN", "Amazon", "Mega cap"], ["GOOGL", "Alphabet", "Mega cap"], ["META", "Meta", "Mega cap"], ["TSLA", "Tesla", "Mega cap"], ["AVGO", "Broadcom", "Mega cap"],
  ["BRK-B", "Berkshire Hathaway", "Mega cap"], ["JPM", "JPMorgan", "Mega cap"], ["LLY", "Eli Lilly", "Mega cap"], ["NVO", "Novo Nordisk", "Mega cap"], ["ASML", "ASML", "Mega cap"], ["TSM", "TSMC", "Mega cap"], ["WMT", "Walmart", "Mega cap"], ["COST", "Costco", "Mega cap"],
  ["PLTR", "Palantir", "Large cap"], ["AMD", "AMD", "Large cap"], ["NFLX", "Netflix", "Large cap"], ["ORCL", "Oracle", "Large cap"], ["CRWV", "CoreWeave", "Large cap"], ["MSTR", "Strategy (MSTR)", "Large cap"], ["COIN", "Coinbase", "Large cap"], ["UNH", "UnitedHealth", "Large cap"], ["BA", "Boeing", "Large cap"], ["SAP", "SAP", "Large cap"],
  ["^TNX", "US 10Y yield", "Rates"], ["^IRX", "US 3M T-bill yield", "Rates"], ["^TYX", "US 30Y yield", "Rates"], ["TLT", "Long Treasuries (TLT)", "Rates"], ["HYG", "High-yield bonds", "Credit"], ["LQD", "IG corporate bonds", "Credit"],
  ["DX-Y.NYB", "US dollar index", "FX"], ["EURUSD=X", "EUR/USD", "FX"], ["JPY=X", "USD/JPY", "FX"], ["GBPUSD=X", "GBP/USD", "FX"], ["CNY=X", "USD/CNY", "FX"],
  ["GC=F", "Gold", "Commodity"], ["SI=F", "Silver", "Commodity"], ["CL=F", "WTI crude", "Commodity"], ["NG=F", "Natural gas", "Commodity"], ["HG=F", "Copper", "Commodity"], ["ZW=F", "Wheat", "Commodity"], ["KC=F", "Coffee", "Commodity"], ["CC=F", "Cocoa", "Commodity"],
  ["BTC-USD", "Bitcoin", "Crypto"], ["ETH-USD", "Ether", "Crypto"], ["^VIX", "VIX", "Volatility"], ["^MOVE", "MOVE (bond vol)", "Volatility"],
];
const YIELD = new Set(["^TNX", "^IRX", "^TYX"]);

let moversCache: { at: number; data: Mover[] } | null = null;
export interface Mover { code: string; name: string; group: string; text: string; z1d: number; z1m: number; ytd: number | null }

async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>) {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
  return out;
}

export async function movers(): Promise<Mover[]> {
  if (moversCache && Date.now() - moversCache.at < 30 * 60e3) return moversCache.data;
  const start = Date.now() - 420 * 864e5;
  const rows = await pool(UNIVERSE, 12, async ([code, name, group]): Promise<Mover | null> => {
    try {
      const { points } = await fetchRaw("Yahoo", code, start, [], "1d");
      if (points.length < 60) return null;
      const v = points.map((p) => p.v), n = v.length, last = v[n - 1];
      const y = YIELD.has(code);
      const chg = (a: number, b: number) => (y ? a - b : a / b - 1);
      const rets = v.slice(1).map((x, i) => chg(x, v[i]));
      const sd = Math.sqrt(rets.slice(-250).reduce((a, r) => a + r * r, 0) / Math.min(250, rets.length));
      const back = (days: number) => { const t = points[n - 1].t - days * 864e5; for (let i = n - 1; i >= 0; i--) if (points[i].t <= t) return v[i]; return null; };
      const yr = new Date(points[n - 1].t).getUTCFullYear();
      const y0i = points.findIndex((p) => new Date(p.t).getUTCFullYear() === yr);
      const y0 = y0i > 0 ? v[y0i - 1] : null;
      const d1 = chg(last, v[n - 2]), m1b = back(30), w1b = back(7), y1b = back(365);
      const m1 = m1b != null ? chg(last, m1b) : 0;
      const hi = Math.max(...v.slice(-252)), lo = Math.min(...v.slice(-252));
      const f = (x: number | null) => (x == null ? "n/a" : y ? `${x >= 0 ? "+" : ""}${Math.round(x * 100)}bp` : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);
      const lvl = y ? `${last.toFixed(2)}%` : last >= 1000 ? last.toLocaleString("en-US", { maximumFractionDigits: 0 }) : last.toFixed(2);
      const date = new Date(points[n - 1].t).toISOString().slice(0, 10);
      // Streak: consecutive up/down sessions
      let streak = 0; for (let i = rets.length - 1; i >= 0 && Math.sign(rets[i]) === Math.sign(rets[rets.length - 1]); i--) streak++;
      const text = `${name} (${code}, ${group}): ${lvl} on ${date}; 1d ${f(d1)} (${(d1 / (sd || 1)).toFixed(1)}σ), 1w ${f(w1b != null ? chg(last, w1b) : null)}, 1m ${f(m1)}, YTD ${f(y0 != null ? chg(last, y0) : null)}, 1y ${f(y1b != null ? chg(last, y1b) : null)}; ${y ? `52w range ${lo.toFixed(2)}–${hi.toFixed(2)}%` : `${((last / hi - 1) * 100).toFixed(1)}% vs 52w high, +${((last / lo - 1) * 100).toFixed(1)}% vs 52w low`}; ${streak} straight ${rets[rets.length - 1] >= 0 ? "up" : "down"} sessions`;
      return { code, name, group, text, z1d: d1 / (sd || 1), z1m: m1 / ((sd || 1) * Math.sqrt(21)), ytd: y0 != null ? chg(last, y0) : null };
    } catch { return null; }
  });
  const data = rows.filter((x): x is Mover => !!x);
  moversCache = { at: Date.now(), data };
  return data;
}

/** Pick the most unusual things in markets today, excluding instruments covered recently. */
export function unusual(ms: Mover[], recent: string, k = 14) {
  const r = recent.toLowerCase();
  const fresh = (m: Mover) => !r.includes(m.name.toLowerCase()) && !r.includes(m.code.toLowerCase().replace("^", ""));
  const score = (m: Mover) => Math.max(Math.abs(m.z1d), Math.abs(m.z1m) * 1.2) * (fresh(m) ? 1 : 0.35);
  const ranked = [...ms].sort((a, b) => score(b) - score(a));
  const picked: Mover[] = [], groups: Record<string, number> = {};
  for (const m of ranked) { if ((groups[m.group] ?? 0) >= 3) continue; picked.push(m); groups[m.group] = (groups[m.group] ?? 0) + 1; if (picked.length >= k) break; }
  // Plus YTD leaders/laggards for league-table notes
  const ytd = ms.filter((m) => m.ytd != null && !YIELD.has(m.code) && m.group !== "Volatility").sort((a, b) => b.ytd! - a.ytd!);
  return { picked, leaders: ytd.slice(0, 5), laggards: ytd.slice(-5).reverse() };
}

// ── Headlines ────────────────────────────────────────────────────────────────

// Google News RSS: fresh (≤ 2 days), broad publisher coverage, no key. One query per market theme.
const NEWS_QUERIES = ["stock market", "Federal Reserve OR Treasury yields", "earnings results", "AI stocks OR AI spending", "European stocks OR ECB", "oil OR commodities prices",
  "IPO stock debut", "private credit OR private equity", "China economy OR yuan", "bank stocks", "semiconductor stocks", "hedge fund OR activist investor", "bitcoin OR crypto market", "Japan yen OR Nikkei"];
let newsCache: { at: number; data: string[] } | null = null;
const unxml = (t: string) => t.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

export async function headlines(): Promise<string[]> {
  if (newsCache && Date.now() - newsCache.at < 30 * 60e3 && newsCache.data.length) return newsCache.data;
  const lists = await pool(NEWS_QUERIES, 5, async (q) => {
    try {
      const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(`${q} when:2d`)}&hl=en-US&gl=US&ceid=US:en`, { headers: UA, cache: "no-store" });
      const x = await r.text();
      return [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 6).map((m) => {
        const it = m[1];
        const title = unxml(it.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
        const src = unxml(it.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? "");
        const date = Date.parse(it.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? "");
        return { title: src && title.endsWith(` - ${src}`) ? title.slice(0, -(src.length + 3)) : title, src, date, q };
      });
    } catch { return []; }
  });
  const seen = new Set<string>();
  const data = lists.flat().filter((n) => n.title && isFinite(n.date) && !/(?:should you buy|best stocks? to|millionaire|retire|motley|\bstocks? to buy\b|prediction:|is it time to)/i.test(n.title))
    .sort((a, b) => b.date - a.date)
    .filter((n) => { const k = n.title.toLowerCase().replace(/[^a-z ]/g, "").split(" ").slice(0, 6).join(" "); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 36).map((n) => `${new Date(n.date).toISOString().slice(0, 10)} · ${n.src}: ${n.title}`);
  newsCache = { at: Date.now(), data };
  return data;
}

// ── Mystery stock (Guess the Stock) ──────────────────────────────────────────

const MYSTERY = ["AAPL", "MSFT", "NVDA", "AMZN", "NFLX", "COST", "LLY", "NVO", "ASML", "TSM", "AMD", "ORCL", "META", "TSLA", "BKNG", "MCD", "KO", "NKE", "SBUX", "DIS", "INTC", "IBM", "GE", "F", "GM", "BA", "CAT", "DE", "HD", "LULU", "CMG", "ISRG", "V", "MA", "AXP", "GS", "MS", "BLK", "SHOP", "UBER", "ABNB", "SPOT", "ADBE", "CRM", "NOW", "MELI", "SE", "BABA", "PDD", "SONY", "TM", "HMC", "LVMUY", "RACE", "MRK", "PFE", "JNJ", "XOM", "CVX", "NEE", "WMT", "TGT", "BBY", "GME", "AMC", "PTON", "ZM", "BYND", "NOK", "BB"];

export async function mysteryStock(recent: string) {
  const used = recent.toUpperCase();
  const cands = MYSTERY.filter((t) => !used.includes(`(${t})`) && !used.includes(` ${t} `));
  const code = cands[Math.floor(Math.random() * cands.length)] ?? "COST";
  try {
    const { points, name } = await fetchRaw("Yahoo", code, Date.UTC(1985, 0, 1), [], "1mo");
    if (points.length < 36) return null;
    const v = points.map((p) => p.v), t = points.map((p) => new Date(p.t));
    let peak = v[0], pk = 0, mdd = 0, ddFrom = 0, ddTo = 0;
    v.forEach((x, i) => { if (x > peak) { peak = x; pk = i; } const dd = x / peak - 1; if (dd < mdd) { mdd = dd; ddFrom = pk; ddTo = i; } });
    const years: Record<number, [number, number]> = {};
    v.forEach((x, i) => { const y = t[i].getUTCFullYear(); years[y] = years[y] ? [years[y][0], x] : [i ? v[i - 1] : x, x]; });
    const yr = Object.entries(years).map(([y, [a, b]]) => [Number(y), b / a - 1] as const).filter(([, r]) => isFinite(r));
    const best = yr.reduce((a, b) => (b[1] > a[1] ? b : a)), worst = yr.reduce((a, b) => (b[1] < a[1] ? b : a));
    const yrs = (points.at(-1)!.t - points[0].t) / (365.25 * 864e5);
    const mon = (d: Date) => d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
    return {
      answer: `${name ?? code} (${code})`,
      dossier: `Price history since ${mon(t[0])} (split/dividend-adjusted, monthly): total ${(v.at(-1)! / v[0]).toFixed(1)}x, CAGR ${((Math.pow(v.at(-1)! / v[0], 1 / yrs) - 1) * 100).toFixed(1)}%. Worst drawdown ${(mdd * 100).toFixed(0)}% from ${mon(t[ddFrom])} to ${mon(t[ddTo])}. Best calendar year ${best[0]} (${(best[1] * 100).toFixed(0)}%), worst ${worst[0]} (${(worst[1] * 100).toFixed(0)}%). Last 12 months ${((v.at(-1)! / v[Math.max(0, v.length - 13)] - 1) * 100).toFixed(0)}%.`,
    };
  } catch { return null; }
}

// ── Concepts & anniversaries ─────────────────────────────────────────────────

export const CONCEPTS = [
  "Sharpe vs Sortino", "Value at Risk vs Expected Shortfall", "beta and why a 'defensive' stock can have beta > 1", "correlation going to 1 in a crisis", "risk contribution vs capital weight",
  "the equity risk premium", "earnings yield vs bond yield", "forward P/E vs trailing P/E", "buybacks vs dividends", "free cash flow vs net income", "depreciation and capex cycles", "operating leverage",
  "duration and convexity", "the yield curve and recessions", "real yields and gold", "credit spreads as a fear gauge", "carry trades and the yen", "why a strong dollar hurts EM",
  "volatility drag (why -50% needs +100%)", "sequence-of-returns risk", "survivorship bias in backtests", "base rates vs narratives", "index concentration", "equal-weight vs cap-weight",
  "implied vs realized volatility", "VIX term structure", "options gamma and dealer hedging", "short interest and squeezes", "IPO lock-up expiries", "the January effect and seasonality",
  "momentum vs value factors", "mean reversion in valuations", "currency-hedged vs unhedged returns", "total return vs price return", "rolling returns vs point-to-point", "inflation-adjusted returns",
  "unit economics of GPUs", "ROIC vs WACC", "DCF terminal value sensitivity", "multiple expansion vs earnings growth decomposition",
];

const EVENTS: [string, string][] = [
  ["10-19", "Black Monday 1987 (Dow −22.6% in a day)"], ["09-15", "Lehman Brothers bankruptcy, 2008"], ["03-23", "COVID market bottom, 2020"], ["03-10", "Dot-com Nasdaq peak, 2000 / SVB failure, 2023"],
  ["08-05", "Yen carry-trade unwind, 2024"], ["01-27", "DeepSeek shock to AI stocks, 2025"], ["04-02", "'Liberation Day' tariffs, 2025"], ["02-05", "Volmageddon, 2018"], ["05-06", "Flash crash, 2010"],
  ["12-05", "Greenspan's 'irrational exuberance' speech, 1996"], ["11-30", "ChatGPT launch, 2022"], ["01-28", "GameStop peak squeeze, 2021"], ["06-24", "Brexit vote shock, 2016"], ["08-15", "Nixon ends gold convertibility, 1971"],
  ["03-16", "Fed cuts to zero, 2020"], ["09-18", "Fed first cut of 2024 cycle"], ["12-16", "Fed hits zero bound, 2008"], ["07-26", "Draghi 'whatever it takes', 2012"], ["10-24", "Black Thursday, 1929"],
];
export function anniversaries(date = new Date()) {
  const out: string[] = [];
  for (let d = -3; d <= 7; d++) { const x = new Date(date.getTime() + d * 864e5); const k = x.toISOString().slice(5, 10); EVENTS.filter(([m]) => m === k).forEach(([, e]) => out.push(`${k}: ${e}`)); }
  return out;
}
