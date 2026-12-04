// House styles distilled from the sell-side reports in the research library:
// GS "Exhibit N:" bold black titles with navy series and grey source lines; JPM "Figure N:" with navy/blue/grey;
// BofA "Chart N:" with a red accent; Evercore ISI navy + Office blues; Wells Fargo red/gold.

import type { HouseStyle } from "./types";

export interface Style {
  name: string;
  label: "Exhibit" | "Figure" | "Chart";
  palette: string[];
  accent: string;          // exhibit label / top rule
  text: string;
  muted: string;
  grid: string;
  axis: string;
  font: string;
  topRule: number;         // px, 0 = none
  house: string;           // credited in the source line
}

const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

export const STYLES: Record<HouseStyle, Style> = {
  crossasset: {
    name: "CrossAsset", label: "Exhibit",
    palette: ["#0c1b38", "#2f6fde", "#e09f3e", "#2a9d8f", "#c4433b", "#8a94a6", "#7b5ea7"],
    accent: "#2f6fde", text: "#0c1b38", muted: "#6b7280", grid: "#eceef2", axis: "#6b7280",
    font: "var(--font-sans), " + SANS, topRule: 0, house: "CrossAsset Research",
  },
  goldman: {
    name: "Goldman Sachs style", label: "Exhibit",
    palette: ["#0b2f5b", "#7399c6", "#a6a6a6", "#d29f13", "#4e8542", "#9e2a2b", "#5d4b8a"],
    accent: "#0b2f5b", text: "#000000", muted: "#595959", grid: "#e6e6e6", axis: "#404040",
    font: SANS, topRule: 0, house: "Goldman Sachs Global Investment Research (style)",
  },
  jpmorgan: {
    name: "J.P. Morgan style", label: "Figure",
    palette: ["#1f3864", "#5b9bd5", "#a5a5a5", "#c55a11", "#70ad47", "#7030a0", "#bf9000"],
    accent: "#1f3864", text: "#000000", muted: "#595959", grid: "#e8e8e8", axis: "#595959",
    font: SANS, topRule: 0, house: "J.P. Morgan (style)",
  },
  evercore: {
    name: "Evercore ISI style", label: "Figure",
    palette: ["#1d3461", "#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#70ad47", "#264478"],
    accent: "#1d3461", text: "#1d3461", muted: "#7f7f7f", grid: "#dce6f1", axis: "#595959",
    font: SANS, topRule: 2, house: "Evercore ISI (style)",
  },
  bofa: {
    name: "BofA style", label: "Chart",
    palette: ["#012169", "#e31837", "#7f7f7f", "#0073cf", "#f2a900", "#00a5a5", "#5c2d91"],
    accent: "#e31837", text: "#000000", muted: "#6d6e71", grid: "#e1e1e1", axis: "#404040",
    font: SANS, topRule: 3, house: "BofA Global Research (style)",
  },
  wellsfargo: {
    name: "Wells Fargo style", label: "Exhibit",
    palette: ["#d71e28", "#ffcd41", "#3b3331", "#8a8a8a", "#00698c", "#5a469b", "#f26722"],
    accent: "#d71e28", text: "#141414", muted: "#5a5a5a", grid: "#e8e8e8", axis: "#5a5a5a",
    font: SANS, topRule: 2, house: "Wells Fargo Securities (style)",
  },
};

export const EXCEL = {
  palette: ["#4472C4", "#ED7D31", "#A5A5A5", "#FFC000", "#5B9BD5", "#70AD47", "#264478", "#9E480E"],
  font: "Calibri, Carlito, 'Segoe UI', Arial, sans-serif",
  text: "#595959", grid: "#D9D9D9", axis: "#BFBFBF",
};

// ── Excel design gallery ─────────────────────────────────────────────────────
// Page Layout → Colors (every built-in Office theme, accents 1–6), Chart Design → Change Colors
// (colorful + monochromatic variants) and Chart Design → Chart Styles, reproduced so the on-screen chart,
// the PNG and the native chart inside the .xlsx all match.

