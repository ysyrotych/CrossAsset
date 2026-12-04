// Verified series universe. The planner may only pick from here (or request a live search),
// which is what stops it inventing tickers. Every code below was checked against its API.

import type { Freq, Source } from "./types";

export interface CatalogEntry {
  code: string;
  source: Source;
  label: string;
  region: string;
  cls: "equity" | "rates" | "credit" | "macro" | "fx" | "commodity" | "vol" | "crypto" | "sector";
  unit: string;        // "index" | "%" | "$" | "bp" | ...
  ccy: string | null;
  freq: Freq;
  kw: string;          // extra search keywords
}

type Row = [string, Source, string, string, CatalogEntry["cls"], string, string | null, Freq, string];

const ROWS: Row[] = [
  // ── Equity indices: US
  ["^GSPC", "Yahoo", "S&P 500", "US", "equity", "index", "USD", "D", "spx sp500 s&p us equities american stocks large cap"],
  ["^NDX", "Yahoo", "Nasdaq-100", "US", "equity", "index", "USD", "D", "nasdaq tech growth ndx qqq"],
  ["^DJI", "Yahoo", "Dow Jones Industrial Average", "US", "equity", "index", "USD", "D", "dow djia"],
  ["^RUT", "Yahoo", "Russell 2000", "US", "equity", "index", "USD", "D", "small cap smallcap russell iwm"],
  ["RSP", "Yahoo", "S&P 500 Equal Weight (RSP)", "US", "equity", "$", "USD", "D", "equal weight breadth concentration"],
  ["MAGS", "Yahoo", "Magnificent 7 ETF (MAGS)", "US", "equity", "$", "USD", "D", "mag7 magnificent seven megacap"],
  // ── Europe
  ["^STOXX", "Yahoo", "STOXX Europe 600", "Europe", "equity", "index", "EUR", "D", "stoxx 600 sxxp europe european stocks equities eu"],
  ["^STOXX50E", "Yahoo", "Euro Stoxx 50", "Eurozone", "equity", "index", "EUR", "D", "eurostoxx sx5e euro area eurozone european blue chip"],
  ["^GDAXI", "Yahoo", "DAX", "Germany", "equity", "index", "EUR", "D", "dax german germany"],
  ["^FCHI", "Yahoo", "CAC 40", "France", "equity", "index", "EUR", "D", "cac france french"],
  ["^FTSE", "Yahoo", "FTSE 100", "UK", "equity", "index", "GBP", "D", "ftse uk britain british london"],
  ["FTSEMIB.MI", "Yahoo", "FTSE MIB", "Italy", "equity", "index", "EUR", "D", "italy italian mib"],
  ["^IBEX", "Yahoo", "IBEX 35", "Spain", "equity", "index", "EUR", "D", "spain spanish ibex"],
  ["^SSMI", "Yahoo", "Swiss Market Index", "Switzerland", "equity", "index", "CHF", "D", "smi swiss switzerland"],
  ["VGK", "Yahoo", "Vanguard FTSE Europe ETF (USD)", "Europe", "equity", "$", "USD", "D", "europe etf usd dollar terms"],
  // ── Asia / EM / global
  ["^N225", "Yahoo", "Nikkei 225", "Japan", "equity", "index", "JPY", "D", "nikkei japan japanese"],
  ["^HSI", "Yahoo", "Hang Seng", "Hong Kong", "equity", "index", "HKD", "D", "hang seng hong kong china"],
  ["000001.SS", "Yahoo", "Shanghai Composite", "China", "equity", "index", "CNY", "D", "shanghai china chinese a-shares"],
  ["^BSESN", "Yahoo", "BSE Sensex", "India", "equity", "index", "INR", "D", "sensex india indian"],
  ["^KS11", "Yahoo", "KOSPI", "Korea", "equity", "index", "KRW", "D", "kospi korea korean"],
  ["^TWII", "Yahoo", "Taiwan Weighted", "Taiwan", "equity", "index", "TWD", "D", "taiwan taiex tsmc"],
  ["^AXJO", "Yahoo", "S&P/ASX 200", "Australia", "equity", "index", "AUD", "D", "asx australia"],
  ["^GSPTSE", "Yahoo", "S&P/TSX Composite", "Canada", "equity", "index", "CAD", "D", "tsx canada canadian"],
  ["^BVSP", "Yahoo", "Bovespa", "Brazil", "equity", "index", "BRL", "D", "bovespa brazil"],
  ["ACWI", "Yahoo", "MSCI ACWI ETF", "Global", "equity", "$", "USD", "D", "world global all country"],
  ["EFA", "Yahoo", "MSCI EAFE ETF", "Developed ex-US", "equity", "$", "USD", "D", "eafe international developed ex us"],
  ["EEM", "Yahoo", "MSCI Emerging Markets ETF", "EM", "equity", "$", "USD", "D", "emerging markets em"],
  ["EWJ", "Yahoo", "MSCI Japan ETF (USD)", "Japan", "equity", "$", "USD", "D", "japan usd"],
  ["FXI", "Yahoo", "China Large-Cap ETF", "China", "equity", "$", "USD", "D", "china usd"],
  ["INDA", "Yahoo", "MSCI India ETF", "India", "equity", "$", "USD", "D", "india usd"],
  // ── US sectors / themes
  ["XLK", "Yahoo", "Technology Select Sector", "US", "sector", "$", "USD", "D", "technology tech sector"],
  ["XLF", "Yahoo", "Financials Select Sector", "US", "sector", "$", "USD", "D", "financials banks"],
  ["XLE", "Yahoo", "Energy Select Sector", "US", "sector", "$", "USD", "D", "energy oil stocks"],
  ["XLV", "Yahoo", "Health Care Select Sector", "US", "sector", "$", "USD", "D", "healthcare health"],
  ["XLI", "Yahoo", "Industrials Select Sector", "US", "sector", "$", "USD", "D", "industrials"],
  ["XLY", "Yahoo", "Consumer Discretionary Select", "US", "sector", "$", "USD", "D", "consumer discretionary"],
  ["XLP", "Yahoo", "Consumer Staples Select", "US", "sector", "$", "USD", "D", "staples defensive"],
  ["XLU", "Yahoo", "Utilities Select Sector", "US", "sector", "$", "USD", "D", "utilities power"],
  ["XLRE", "Yahoo", "Real Estate Select Sector", "US", "sector", "$", "USD", "D", "real estate reits"],
  ["XLB", "Yahoo", "Materials Select Sector", "US", "sector", "$", "USD", "D", "materials"],
  ["XLC", "Yahoo", "Communication Services Select", "US", "sector", "$", "USD", "D", "communication media"],
  ["SMH", "Yahoo", "VanEck Semiconductor ETF", "US", "sector", "$", "USD", "D", "semis semiconductors chips sox ai"],
  ["^SOX", "Yahoo", "PHLX Semiconductor Index", "US", "sector", "index", "USD", "D", "sox semiconductor index chips"],
  ["IGV", "Yahoo", "iShares Software ETF", "US", "sector", "$", "USD", "D", "software saas"],
  ["KRE", "Yahoo", "Regional Banks ETF", "US", "sector", "$", "USD", "D", "regional banks"],
  ["ITA", "Yahoo", "Aerospace & Defense ETF", "US", "sector", "$", "USD", "D", "defense aerospace"],
  ["IWD", "Yahoo", "Russell 1000 Value", "US", "equity", "$", "USD", "D", "value factor"],
  ["IWF", "Yahoo", "Russell 1000 Growth", "US", "equity", "$", "USD", "D", "growth factor"],
  ["MTUM", "Yahoo", "MSCI USA Momentum", "US", "equity", "$", "USD", "D", "momentum factor"],
  ["USMV", "Yahoo", "MSCI USA Min Volatility", "US", "equity", "$", "USD", "D", "low vol min volatility quality defensive"],
  // ── Rates
  ["DGS3MO", "FRED", "US 3-Month Treasury Yield", "US", "rates", "%", null, "D", "3m bill tbill short rate"],
  ["DGS2", "FRED", "US 2-Year Treasury Yield", "US", "rates", "%", null, "D", "2y two year treasury"],
  ["DGS5", "FRED", "US 5-Year Treasury Yield", "US", "rates", "%", null, "D", "5y"],
  ["DGS10", "FRED", "US 10-Year Treasury Yield", "US", "rates", "%", null, "D", "10y ten year treasury yields bonds"],
  ["DGS30", "FRED", "US 30-Year Treasury Yield", "US", "rates", "%", null, "D", "30y long bond"],
  ["T10Y2Y", "FRED", "US 10Y–2Y Treasury Spread", "US", "rates", "%", null, "D", "yield curve 2s10s inversion spread"],
  ["T10Y3M", "FRED", "US 10Y–3M Treasury Spread", "US", "rates", "%", null, "D", "yield curve 3m10y inversion recession"],
  ["DFII10", "FRED", "US 10-Year Real Yield (TIPS)", "US", "rates", "%", null, "D", "real yield tips"],
  ["T10YIE", "FRED", "US 10-Year Breakeven Inflation", "US", "rates", "%", null, "D", "breakeven inflation expectations"],
  ["DFF", "FRED", "Effective Fed Funds Rate", "US", "rates", "%", null, "D", "fed funds policy rate fomc"],
  ["SOFR", "FRED", "SOFR", "US", "rates", "%", null, "D", "sofr overnight funding"],
  ["MORTGAGE30US", "FRED", "30-Year Mortgage Rate", "US", "rates", "%", null, "W", "mortgage rate housing"],
  ["IRLTLT01DEM156N", "FRED", "Germany 10-Year Bund Yield", "Germany", "rates", "%", null, "M", "bund german yield europe rates"],
  ["IRLTLT01GBM156N", "FRED", "UK 10-Year Gilt Yield", "UK", "rates", "%", null, "M", "gilt uk yield"],
  ["IRLTLT01JPM156N", "FRED", "Japan 10-Year JGB Yield", "Japan", "rates", "%", null, "M", "jgb japan yield"],
  ["ECBDFR", "FRED", "ECB Deposit Facility Rate", "Eurozone", "rates", "%", null, "D", "ecb policy rate europe central bank"],
  // ── Credit
  ["BAMLH0A0HYM2", "FRED", "US High Yield OAS", "US", "credit", "%", null, "D", "high yield spread junk credit hy oas"],
  ["BAMLC0A0CM", "FRED", "US IG Corporate OAS", "US", "credit", "%", null, "D", "investment grade spread ig credit"],
  ["BAMLHE00EHYIOAS", "FRED", "Euro High Yield OAS", "Europe", "credit", "%", null, "D", "euro high yield spread"],
  // ── Macro (US)
  ["CPIAUCSL", "FRED", "US CPI (All Items)", "US", "macro", "index", null, "M", "cpi inflation consumer prices"],
  ["CPILFESL", "FRED", "US Core CPI", "US", "macro", "index", null, "M", "core cpi inflation"],
  ["PCEPILFE", "FRED", "US Core PCE Price Index", "US", "macro", "index", null, "M", "core pce fed inflation target"],
  ["UNRATE", "FRED", "US Unemployment Rate", "US", "macro", "%", null, "M", "unemployment jobs labor"],
  ["PAYEMS", "FRED", "US Nonfarm Payrolls", "US", "macro", "thous.", null, "M", "payrolls nfp jobs employment"],
  ["ICSA", "FRED", "US Initial Jobless Claims", "US", "macro", "count", null, "W", "jobless claims layoffs"],
  ["GDPC1", "FRED", "US Real GDP", "US", "macro", "$bn", null, "Q", "gdp growth output economy"],
  ["INDPRO", "FRED", "US Industrial Production", "US", "macro", "index", null, "M", "industrial production manufacturing"],
  ["RSAFS", "FRED", "US Retail Sales", "US", "macro", "$mn", null, "M", "retail sales consumer spending"],
  ["UMCSENT", "FRED", "UMich Consumer Sentiment", "US", "macro", "index", null, "M", "consumer sentiment confidence"],
  ["HOUST", "FRED", "US Housing Starts", "US", "macro", "thous.", null, "M", "housing starts construction"],
  ["CSUSHPINSA", "FRED", "Case-Shiller US Home Prices", "US", "macro", "index", null, "M", "home prices house prices"],
  ["M2SL", "FRED", "US M2 Money Supply", "US", "macro", "$bn", null, "M", "m2 money supply liquidity"],
  ["WALCL", "FRED", "Fed Balance Sheet (Total Assets)", "US", "macro", "$mn", null, "W", "fed balance sheet qt qe liquidity"],
  ["GFDEGDQ188S", "FRED", "US Federal Debt / GDP", "US", "macro", "%", null, "Q", "debt to gdp fiscal deficit"],
  ["CP", "FRED", "US Corporate Profits After Tax", "US", "macro", "$bn", null, "Q", "corporate profits earnings"],
  ["CLVMNACSCAB1GQEA19", "FRED", "Euro Area Real GDP", "Eurozone", "macro", "€mn", null, "Q", "euro area gdp europe growth"],
  ["CP0000EZ19M086NEST", "FRED", "Euro Area HICP", "Eurozone", "macro", "index", null, "M", "euro inflation hicp europe cpi"],
  ["USREC", "FRED", "NBER US Recession Indicator", "US", "macro", "0/1", null, "M", "recession nber"],
  // ── FX
  ["DX-Y.NYB", "Yahoo", "US Dollar Index (DXY)", "Global", "fx", "index", "USD", "D", "dollar dxy usd strength"],
  ["EURUSD=X", "Yahoo", "EUR/USD", "Global", "fx", "rate", "USD", "D", "euro dollar eurusd"],
  ["GBPUSD=X", "Yahoo", "GBP/USD", "Global", "fx", "rate", "USD", "D", "sterling pound cable"],
  ["JPY=X", "Yahoo", "USD/JPY", "Global", "fx", "rate", "JPY", "D", "yen usdjpy"],
  ["CNY=X", "Yahoo", "USD/CNY", "Global", "fx", "rate", "CNY", "D", "yuan renminbi"],
  ["AUDJPY=X", "Yahoo", "AUD/JPY", "Global", "fx", "rate", "JPY", "D", "audjpy risk appetite carry"],
  // ── Commodities
  ["CL=F", "Yahoo", "WTI Crude Oil", "Global", "commodity", "$/bbl", "USD", "D", "oil crude wti energy"],
  ["BZ=F", "Yahoo", "Brent Crude Oil", "Global", "commodity", "$/bbl", "USD", "D", "brent oil"],
  ["NG=F", "Yahoo", "Natural Gas (Henry Hub)", "Global", "commodity", "$/MMBtu", "USD", "D", "natural gas natgas"],
  ["GC=F", "Yahoo", "Gold", "Global", "commodity", "$/oz", "USD", "D", "gold precious metals"],
  ["SI=F", "Yahoo", "Silver", "Global", "commodity", "$/oz", "USD", "D", "silver"],
  ["HG=F", "Yahoo", "Copper", "Global", "commodity", "$/lb", "USD", "D", "copper dr copper industrial metals"],
  ["DBC", "Yahoo", "Commodity Index ETF (DBC)", "Global", "commodity", "$", "USD", "D", "commodities broad index"],
  // ── Vol / crypto / bonds ETFs
  ["^VIX", "Yahoo", "CBOE VIX", "US", "vol", "pts", "USD", "D", "vix volatility fear"],
  ["^MOVE", "Yahoo", "ICE BofA MOVE Index", "US", "vol", "pts", "USD", "D", "move bond volatility rates vol"],
  ["BTC-USD", "Yahoo", "Bitcoin", "Global", "crypto", "$", "USD", "D", "bitcoin btc crypto"],
  ["ETH-USD", "Yahoo", "Ethereum", "Global", "crypto", "$", "USD", "D", "ethereum eth crypto"],
  ["TLT", "Yahoo", "20+ Year Treasury ETF (TLT)", "US", "rates", "$", "USD", "D", "long bonds duration treasuries etf"],
  ["HYG", "Yahoo", "High Yield Bond ETF (HYG)", "US", "credit", "$", "USD", "D", "high yield etf credit"],
  ["LQD", "Yahoo", "IG Corporate Bond ETF (LQD)", "US", "credit", "$", "USD", "D", "investment grade etf"],
];

