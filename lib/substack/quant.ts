// Portfolio mathematics for Substack figures. Every number on a figure is computed here — from the stated
// hypothetical assumptions or from real daily total-return data — never typed in by hand.

export interface Series { t: number[]; v: number[] }
const DAY = 864e5;

export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export const mean = (a: number[]) => sum(a) / a.length;
export const variance = (a: number[], sample = true) => { const m = mean(a); return sum(a.map((x) => (x - m) ** 2)) / (a.length - (sample ? 1 : 0)); };
export const std = (a: number[], sample = true) => Math.sqrt(variance(a, sample));
export function cov(a: number[], b: number[]) { const ma = mean(a), mb = mean(b); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - ma) * (b[i] - mb); return s / (a.length - 1); }
export const corr = (a: number[], b: number[]) => cov(a, b) / (std(a) * std(b));
export function quantile(a: number[], p: number) { const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); }

// ── Data alignment ──────────────────────────────────────────────────────────
/** Prices on the dates every series has (intersection), optionally clipped to [from, to]. */
export function align(series: Series[], from?: number, to?: number) {
  const maps = series.map((s) => new Map(s.t.map((t, i) => [t, s.v[i]])));
  const dates = series[0].t.filter((t) => maps.every((m) => m.has(t)) && (from == null || t >= from) && (to == null || t <= to));
  return { dates, prices: maps.map((m) => dates.map((t) => m.get(t)!)) };
}
export const simpleReturns = (p: number[]) => p.slice(1).map((x, i) => x / p[i] - 1);
/** Last observation of each calendar month. */
export function monthEnds(dates: number[], prices: number[][]) {
  const idx: number[] = [];
  dates.forEach((t, i) => { const n = dates[i + 1]; if (n == null || new Date(n).getUTCMonth() !== new Date(t).getUTCMonth()) idx.push(i); });
  return { dates: idx.map((i) => dates[i]), prices: prices.map((p) => idx.map((i) => p[i])) };
}
/** Daily risk-free return from an annualised % series (e.g. FRED DTB3), forward-filled onto `dates`. */
export function dailyRf(rf: Series | null, dates: number[], fallbackPct = 0) {
  if (!rf?.t.length) return dates.map(() => fallbackPct / 100 / 252);
  let j = 0, last = rf.v[0];
  return dates.map((t) => { while (j < rf.t.length && rf.t[j] <= t) last = rf.v[j++]; return last / 100 / 252; });
}

// ── Statistics ──────────────────────────────────────────────────────────────
export function regress(x: number[], y: number[]) {
  const beta = cov(x, y) / variance(x), alpha = mean(y) - beta * mean(x), r = corr(x, y);
  return { alpha, beta, r2: r * r, n: x.length };
}
export const covMatrix = (R: number[][], ann = 252) => R.map((a) => R.map((b) => cov(a, b) * ann));
export const corrMatrix = (R: number[][]) => R.map((a, i) => R.map((b, j) => (i === j ? 1 : corr(a, b))));
/** Percentage contribution to portfolio variance, RC_i = w_i (Σw)_i / wᵀΣw. Can be negative. */
export function riskContrib(w: number[], S: number[][]) {
  const Sw = S.map((row) => sum(row.map((x, j) => x * w[j])));
  const v = sum(w.map((x, i) => x * Sw[i]));
  return { rc: w.map((x, i) => (x * Sw[i]) / v), vol: Math.sqrt(v) };
}
/** Daily-rebalanced fixed-weight portfolio returns. */
export const portReturns = (R: number[][], w: number[]) => R[0].map((_, k) => sum(w.map((x, i) => x * R[i][k])));
export function rolling(x: number[], y: number[], win: number, f: (a: number[], b: number[]) => number) {
  return x.map((_, i) => (i + 1 < win ? null : f(x.slice(i + 1 - win, i + 1), y.slice(i + 1 - win, i + 1))));
}

