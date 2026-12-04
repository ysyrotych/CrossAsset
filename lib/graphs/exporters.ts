// Client-side exports — zero tokens, run only when the user clicks.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import * as XLSX from "xlsx";
import { EXCEL, STYLES } from "./styles";
import type { BuiltChart, Commentary, FlowSpec, HouseStyle } from "./types";
import type { ExcelType } from "@/components/graphs/ExcelChart";

const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "").slice(0, 60) || "chart";

function download(data: Blob | string, name: string) {
  const url = typeof data === "string" ? data : URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  if (typeof data !== "string") setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function exportPNG(node: HTMLElement, name: string) {
  const { toPng } = await import("html-to-image");
  const url = await toPng(node, { pixelRatio: 3, backgroundColor: "#ffffff", cacheBust: true });
  download(url, `${slug(name)}.png`);
}

export async function copyPNG(node: HTMLElement) {
  const { toBlob } = await import("html-to-image");
  const blob = await toBlob(node, { pixelRatio: 3, backgroundColor: "#ffffff" });
  if (blob) await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

export async function exportSVG(node: HTMLElement, name: string) {
  const { toSvg } = await import("html-to-image");
  download(await toSvg(node, { backgroundColor: "#ffffff" }), `${slug(name)}.svg`);
}

const xHeader = (b: BuiltChart) => (b.xKind === "offset" ? "Days from event" : b.xKind === "season" ? "Day of year" : "Date");
const xCell = (b: BuiltChart, t: number) => (b.xKind && b.xKind !== "time" ? String(t) : new Date(t).toISOString().slice(0, 10));

function visible(built: BuiltChart) {
  const hidden = new Set(built.config.series.filter((s) => s.hidden).map((s) => s.id));
  return built.series.filter((s) => !hidden.has(s.id) && s.points.length);
}

export function exportCSV(built: BuiltChart, name: string) {
  const vs = visible(built);
  const lines = [[xHeader(built), ...vs.map((s) => `"${s.label} (${s.unit})"`)].join(",")];
  for (const r of built.rows) lines.push([xCell(built, r.t as number), ...vs.map((s) => r[s.id] ?? "")].join(","));
  download(new Blob([lines.join("\n")], { type: "text/csv" }), `${slug(name)}.csv`);
}

// ── Excel: data + notes + a NATIVE Excel chart wired to the data ─────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colL = (i: number) => { let s = ""; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

export interface XlLook { bg: string; text: string; gridColor: string; grid: "none" | "major" | "majorMinor" | "dashed"; lineW: number; markers: "none" | "solid" | "hollow"; labels: "none" | "last" | "all" }
const H = (c: string) => c.replace("#", "").toUpperCase();

function chartXml(title: string, type: ExcelType, cols: { name: string; col: string; axis: "left" | "right" }[], n: number, colors: string[], timeAxis = true, look?: XlLook, lim: { l?: [number | null | undefined, number | null | undefined]; r?: [number | null | undefined, number | null | undefined] } = {}) {
  const last = n + 1;
  const LK: XlLook = look ?? { bg: "#FFFFFF", text: "#595959", gridColor: "#D9D9D9", grid: "major", lineW: 3, markers: "none", labels: "none" };
  const TXT = H(LK.text), BG = H(LK.bg), GRID = H(LK.gridColor);
  const markersOn = type === "line_markers" || LK.markers !== "none";
  const cat = `<c:cat><c:numRef><c:f>Data!$A$2:$A$${last}</c:f></c:numRef></c:cat>`;
  const val = (c: string) => `<c:val><c:numRef><c:f>Data!$${c}$2:$${c}$${last}</c:f></c:numRef></c:val>`;
  const tx = (c: string) => `<c:tx><c:strRef><c:f>Data!$${c}$1</c:f></c:strRef></c:tx>`;
  const ln = (hex: string) => `<c:spPr><a:ln w="${Math.round(LK.lineW * 9525)}" cap="rnd"><a:solidFill><a:srgbClr val="${hex}"/></a:solidFill><a:round/></a:ln></c:spPr>`;
  const fill = (hex: string) => `<c:spPr><a:solidFill><a:srgbClr val="${hex}"/></a:solidFill></c:spPr>`;
  const hexOf = (i: number) => colors[i % colors.length].replace("#", "");
  const lineSer = (c: { col: string }, i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(c.col)}${ln(hexOf(i))}${markersOn ? `<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:srgbClr val="${LK.markers === "hollow" ? BG : hexOf(i)}"/></a:solidFill><a:ln w="15875"><a:solidFill><a:srgbClr val="${hexOf(i)}"/></a:solidFill></a:ln></c:spPr></c:marker>` : `<c:marker><c:symbol val="none"/></c:marker>`}${dLbls}${cat}${val(c.col)}<c:smooth val="0"/></c:ser>`;
  const barSer = (c: { col: string }, i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(c.col)}${fill(hexOf(i))}<c:invertIfNegative val="0"/>${dLbls}${cat}${val(c.col)}</c:ser>`;
  const areaSer = (c: { col: string }, i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(c.col)}${fill(hexOf(i))}${cat}${val(c.col)}</c:ser>`;
  const gl = (tag: string, w: number) => `<c:${tag}><c:spPr><a:ln w="${w}"><a:solidFill><a:srgbClr val="${GRID}"/></a:solidFill>${LK.grid === "dashed" ? `<a:prstDash val="dash"/>` : ""}</a:ln></c:spPr></c:${tag}>`;
  const grid = LK.grid === "none" ? "" : gl("majorGridlines", 9525) + (LK.grid === "majorMinor" ? gl("minorGridlines", 6350) : "");
  const txPr = `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="${TXT}"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const dLbls = LK.labels === "all" ? `<c:dLbls>${txPr}<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>` : "";
  const dateAx = (id: number, cross: number, del = 0) => !timeAxis
    ? `<c:catAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${del}"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:ln></c:spPr>${txPr}<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:tickLblSkip val="${Math.max(1, Math.round(n / 8))}"/><c:noMultiLvlLbl val="0"/></c:catAx>`
    : `<c:dateAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${del}"/><c:axPos val="b"/><c:numFmt formatCode="mmm-yy" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:ln></c:spPr>${txPr}<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblOffset val="100"/><c:baseTimeUnit val="days"/></c:dateAx>`;
  const scal = (id: number) => { const [lo, hi] = (id === 444 ? lim.r : id === 222 ? lim.l : undefined) ?? []; return `<c:scaling><c:orientation val="minMax"/>${hi != null ? `<c:max val="${hi}"/>` : ""}${lo != null ? `<c:min val="${lo}"/>` : ""}</c:scaling>`; };
  const valAx = (id: number, cross: number, pos: "l" | "r" | "b", withGrid: boolean, crosses = "autoZero") => `<c:valAx><c:axId val="${id}"/>${scal(id)}<c:delete val="0"/><c:axPos val="${pos}"/>${withGrid ? grid : ""}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txPr}<c:crossAx val="${cross}"/><c:crosses val="${crosses}"/><c:crossBetween val="between"/></c:valAx>`;

  let plot = "";
  if (type === "scatter" && cols.length >= 2) {
    const [x, y] = cols;
    plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/>${tx(y.col)}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/>${fill(hexOf(0))}</c:marker><c:xVal><c:numRef><c:f>Data!$${x.col}$2:$${x.col}$${last}</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>Data!$${y.col}$2:$${y.col}$${last}</c:f></c:numRef></c:yVal><c:smooth val="0"/></c:ser><c:axId val="111"/><c:axId val="222"/></c:scatterChart>${valAx(111, 222, "b", false)}${valAx(222, 111, "l", true)}`;
  } else if (type === "combo") {
    const left = cols.filter((c) => c.axis === "left"), right = cols.filter((c) => c.axis === "right");
    const bars = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${left.map((c, i) => barSer(c, i)).join("")}<c:gapWidth val="219"/><c:overlap val="-27"/><c:axId val="111"/><c:axId val="222"/></c:barChart>`;
    const lines = right.length ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${right.map((c, i) => lineSer(c, i + left.length)).join("")}<c:marker val="1"/><c:axId val="333"/><c:axId val="444"/></c:lineChart>` : "";
    plot = bars + lines + dateAx(111, 222) + valAx(222, 111, "l", true) + (right.length ? dateAx(333, 444, 1) + valAx(444, 333, "r", false, "max") : "");
  } else if (type === "column" || type === "stacked" || type === "stacked100" || type === "bar") {
    const grouping = type === "stacked" ? "stacked" : type === "stacked100" ? "percentStacked" : "clustered";
    const stk = type === "stacked" || type === "stacked100";
    plot = `<c:barChart><c:barDir val="${type === "bar" ? "bar" : "col"}"/><c:grouping val="${grouping}"/><c:varyColors val="0"/>${cols.map((c, i) => barSer(c, i)).join("")}<c:gapWidth val="${stk ? 150 : 219}"/><c:overlap val="${stk ? 100 : -27}"/><c:axId val="111"/><c:axId val="222"/></c:barChart>${type === "bar" ? dateAx(111, 222).replace('<c:axPos val="b"/>', '<c:axPos val="l"/>') + valAx(222, 111, "b", true) : dateAx(111, 222) + valAx(222, 111, "l", true)}`;
  } else if (type === "area" || type === "stacked_area") {
    plot = `<c:areaChart><c:grouping val="${type === "stacked_area" ? "stacked" : "standard"}"/><c:varyColors val="0"/>${cols.map((c, i) => areaSer(c, i)).join("")}<c:axId val="111"/><c:axId val="222"/></c:areaChart>${dateAx(111, 222)}${valAx(222, 111, "l", true)}`;
  } else {
    const left = cols.filter((c) => c.axis === "left"), right = cols.filter((c) => c.axis === "right");
    const main = left.length ? left : cols;
    plot = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${main.map((c, i) => lineSer(c, i)).join("")}<c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart>`;
    if (left.length && right.length) plot += `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${right.map((c, i) => lineSer(c, i + left.length)).join("")}<c:marker val="1"/><c:axId val="333"/><c:axId val="444"/></c:lineChart>`;
    plot += dateAx(111, 222) + valAx(222, 111, "l", true);
    if (left.length && right.length) plot += dateAx(333, 444, 1) + valAx(444, 333, "r", false, "max");
  }
  const titleXml = title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1400" b="0"><a:solidFill><a:srgbClr val="${TXT}"/></a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="1400" b="0"><a:solidFill><a:srgbClr val="${TXT}"/></a:solidFill></a:rPr><a:t>${esc(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` : `<c:autoTitleDeleted val="1"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${titleXml}<c:plotArea><c:layout/>${plot}</c:plotArea>${type === "scatter" ? "" : `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${txPr}</c:legend>`}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="${BG}"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`;
}

const DRAWING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>13</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>27</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`;
const REL = (target: string, type: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`;

export function buildWorkbook(built: BuiltChart, opts: { title: string; type: ExcelType; commentary?: Commentary | null; nativeChart: boolean; colors?: string[]; look?: XlLook }): Uint8Array {
  const vs = visible(built);
  const wb = XLSX.utils.book_new();
  const timeX = !built.xKind || built.xKind === "time";
  const header = [xHeader(built), ...vs.map((s) => s.label)];
  const rows = built.rows.map((r) => [timeX ? (r.t as number) / 864e5 + 25569 : (r.t as number), ...vs.map((s) => (r[s.id] as number | null) ?? null)]);
  const data = XLSX.utils.aoa_to_sheet([header, ...rows]);
  if (timeX) for (let i = 0; i < rows.length; i++) { const c = data[`A${i + 2}`]; if (c) c.z = "yyyy-mm-dd"; }
  for (let j = 0; j < vs.length; j++) for (let i = 0; i < rows.length; i++) { const c = data[`${colL(j + 1)}${i + 2}`]; if (c) c.z = "#,##0.00"; }
  data["!cols"] = [{ wch: 12 }, ...vs.map((s) => ({ wch: Math.max(12, s.label.length + 2) }))];
  data["!freeze"] = { xSplit: 1, ySplit: 1 } as never;

  const notes: (string | number)[][] = [
    ["Title", opts.title], ["Subtitle", built.subtitle], [built.sourceLine.split(".")[0], ""], [],
    ["Series", "Source", "Code", "Unit", "Currency", "Axis"],
    ...vs.map((s) => [s.label, s.derived ? "Derived" : s.source, s.code, s.unit, s.currency ?? "", s.axis]), [],
    ["Facts (computed)", ""], ...built.facts.map((f) => [f.id, f.text]),
  ];
  if (opts.commentary) notes.push([], ["Takeaways", ""], ...opts.commentary.bullets.map((b) => ["•", b.text]));
  const notesWs = XLSX.utils.aoa_to_sheet(notes);
  notesWs["!cols"] = [{ wch: 26 }, { wch: 110 }];

  const chartWs = XLSX.utils.aoa_to_sheet([[opts.title], [built.subtitle], [built.sourceLine]]);
  chartWs["!cols"] = [{ wch: 3 }];
  XLSX.utils.book_append_sheet(wb, chartWs, "Chart");
  XLSX.utils.book_append_sheet(wb, data, "Data");
  XLSX.utils.book_append_sheet(wb, notesWs, "Notes");
  const out = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
  if (!opts.nativeChart || !vs.length || opts.type === "heatmap") return out;

  // Inject a native chart into the "Chart" sheet (SheetJS community edition cannot write charts itself).
  const files = unzipSync(out);
  const sheetPath = "xl/worksheets/sheet1.xml";
  let sheet = strFromU8(files[sheetPath]);
  if (!sheet.includes('xmlns:r="')) sheet = sheet.replace("<worksheet ", '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
  sheet = sheet.replace("</worksheet>", '<drawing r:id="rId1"/></worksheet>');
  files[sheetPath] = strToU8(sheet);
  files["xl/worksheets/_rels/sheet1.xml.rels"] = strToU8(REL("../drawings/drawing1.xml", "drawing"));
  files["xl/drawings/drawing1.xml"] = strToU8(DRAWING);
  files["xl/drawings/_rels/drawing1.xml.rels"] = strToU8(REL("../charts/chart1.xml", "chart"));
  const cols = vs.map((s, j) => ({ name: s.label, col: colL(j + 1), axis: s.axis }));
  files["xl/charts/chart1.xml"] = strToU8(chartXml(opts.title, opts.type, cols, rows.length, opts.colors ?? EXCEL.palette, !built.xKind || built.xKind === "time", opts.look,
    { l: [built.config.options.axisMin, built.config.options.axisMax], r: [built.config.options.axisMinR, built.config.options.axisMaxR] }));
  let ct = strFromU8(files["[Content_Types].xml"]);
  ct = ct.replace("</Types>", '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>');
  files["[Content_Types].xml"] = strToU8(ct);
  return zipSync(files);
}

export function exportXLSX(built: BuiltChart, opts: Parameters<typeof buildWorkbook>[1]) {
  const bytes = buildWorkbook(built, opts);
  download(new Blob([bytes.slice().buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${slug(opts.title)}.xlsx`);
}

// ── Python (matplotlib) reproduction in the chosen house style ───────────────

export function exportPython(built: BuiltChart, headline: string, styleId: HouseStyle) {
  const st = STYLES[styleId];
  const vs = visible(built);
  const csv = ["date," + vs.map((s) => s.id).join(","), ...built.rows.map((r) => [xCell(built, r.t as number), ...vs.map((s) => r[s.id] ?? "")].join(","))].join("\n");
  const series = vs.map((s, i) => `    ("${s.id}", ${JSON.stringify(s.label)}, "${s.axis}", "${st.palette[i % st.palette.length]}"),`).join("\n");
  const code = `# ${headline}
# ${built.subtitle}
# Generated by CrossAsset Graph Builder. Requires: pandas, matplotlib
import io
import pandas as pd
import matplotlib.pyplot as plt
import matplotlib.dates as mdates

DATA = """${csv}"""
SERIES = [
${series}
]

df = pd.read_csv(io.StringIO(DATA)${built.xKind && built.xKind !== "time" ? "" : ', parse_dates=["date"]'}).set_index("date")
plt.rcParams.update({"font.family": "Helvetica", "font.size": 10, "axes.spines.top": False, "axes.spines.right": False})
fig, ax = plt.subplots(figsize=(10, 5.2), dpi=150)
ax2 = ax.twinx() if any(a == "right" for _, _, a, _ in SERIES) else None
for col, label, axis, color in SERIES:
    target = ax2 if (axis == "right" and ax2 is not None) else ax
    target.plot(df.index, df[col], color=color, lw=2, label=label + (" (rhs)" if target is ax2 else ""))
    last = df[col].dropna()
    if len(last):
        target.annotate(f"{last.iloc[-1]:,.1f}", (last.index[-1], last.iloc[-1]), xytext=(6, 0), textcoords="offset points",
                        va="center", fontsize=9, color="white", fontweight="bold",
                        bbox=dict(boxstyle="round,pad=0.25", fc=color, ec="none"))
ax.grid(axis="y", color="${st.grid}", lw=0.8)
${built.xKind && built.xKind !== "time" ? `ax.set_xlabel("${built.xKind === "offset" ? "Days from event" : "Day of year"}", fontsize=9, color="${st.muted}")` : `ax.xaxis.set_major_formatter(mdates.DateFormatter("%Y" if (df.index[-1] - df.index[0]).days > 6 * 365 else "%b'%y"))`}
handles = ax.get_legend_handles_labels()
if ax2 is not None:
    h2 = ax2.get_legend_handles_labels(); handles = (handles[0] + h2[0], handles[1] + h2[1])
ax.legend(*handles, loc="upper left", frameon=False, ncol=min(4, len(SERIES)))
fig.text(0.01, 0.98, "${st.label} 1: ", color="${st.accent}", fontsize=13, fontweight="bold", va="top")
fig.text(0.095, 0.98, ${JSON.stringify(headline)}, color="${st.text}", fontsize=13, fontweight="bold", va="top")
fig.text(0.01, 0.935, ${JSON.stringify(built.subtitle)}, color="${st.muted}", fontsize=9.5, va="top")
fig.text(0.01, 0.01, ${JSON.stringify(built.sourceLine)}, color="${st.muted}", fontsize=8)
fig.subplots_adjust(top=0.84, bottom=0.1, left=0.07, right=0.93)
plt.savefig("${slug(headline)}.png", dpi=300, bbox_inches="tight")
plt.show()
`;
  download(new Blob([code], { type: "text/x-python" }), `${slug(headline)}.py`);
}

// Computed (quant-engine) exhibits: the result table and the Python that produced it.
function analysisTable(built: BuiltChart): (string | number | null)[][] {
  const a = built.analysis!;
  if (a.table?.columns.length) return [a.table.columns, ...a.table.rows];
  const head = [a.kind === "lines" ? (a.xLabel || "x") : "Category", ...a.series.flatMap((s) => [s.name, ...(s.lo ? [`${s.name} CI low`, `${s.name} CI high`] : []), ...(s.n ? [`${s.name} n`] : [])])];
  const keys = a.kind === "lines" ? a.x ?? [] : a.categories ?? [];
  return [head, ...keys.map((k, i) => [k, ...a.series.flatMap((s) => [s.values[i], ...(s.lo ? [s.lo[i] ?? null, s.hi?.[i] ?? null] : []), ...(s.n ? [s.n[i] ?? null] : [])])])];
}
export function exportAnalysisCSV(built: BuiltChart, name: string) {
  const q = (v: string | number | null) => (v == null ? "" : typeof v === "number" ? String(v) : `"${v.replace(/"/g, '""')}"`);
  download(new Blob([analysisTable(built).map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" }), `${slug(name)}.csv`);
}
export function exportAnalysisXLSX(built: BuiltChart, name: string) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(analysisTable(built)), "Results");
  const a = built.analysis!;
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Headline", a.headline], ["Subtitle", a.subtitle], ["Method", a.method], ["Task", a.task], ["Series", a.refs.join(", ")], [], ["Facts", ""], ...built.facts.map((f) => [f.id, f.text])]), "Notes");
  const bytes = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
  download(new Blob([bytes.slice().buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${slug(name)}.xlsx`);
}
export function exportAnalysisCode(built: BuiltChart, name: string) {
  const a = built.analysis!;
  const body = `# ${a.headline}\n# Task: ${a.task}\n# Series: ${a.refs.join(", ")}  (data.csv: date + one column per series)\n# Method: ${a.method}\n\n${(built.code ?? []).join("\n\n# ---\n\n")}\n`;
  download(new Blob([body], { type: "text/x-python" }), `${slug(name)}.py`);
}

export function exportFlowJSON(spec: FlowSpec) {
  download(new Blob([JSON.stringify(spec, null, 2)], { type: "application/json" }), `${slug(spec.title)}.json`);
}
