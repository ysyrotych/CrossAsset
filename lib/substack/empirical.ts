// Empirical figure data from real daily total-return history (Yahoo adjusted closes) and the 3-month T-bill (FRED DTB3).
import { align, corr, corrMatrix, covMatrix, dailyRf, mean, monthEnds, portReturns, regress, report, riskContrib, rolling, simpleReturns, std, type Report, type Series } from "./quant";

export interface RawSeries { ref: string; name?: string; t?: number[]; v?: number[]; error?: string }
export interface EmpCfg { tech: string[]; cross: string[]; bench: string; bond: string; hedges: string[]; betaStock: string; start: string }
export const DEFAULT_CFG: EmpCfg = {
  tech: ["NVDA", "AMD", "AVGO", "MSFT", "META"], cross: ["SPY", "VEA", "IWM", "IEF", "GLD"],
  bench: "SPY", bond: "IEF", hedges: ["IEF", "GLD"], betaStock: "NVDA", start: "2020-01-01",
};
export const refsFor = (c: EmpCfg) => [...new Set([...c.tech, ...c.cross, c.bench, c.bond, ...c.hedges, c.betaStock])].map((s) => `Yahoo:${s}`).concat("FRED:DTB3");

export interface Empirical {
  from: number; to: number; nDays: number; rfMean: number;
  techCorr: number[][]; crossCorr: number[][]; allCorr: number[][]; allNames: string[]; techAvg: number; crossAvg: number;
  techRC: number[]; crossRC: number[]; techVol: number; crossVol: number;
  beta: { x: number[]; y: number[]; alpha: number; beta: number; r2: number; n: number };
  roll: { t: number[]; v: (number | null)[]; from: number; to: number };
  reports: { tech: Report; cross: Report; bench: Report }; growthT: number[];
  sweep: { hedge: string; pts: { a: number; vol: number }[]; min: { a: number; vol: number } }[];
}

const avgOff = (m: number[][]) => mean(m.flatMap((r, i) => r.filter((_, j) => j !== i)));

export function computeEmpirical(raw: RawSeries[], cfg: EmpCfg): Empirical {
  const get = (code: string): Series => {
    const s = raw.find((r) => r.ref === `Yahoo:${code}`);
    if (!s?.t?.length || !s.v) throw new Error(`${code}: ${s?.error ?? "no data returned"}`);
    return { t: s.t, v: s.v };
  };
  const from = Date.parse(`${cfg.start}T00:00:00Z`);
  const all = [...new Set([...cfg.tech, ...cfg.cross, cfg.bench, ...cfg.hedges, cfg.betaStock])];
  const { dates, prices } = align(all.map(get), from);
  if (dates.length < 60) throw new Error("Fewer than 60 common trading days — check the tickers and start date.");
  const R = prices.map(simpleReturns), rDates = dates.slice(1);
  const col = (c: string) => R[all.indexOf(c)];
  const T = cfg.tech.map(col), X = cfg.cross.map(col), M = col(cfg.bench);
  const dtb3 = raw.find((r) => r.ref === "FRED:DTB3");
  const rf = dailyRf(dtb3?.t && dtb3.v ? { t: dtb3.t, v: dtb3.v } : null, rDates, 4);
  const ew = (n: number) => Array(n).fill(1 / n) as number[];
  const tp = portReturns(T, ew(T.length)), xp = portReturns(X, ew(X.length));
  const tRC = riskContrib(ew(T.length), covMatrix(T)), xRC = riskContrib(ew(X.length), covMatrix(X));
  const tc = corrMatrix(T), xc = corrMatrix(X);
  const reg = regress(M, col(cfg.betaStock));

  // Rolling 12-month correlation of monthly returns, from the longest common history.
  const full = align([get(cfg.bench), get(cfg.bond)]);
  const me = monthEnds(full.dates, full.prices);
  const mr = me.prices.map(simpleReturns);
  const rv = rolling(mr[0], mr[1], 12, corr);

  const sweep = cfg.hedges.map((h) => {
    const H = col(h);
    const pts = Array.from({ length: 101 }, (_, k) => {
      const a = k / 100;
      const w = [...ew(T.length).map((x) => x * (1 - a)), a];
      return { a, vol: std(portReturns([...T, H], w)) * Math.sqrt(252) };
    });
    return { hedge: h, pts, min: pts.reduce((m, p) => (p.vol < m.vol ? p : m)) };
  });

  return {
    from: dates[0], to: dates[dates.length - 1], nDays: rDates.length, rfMean: mean(rf) * 252,
    techCorr: tc, crossCorr: xc, allCorr: corrMatrix([...T, ...X]), allNames: [...cfg.tech, ...cfg.cross], techAvg: avgOff(tc), crossAvg: avgOff(xc),
    techRC: tRC.rc, crossRC: xRC.rc, techVol: tRC.vol, crossVol: xRC.vol,
    beta: { x: M, y: col(cfg.betaStock), ...reg },
    roll: { t: me.dates.slice(1), v: rv, from: me.dates[0], to: me.dates[me.dates.length - 1] },
    reports: { tech: report(tp, M, rf, rDates), cross: report(xp, M, rf, rDates), bench: report(M, M, rf, rDates) }, growthT: [dates[0], ...rDates],
    sweep,
  };
}