export interface Report {
  cum: number; annGeo: number; vol: number; sharpe: number; sortino: number; beta: number; maxDD: number;
  var95: number; es95: number; growth: number[]; years: number; n: number;
}
/** Risk report for daily returns rp vs benchmark rm, daily risk-free rf; dates are the return dates. */
export function report(rp: number[], rm: number[], rf: number[], dates: number[]): Report {
  const growth = [1]; for (const r of rp) growth.push(growth[growth.length - 1] * (1 + r));
  const cum = growth[growth.length - 1] - 1;
  const years = (dates[dates.length - 1] - dates[0]) / (365.25 * DAY) + 1 / 252;
  const ex = rp.map((r, i) => r - rf[i]);
  const dd = Math.sqrt(mean(ex.map((x) => Math.min(x, 0) ** 2))) * Math.sqrt(252);
  let peak = 1, maxDD = 0; for (const g of growth) { peak = Math.max(peak, g); maxDD = Math.min(maxDD, g / peak - 1); }
  const q = quantile(rp, 0.05);
  return {
    cum, annGeo: (1 + cum) ** (1 / years) - 1, vol: std(rp) * Math.sqrt(252),
    sharpe: (mean(ex) * 252) / (std(ex) * Math.sqrt(252)), sortino: (mean(ex) * 252) / dd,
    beta: regress(rm, rp).beta, maxDD, var95: -q, es95: -mean(rp.filter((r) => r <= q)), growth, years, n: rp.length,
  };
}

// ── Closed-form teaching results (hypothetical inputs) ─────────────────────
/** $ volatility of long A / short B, equal notional, equal vol: N·σ·√(2 − 2ρ). */
export const longShortVol = (notional: number, vol: number, rho: number) => notional * vol * Math.sqrt(2 - 2 * rho);
/** Equal-weight portfolio of n assets, each vol σ, average pairwise correlation ρ. */
export const equalWeightVol = (n: number, vol: number, rho: number) => vol * Math.sqrt((1 + (n - 1) * rho) / n);
export const pairs = (n: number) => (n * (n - 1)) / 2;

// Seeded normals (deterministic illustrations)
export function rng(seed: number) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
}
/** n points with population correlation ρ (the sample ρ is reported, not assumed). */
export function correlatedSample(rho: number, n: number, seed: number) {
  const z = rng(seed);
  const pts = Array.from({ length: n }, () => { const a = z(), b = z(); return { x: a, y: rho * a + Math.sqrt(1 - rho * rho) * b }; });
  return { pts, r: corr(pts.map((p) => p.x), pts.map((p) => p.y)) };
}

// Distributions for the VaR / ES figures
const SQRT2PI = Math.sqrt(2 * Math.PI);
export const normPdf = (x: number) => Math.exp(-0.5 * x * x) / SQRT2PI;
export const T3_PDF = (x: number) => (2 / (Math.PI * Math.sqrt(3))) * (1 + (x * x) / 3) ** -2;
export const Z95 = 1.6448536269514722, T3_95 = 2.3533634348018264;
/** Normal and Student-t(3) loss distributions scaled to the same 95% VaR; ES in closed form. */
export function sameVarDistributions(varLoss: number) {
  const sN = varLoss / Z95, sT = varLoss / T3_95;
  const esN = sN * normPdf(Z95) / 0.05;
  const esT = sT * ((3 + T3_95 ** 2) / 2) * T3_PDF(T3_95) / 0.05;
  return { normal: { scale: sN, es: esN, pdf: (x: number) => normPdf(x / sN) / sN }, fat: { scale: sT, es: esT, pdf: (x: number) => T3_PDF(x / sT) / sT } };
}
/** Historical VaR/ES at confidence c using the "loss exceeded by the worst k" convention on equally weighted scenarios. */
export function scenarioVarEs(pnl: number[], c: number) {
  const losses = pnl.map((x) => -x).sort((a, b) => b - a);
  const k = Math.round(losses.length * (1 - c));
  return { var: losses[k], es: mean(losses.slice(0, k)), tail: losses.slice(0, k), k };
}
export function sharpeSortino(r: number[], target = 0) {
  const m = mean(r), sd = std(r, false), dd = Math.sqrt(mean(r.map((x) => Math.min(x - target, 0) ** 2)));
  return { mean: m, sd, dd, sharpe: (m - target) / sd, sortino: (m - target) / dd };
}