export interface ExcelTheme { id: string; name: string; accents: string[]; font: string; group: "Office" | "Bank house" }
const T = (id: string, name: string, accents: string, font = "Calibri, Carlito, 'Segoe UI', Arial, sans-serif", group: ExcelTheme["group"] = "Office"): ExcelTheme =>
  ({ id, name, accents: accents.split(" ").map((h) => `#${h}`), font, group });
const APTOS = "Aptos, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
export const EXCEL_THEMES: ExcelTheme[] = [
  T("office", "Office 2013–2022", "4472C4 ED7D31 A5A5A5 FFC000 5B9BD5 70AD47"),
  T("office2023", "Office 2023+", "156082 E97132 196B24 0F9ED5 A02B93 4EA72E", APTOS),
  T("office2007", "Office 2007–2010", "4F81BD C0504D 9BBB59 8064A2 4BACC6 F79646"),
  T("grayscale", "Grayscale", "DDDDDD B2B2B2 969696 808080 5F5F5F 4D4D4D"),
  T("bluewarm", "Blue Warm", "4A66AC 629DD1 297FD5 7F8FA9 5AA2AE 9D90A0"),
  T("blue", "Blue", "0F6FC6 009DD9 0BD0D9 10CF9B 7CCA62 A5C249"),
  T("blue2", "Blue II", "1CADE4 2683C6 27CED7 42BA97 3E8853 62A39F"),
  T("bluegreen", "Blue Green", "3494BA 58B6C0 75BDA7 7A8C8E 84ACB6 2683C6"),
  T("green", "Green", "549E39 8AB833 C0CF3A 029676 4AB5C4 0989B1"),
  T("greenyellow", "Green Yellow", "99CB38 63A537 37A76F 44C1A3 4EB3CF 51C3F9"),
  T("yellow", "Yellow", "FFCA08 F8931D CE8D3E EC7016 E64823 9C6A6A"),
  T("yelloworange", "Yellow Orange", "F0A22E A5644E B58B80 C3986D A19574 C17529"),
  T("orange", "Orange", "E48312 BD582C 865640 9B8357 C2BC80 94A088"),
  T("orangered", "Orange Red", "D34817 9B2D1F A28E6A 956251 918485 855D5D"),
  T("redorange", "Red Orange", "E84C22 FFBD47 B64926 FF8427 CC9900 B22600"),
  T("red", "Red", "A5300F D55816 E19825 B19C7D 7F5F52 B27D49"),
  T("redviolet", "Red Violet", "E32D91 C830CC 4EA6DC 4775E7 8971E1 D54773"),
  T("violet", "Violet", "AD84C6 8784C7 5D739A 6997AF 84ACB6 6F8183"),
  T("violet2", "Violet II", "92278F 9B57D3 755DD9 665EB8 45A5ED 5982DB"),
  T("median", "Median", "94B6D2 DD8047 A5AB81 D8B25C 7BA79D 968C8C", "'Tw Cen MT', 'Century Gothic', Arial, sans-serif"),
  T("paper", "Paper", "A5B592 F3A447 E7BC29 D092A7 9C85C0 809EC2", "Constantia, Georgia, serif"),
  T("marquee", "Marquee", "418AB3 A6B727 F69200 838383 FEC306 DF5327", "'Tw Cen MT', 'Century Gothic', Arial, sans-serif"),
  T("slipstream", "Slipstream", "4E67C8 5ECCF3 A7EA52 5DCEAF FF8021 F14124", "'Trebuchet MS', Arial, sans-serif"),
  T("aspect", "Aspect", "F07F09 9F2936 1B587C 4E8542 604878 C19859", "Verdana, Arial, sans-serif"),
  ...(Object.entries(STYLES) as [HouseStyle, Style][]).map(([id, st]) =>
    T(`house-${id}`, st.name.replace(" style", ""), st.palette.slice(0, 6).map((h) => h.slice(1).toUpperCase()).join(" "), "Arial, 'Helvetica Neue', sans-serif", "Bank house")),
];