export const CATALOG: CatalogEntry[] = ROWS.map(([code, source, label, region, cls, unit, ccy, freq, kw]) => ({
  code, source, label, region, cls, unit, ccy, freq, kw,
}));

const BY_CODE = new Map(CATALOG.map((e) => [e.code.toUpperCase(), e]));
export const lookup = (code: string) => BY_CODE.get(code.toUpperCase());

const CORE = ["^GSPC", "^STOXX", "^NDX", "DGS10", "DGS2", "T10Y2Y", "DFF", "CPIAUCSL", "UNRATE", "DX-Y.NYB", "CL=F", "GC=F", "^VIX", "BAMLH0A0HYM2", "EURUSD=X"];

const STOP = new Set("the a an of and or vs versus to in on for with between show me chart how what is are do does compare comparison over since last years year relative performance against price prices chart level".split(" "));

// Cheap keyword retrieval — runs in code so the planner only sees ~40 relevant rows.
export function retrieve(query: string, limit = 40, strict = false): CatalogEntry[] {
  const q = query.toLowerCase().replace(/[^a-z0-9&^.\- ]/g, " ");
  const tokens = q.split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t));
  const scored = CATALOG.map((e) => {
    const hay = `${e.code} ${e.label} ${e.region} ${e.cls} ${e.kw}`.toLowerCase();
    let s = 0;
    const words = hay.split(/[\s,/()·|]+/);
    for (const t of tokens) {
      // strict (search box): short tokens must be whole words, longer ones word prefixes — "meta" must not hit "metals"
      const hit = strict ? (t.length <= 4 ? words.includes(t) : words.some((w) => w.startsWith(t))) : hay.includes(t);
      if (hit) s += t.length > 3 ? 3 : 1;
      if (e.code.toLowerCase().replace("^", "") === t.replace("^", "")) s += 6;
    }
    if (!strict && CORE.includes(e.code)) s += 0.5;
    return { e, s };
  }).filter((x) => x.s > 0.4).sort((a, b) => b.s - a.s);
  return scored.slice(0, limit).map((x) => x.e);
}

export function catalogLine(e: CatalogEntry): string {
  return `${e.source}:${e.code} | ${e.label} | ${e.region} | ${e.unit}${e.ccy ? ` ${e.ccy}` : ""} | ${e.freq}`;
}
