import "server-only";
import { REPORT_CSS } from "@ft/core";

/**
 * The report shown inside a chat (MCP Apps, R11-05). The chat runs this page in a sealed frame with no
 * network access; the drawn report arrives with the tool's result, in `_meta`, so the AI's own reading of
 * the result stays short. The only script here is the one below: a report has none (core draws and escapes it).
 */
export const REPORT_VIEW_URI = "ui://finance-tracker/report.html";
export const VIEW_MIME = "text/html;profile=mcp-app";
export const REPORT_HTML = "finance-tracker/report";
export const REPORT_LINK = "finance-tracker/link";
/** Both forms in use: the current one and the one older chats read. */
export const VIEW_META = { ui: { resourceUri: REPORT_VIEW_URI }, "ui/resourceUri": REPORT_VIEW_URI };

const SCRIPT = `
(function () {
  var host = window.parent, last = 0, waiting = {}, root = document.getElementById("report"), open = document.getElementById("open"), link = null, size = "";
  function post(m) { m.jsonrpc = "2.0"; host.postMessage(m, "*"); }
  function ask(method, params, done) { last += 1; waiting[last] = done; post({ id: last, method: method, params: params }); }
  function theme(c) {
    var t = (c && c.theme) || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", t === "dark" ? "dark" : "light");
  }
  function measure() {
    var h = Math.ceil(document.body.getBoundingClientRect().height), w = Math.ceil(document.documentElement.clientWidth), now = w + "x" + h;
    if (now === size) return;
    size = now;
    post({ method: "ui/notifications/size-changed", params: { width: w, height: h } });
  }
  function show(result) {
    var meta = (result && result._meta) || {}, html = meta["${REPORT_HTML}"];
    link = meta["${REPORT_LINK}"] || null;
    if (typeof html === "string") root.innerHTML = html;
    else root.textContent = result && result.isError ? "The report could not be made. The chat says why." : "Open the report in Finance Tracker to see it.";
    open.hidden = !link;
    measure();
  }
  open.addEventListener("click", function () { if (link) ask("ui/open-link", { url: link }, function () {}); });
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== host || !m || m.jsonrpc !== "2.0") return;
    if (m.method === undefined) { var done = waiting[m.id]; delete waiting[m.id]; if (done) done(m.result); return; }
    if (m.method === "ui/notifications/tool-result") show(m.params);
    else if (m.method === "ui/notifications/tool-cancelled") root.textContent = "Stopped.";
    else if (m.method === "ui/notifications/host-context-changed") { if (m.params && m.params.theme) theme(m.params); }
    else if (m.id !== undefined) post(m.method === "ui/resource-teardown" || m.method === "ping" ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601, message: "Not supported" } });
  });
  theme(null);
  ask("ui/initialize", { protocolVersion: "2026-01-26", appInfo: { name: "finance-tracker-report", version: "1.0.0" }, appCapabilities: {} }, function (r) {
    theme(r && r.hostContext);
    post({ method: "ui/notifications/initialized" });
    measure();
  });
  new ResizeObserver(measure).observe(document.body);
})();`;

export const REPORT_VIEW = `<!doctype html>
<html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Finance Tracker report</title>
<style>html,body{margin:0;background:transparent}
.wait{font:14px system-ui,sans-serif;color:#777;padding:16px}
#open{font:500 13px system-ui,sans-serif;margin:8px 0 2px;padding:8px 12px;border-radius:8px;border:1px solid #c2c2c2;background:#fff;color:#191919;cursor:pointer}
[data-theme="dark"] #open{border-color:#474747;background:#191919;color:#efefef}#open:focus-visible{outline:2px solid #257de0;outline-offset:2px}
${REPORT_CSS}</style></head>
<body><main id="report"><p class="wait" role="status">Making the report…</p></main><button id="open" type="button" hidden>Open in Finance Tracker</button>
<script>${SCRIPT}</script></body></html>`;