// Change Colors: colourful orderings and monochromatic ramps built from the theme's accents.
export type ExcelColorMode = "colorful1" | "colorful2" | "colorful3" | "colorful4" | `mono${1 | 2 | 3 | 4 | 5 | 6 | 7}`;
export const EXCEL_COLOR_MODES: { id: ExcelColorMode; name: string }[] = [
  { id: "colorful1", name: "Colorful Palette 1" }, { id: "colorful2", name: "Colorful Palette 2" },
  { id: "colorful3", name: "Colorful Palette 3" }, { id: "colorful4", name: "Colorful Palette 4" },
  { id: "mono1", name: "Monochromatic · Accent 1" }, { id: "mono2", name: "Monochromatic · Accent 2" }, { id: "mono3", name: "Monochromatic · Accent 3" },
  { id: "mono4", name: "Monochromatic · Accent 4" }, { id: "mono5", name: "Monochromatic · Accent 5" }, { id: "mono6", name: "Monochromatic · Accent 6" },
  { id: "mono7", name: "Monochromatic · Gray" },
];
const mix = (hex: string, to: number, f: number) => {
  const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * f));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
};
export function excelPalette(theme: ExcelTheme, mode: ExcelColorMode): string[] {
  const a = theme.accents;
  if (mode === "colorful2") return [a[1], a[2], a[3], a[4], a[5], a[0], ...a.slice(1).map((h) => mix(h, 0, 0.4))];
  if (mode === "colorful3") return [a[2], a[3], a[4], a[5], a[0], a[1], ...a.map((h) => mix(h, 0, 0.4))];
  if (mode === "colorful4") return [a[3], a[4], a[5], a[0], a[1], a[2], ...a.map((h) => mix(h, 255, 0.4))];
  if (mode.startsWith("mono")) {
    const k = +mode.slice(4), base = k === 7 ? "#7F7F7F" : a[k - 1];
    return [base, mix(base, 0, 0.35), mix(base, 255, 0.35), mix(base, 0, 0.6), mix(base, 255, 0.6), mix(base, 0, 0.15), mix(base, 255, 0.15), mix(base, 0, 0.75)];
  }
  return [...a, ...a.map((h) => mix(h, 0, 0.4))];
}

