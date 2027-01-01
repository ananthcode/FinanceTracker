import type { JpegPage } from "@ft/core";

/**
 * Turns a drawn report into a picture or PDF pages, in the browser (R11, FR-012): the report's own HTML is
 * put in an SVG and painted on a canvas, always light and at desktop width. Nothing is loaded or uploaded.
 */
const WIDTH = 1040;
const MARGIN = 32;
const PAGE = WIDTH + 2 * MARGIN;
/** A4 proportions. */
const PAGE_HEIGHT = Math.floor((PAGE * 842) / 595);
const MAX_CANVAS = 16_000;
/** In a file nothing can be opened or hovered. */
const FILE_CSS = ".ftr{border:0;border-radius:0;padding:0;width:100%}.ftr .tbl,.ftr .tip,.ftr .sr{display:none}.ftr .rows summary .n::after{content:none}";

interface Painted {
  image: HTMLImageElement;
  height: number;
  /** Where one block row ends and the next begins, from the top of the report. */
  breaks: number[];
}

async function paint(html: string, css: string): Promise<Painted> {
  const box = document.createElement("div");
  // Outside `.dark`, so the file is light whatever the app's theme.
  const outside = document.createElement("div");
  outside.style.cssText = `position:absolute;left:-10000px;top:0;width:${WIDTH}px`;
  outside.setAttribute("aria-hidden", "true");
  const root = outside.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = css + FILE_CSS;
  box.innerHTML = html;
  root.append(style, box);
  document.body.append(outside);
  try {
    const top = box.getBoundingClientRect().top;
    const height = Math.ceil(box.getBoundingClientRect().height);
    const breaks = [...box.querySelectorAll(".grid > *, footer")].map((b) => Math.floor(b.getBoundingClientRect().top - top));
    const body = new XMLSerializer().serializeToString(box);
    const text = new XMLSerializer().serializeToString(style);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${text}${body}</div></foreignObject></svg>`;
    const image = new Image();
    image.width = WIDTH;
    image.height = height;
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    return { image, height, breaks: [...new Set(breaks)].sort((a, b) => a - b) };
  } finally {
    outside.remove();
  }
}

/** One canvas showing the report from `from` to `to`, on white. */
function canvasOf(p: Painted, from: number, to: number, height: number, scale: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PAGE * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("CANVAS_UNAVAILABLE");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.rect(0, MARGIN, PAGE, to - from);
  ctx.clip();
  ctx.drawImage(p.image, MARGIN, MARGIN - from, WIDTH, p.height);
  return canvas;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("CANVAS_EXPORT_FAILED"))), type, quality));

export async function reportPng(html: string, css: string): Promise<Blob> {
  const p = await paint(html, css);
  const height = p.height + 2 * MARGIN;
  return toBlob(canvasOf(p, 0, p.height, height, Math.min(2, MAX_CANVAS / height)), "image/png");
}

/** Where pages end: between blocks when one fits, otherwise wherever the page is full. */
export function pageCuts(height: number, breaks: readonly number[], room: number): [number, number][] {
  const pages: [number, number][] = [];
  let from = 0;
  while (from < height) {
    let to = from + room;
    if (to >= height) to = height;
    else to = breaks.filter((b) => b > from + room * 0.25 && b <= to).at(-1) ?? to;
    pages.push([from, to]);
    from = to;
  }
  return pages;
}

export async function reportPages(html: string, css: string): Promise<JpegPage[]> {
  const p = await paint(html, css);
  const pages: JpegPage[] = [];
  for (const [from, to] of pageCuts(p.height, p.breaks, PAGE_HEIGHT - 2 * MARGIN)) {
    const canvas = canvasOf(p, from, to, PAGE_HEIGHT, 2);
    pages.push({ jpeg: new Uint8Array(await (await toBlob(canvas, "image/jpeg", 0.92)).arrayBuffer()), widthPx: canvas.width, heightPx: canvas.height });
  }
  return pages;
}

export function reportFileName(title: string, extension: "png" | "pdf"): string {
  const name = title
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${name || "report"}.${extension}`;
}

/** The browser's own print window for just the report (its "Save as PDF" works everywhere). */
export function printReport(html: string, css: string, title: string): void {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.setAttribute("aria-hidden", "true");
  document.body.append(frame);
  const doc = frame.contentDocument!;
  doc.title = title;
  const style = doc.createElement("style");
  style.textContent = css + FILE_CSS;
  doc.head.append(style);
  doc.body.innerHTML = html;
  frame.contentWindow!.addEventListener("afterprint", () => frame.remove());
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
}