// Chart Styles gallery.
export interface ExcelLook {
  id: number; name: string;
  bg: string; plotBg: string; text: string; axis: string; border: string;
  grid: "none" | "major" | "majorMinor" | "dashed"; gridColor: string;
  lineW: number; markers: "none" | "solid" | "hollow"; labels: "none" | "last" | "all"; hideY: boolean;
  titleSize: number; titleWeight: 400 | 700; titleAlign: "center" | "left"; gap: string; radius: number; shadow: boolean; areaOpacity: number;
}
const L = (id: number, name: string, o: Partial<ExcelLook>): ExcelLook => ({
  id, name, bg: "#FFFFFF", plotBg: "transparent", text: "#595959", axis: "#BFBFBF", border: "#D9D9D9",
  grid: "major", gridColor: "#D9D9D9", lineW: 3, markers: "none", labels: "none", hideY: false,
  titleSize: 18.5, titleWeight: 400, titleAlign: "center", gap: "45%", radius: 0, shadow: false, areaOpacity: 0.85, ...o,
});
export const EXCEL_LOOKS: ExcelLook[] = [
  L(1, "Style 1 · Default", {}),
  L(2, "Style 2 · Data labels, no axis", { grid: "none", labels: "all", hideY: true, gap: "60%" }),
  L(3, "Style 3 · Bold lines", { lineW: 4.5, grid: "dashed", gap: "30%" }),
  L(4, "Style 4 · Markers", { lineW: 2, markers: "solid", gridColor: "#E7E7E7" }),
  L(5, "Style 5 · Shaded plot", { plotBg: "#F2F2F2", gridColor: "#FFFFFF", lineW: 2.5 }),
  L(6, "Style 6 · Fine grid", { grid: "majorMinor", lineW: 1.75, gridColor: "#D9D9D9" }),
  L(7, "Style 7 · Hollow markers", { lineW: 2.25, markers: "hollow", grid: "dashed", gridColor: "#BFBFBF" }),
  L(8, "Style 8 · Dark", { bg: "#262626", text: "#D9D9D9", axis: "#595959", border: "#262626", gridColor: "#404040" }),
  L(9, "Style 9 · Midnight", { bg: "#1F2A44", text: "#E7ECF5", axis: "#5A6782", border: "#1F2A44", gridColor: "#33405E", lineW: 2.5 }),
  L(10, "Style 10 · Card", { radius: 10, shadow: true, border: "#E5E5E5", titleWeight: 700, titleSize: 17, titleAlign: "left", grid: "dashed", gridColor: "#E5E5E5" }),
  L(11, "Style 11 · Minimal", { grid: "none", axis: "#7F7F7F", labels: "last", border: "#FFFFFF", lineW: 2.25 }),
  L(12, "Style 12 · Report", { titleWeight: 700, titleSize: 15, titleAlign: "left", text: "#262626", gridColor: "#E5E5E5", border: "#FFFFFF", lineW: 2, labels: "last", gap: "35%" }),
  L(13, "Style 13 · Soft fill", { plotBg: "#F7F9FC", gridColor: "#E3E8F0", areaOpacity: 0.45, lineW: 2.5, radius: 6 }),
  L(14, "Style 14 · Blueprint", { bg: "#0B3D91", text: "#DCE6FA", axis: "#6F8FD0", border: "#0B3D91", gridColor: "#2457B0", grid: "majorMinor", lineW: 2.25 }),
];

// ── Number & date formatting shared by every renderer ────────────────────────

const trim = (x: string) => (x.includes(".") ? x.replace(/\.?0+$/, "") : x);

export function fmtValue(v: number, unit: string): string {
  if (!isFinite(v)) return "–";
  if (v === 0) return unit === "%" ? "0%" : unit.startsWith("$") ? "$0" : "0";
  const a = Math.abs(v);
  if (unit === "%" || unit === "pp") return `${trim(v.toFixed(a < 10 ? 1 : 0))}${unit === "%" ? "%" : "pp"}`;
  if (unit === "ratio") return trim(v.toFixed(a < 10 ? 2 : 1));
  const s = a >= 1e9 ? `${trim((v / 1e9).toFixed(1))}bn` : a >= 1e6 ? `${trim((v / 1e6).toFixed(1))}m` : a >= 1e4 ? `${(v / 1e3).toFixed(0)}k` : a >= 100 ? v.toFixed(0) : trim(v.toFixed(a < 10 ? 2 : 1));
  return unit.startsWith("$") ? `$${s}` : s;
}

export function timeTicks(min: number, max: number): { ticks: number[]; fmt: (t: number) => string } {
  const span = (max - min) / 86_400_000;
  const d0 = new Date(min);
  const ticks: number[] = [];
  const mon = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
  const yy = (t: number) => `'${String(new Date(t).getUTCFullYear()).slice(2)}`;
  if (span > 365 * 6) {
    const step = span > 365 * 25 ? 5 : span > 365 * 12 ? 2 : 1;
    for (let y = Math.ceil(d0.getUTCFullYear() / step) * step; ; y += step) { const t = Date.UTC(y, 0, 1); if (t > max) break; if (t >= min) ticks.push(t); }
    return { ticks, fmt: (t) => String(new Date(t).getUTCFullYear()) };
  }
  const stepM = span > 365 * 3 ? 6 : span > 365 * 1.5 ? 3 : span > 200 ? 2 : 1;
  for (let m = 0; ; m += 1) {
    const t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + m, 1);
    if (t > max) break;
    if (t >= min && new Date(t).getUTCMonth() % stepM === 0) ticks.push(t);
  }
  return { ticks, fmt: (t) => `${mon(t)}${yy(t)}` };
}
