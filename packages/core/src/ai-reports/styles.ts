/**
 * The report's own look (R11), used in the app, in a chat view and in downloads. Chart colours are a
 * palette checked for colour blindness in this order, light and dark; text always uses the ink colours.
 * Everything is scoped under `.ftr`. Dark applies inside `.dark` or `[data-theme="dark"]`.
 */
export const REPORT_CSS = `
.ftr{color-scheme:light;--s:#fff;--p:#f9f9f9;--ink:#191919;--ink2:#5f5f5f;--grid:#e7e7e7;--axis:#c2c2c2;--c1:#257de0;--c2:#f47230;--c3:#00b894;--c4:#f2a600;--c5:#ee7fac;--c6:#008a17;--rest:#a8a8a8;--more:#ec4647;--less:#257de0;--q0:#f2f2f2;--q1:#cce3fd;--q2:#b6d5f8;--q3:#9dc8f7;--q4:#84b9f3;--q5:#6aabf1;--qi:#191919;--good:#006c10;--bad:#b3261e;--ai:#f4f1fd;--aib:#6a4ce2;
container-type:inline-size;background:var(--s);color:var(--ink);font:400 14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;border:1px solid var(--grid);border-radius:12px;padding:20px;overflow-wrap:anywhere}
.dark .ftr,[data-theme="dark"] .ftr{color-scheme:dark;--s:#191919;--p:#222;--ink:#efefef;--ink2:#a6a6a6;--grid:#303030;--axis:#474747;--c1:#338ced;--c2:#e76624;--c3:#00a888;--c4:#d28e05;--c5:#e24d8b;--c6:#0aac23;--rest:#7a7a7a;--more:#eb6263;--less:#338ced;--q0:#262626;--q1:#0e3d7e;--q2:#0f4a96;--q3:#1757ac;--q4:#1a5eb5;--q5:#1b64be;--qi:#fff;--good:#53c556;--bad:#ff8a80;--ai:#25213a;--aib:#9887ef}
.ftr *{box-sizing:border-box}
.ftr h2{font-size:22px;line-height:1.25;font-weight:650;margin:0}
.ftr h3{font-size:15px;font-weight:600;margin:0}
.ftr p{margin:0}
.ftr .sub{color:var(--ink2);margin-top:4px}
.ftr .grid{display:grid;grid-template-columns:minmax(0,1fr);gap:28px 24px;margin-top:20px}
.ftr .b{min-width:0}
.ftr .when{color:var(--ink2);font-size:12px;margin:2px 0 12px}
.ftr .none{color:var(--ink2);padding:12px 0}
.ftr .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:12px}
.ftr .tile{background:var(--p);border-radius:10px;padding:14px}
.ftr .tile dt{color:var(--ink2);font-size:13px}
.ftr .tile dd{margin:2px 0 0}
.ftr .tile .v{font-size:22px;font-weight:650;line-height:1.3}
.ftr .d{font-size:12px;color:var(--ink2)}
.ftr .d b{font-weight:600}
.ftr .up-good{color:var(--good)}.ftr .up-bad{color:var(--bad)}
.ftr .key{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12px;color:var(--ink2);list-style:none;margin:0 0 10px;padding:0}
.ftr .key i,.ftr .sw{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px;flex:none}
.ftr .key i.l{height:3px;width:14px;border-radius:2px;vertical-align:3px}
.ftr .plot{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:8px;font-size:11px;color:var(--ink2);font-variant-numeric:tabular-nums}
.ftr .ys{position:relative;height:200px;min-width:36px}
.ftr .ys span{position:absolute;right:0;transform:translateY(50%);white-space:nowrap}
.ftr .ys .w{visibility:hidden;position:static;display:block;height:0;transform:none}
.ftr .area{position:relative;height:200px}
.ftr .area hr{position:absolute;left:0;right:0;margin:0;border:0;border-top:1px solid var(--grid)}
.ftr .area hr.zero{border-color:var(--axis)}
.ftr .area svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.ftr .area polyline{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.ftr .cols{position:absolute;inset:0;display:flex}
.ftr .later{flex:1 1 0;min-width:0}
.ftr .col{position:relative;flex:1 1 0;min-width:0;outline-offset:-2px}
.ftr .col:hover,.ftr .col:focus-visible{background:color-mix(in srgb,var(--ink) 6%,transparent)}
.ftr .bars{position:absolute;inset:0;display:flex;justify-content:center;gap:2px;padding:0 12%}
.ftr .bars span{position:relative;flex:0 1 24px;min-width:0}
.ftr .bars i{position:absolute;left:0;right:0;border-radius:4px 4px 0 0}
.ftr .bars i.neg{border-radius:0 0 4px 4px}
.ftr .dot{position:absolute;left:50%;width:8px;height:8px;margin:0 0 -4px -4px;border-radius:50%;box-shadow:0 0 0 2px var(--s)}
.ftr .tip{display:none;position:absolute;z-index:2;bottom:calc(100% - 28px);left:50%;transform:translateX(-50%);background:var(--ink);color:var(--s);padding:8px 10px;border-radius:8px;font-size:12px;white-space:nowrap;pointer-events:none}
.ftr .tip b{display:block}
.ftr .col:hover .tip,.ftr .col:focus-visible .tip{display:block}
.ftr .col.first .tip{left:0;transform:none}.ftr .col.last .tip{left:auto;right:0;transform:none}
.ftr .xs{grid-column:2;display:flex;margin-top:6px}
.ftr .xs span{flex:1 1 0;min-width:0;text-align:center;white-space:nowrap;overflow:visible}
.ftr .seg{display:flex;gap:2px;height:10px;margin:2px 0 12px}
.ftr .seg i{display:block;min-width:2px;border-radius:2px}
.ftr .seg i:first-child{border-radius:5px 2px 2px 5px}.ftr .seg i:last-child{border-radius:2px 5px 5px 2px}
.ftr .rows{list-style:none;margin:0;padding:0}
.ftr .rows>li{border-top:1px solid var(--grid)}.ftr .rows>li:first-child{border-top:0}
.ftr .row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;padding:8px 0;align-items:baseline}
.ftr .row .n{min-width:0}
.ftr .row .a{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.ftr .row .a small{color:var(--ink2);margin-left:8px;display:inline-block;min-width:44px;font-size:12px}
.ftr .row .n small{color:var(--ink2);font-size:12px}
.ftr .track{grid-column:1/-1;height:6px}
.ftr .track i{display:block;height:6px;border-radius:0 4px 4px 0;min-width:2px}
.ftr details>summary{cursor:pointer;list-style-position:inside}
.ftr .rows details>summary{list-style:none}
.ftr .rows details>summary::-webkit-details-marker{display:none}
.ftr .rows summary .n::after{content:"\\25B8";color:var(--ink2);margin-left:6px;font-size:11px}
.ftr .rows details[open]>summary .n::after{content:"\\25BE"}
.ftr .rows summary:hover .n{text-decoration:underline}
.ftr .kids{list-style:none;margin:0 0 8px;padding:4px 12px;background:var(--p);border-radius:8px}
.ftr .kids .row{padding:4px 0}
.ftr .chg{display:grid;grid-template-columns:1fr 1fr;grid-column:1/-1;height:6px;background:linear-gradient(var(--axis),var(--axis)) center/1px 100% no-repeat}
.ftr .chg i{display:block;height:6px;min-width:2px}
.ftr .chg .l{justify-self:end;border-radius:4px 0 0 4px}.ftr .chg .r{grid-column:2;border-radius:0 4px 4px 0}
.ftr .cals{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:16px}
.ftr .cals{max-width:900px}.ftr .cals.one{grid-template-columns:minmax(0,420px)}
.ftr .cal h4{font-size:12px;font-weight:600;margin:0 0 4px}
.ftr .cal .g{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;font-size:10px}
.ftr .cal .g span{aspect-ratio:1;display:grid;place-items:center;border-radius:4px;background:var(--q0);color:var(--ink2)}
.ftr .cal .g .h{background:none;aspect-ratio:auto}
.ftr .cal .g .out{visibility:hidden}
.ftr .cal .g .q1,.ftr .cal .g .q2,.ftr .cal .g .q3,.ftr .cal .g .q4,.ftr .cal .g .q5,.ftr .scale i{color:var(--qi)}
.ftr .q1{background:var(--q1)!important}.ftr .q2{background:var(--q2)!important}.ftr .q3{background:var(--q3)!important}.ftr .q4{background:var(--q4)!important}.ftr .q5{background:var(--q5)!important}
.ftr .scale{display:flex;align-items:center;gap:2px;font-size:12px;color:var(--ink2);margin-top:10px}
.ftr .scale i{width:18px;height:10px;border-radius:2px;background:var(--q0)}
.ftr .scale span{margin:0 6px}
.ftr .x{overflow-x:auto}
.ftr table{border-collapse:collapse;width:100%;font-size:12px;font-variant-numeric:tabular-nums}
.ftr th,.ftr td{padding:6px 8px;text-align:right;white-space:nowrap;border-top:1px solid var(--grid)}
.ftr th:first-child{text-align:left;font-weight:500}
.ftr thead th{border-top:0;color:var(--ink2);font-weight:500}
.ftr tfoot th,.ftr tfoot td{font-weight:600}
.ftr .mx td{border:2px solid var(--s);border-radius:6px}
.ftr .mx td[class]{color:var(--qi)}
.ftr .tbl{margin-top:10px;font-size:12px}
.ftr .tbl>summary{color:var(--ink2)}
.ftr .note{background:var(--ai);border-left:3px solid var(--aib);border-radius:0 10px 10px 0;padding:12px 16px}
.ftr .note .by{font-size:12px;color:var(--ink2);margin-bottom:4px}
.ftr .note h3{margin-bottom:4px}
.ftr .note p+p{margin-top:8px}
.ftr footer{margin-top:24px;padding-top:12px;border-top:1px solid var(--grid);font-size:12px;color:var(--ink2)}
.ftr :focus-visible{outline:2px solid var(--c1);outline-offset:2px}
.ftr .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@container (min-width:720px){.ftr .grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ftr .b.full{grid-column:1/-1}}
@container (max-width:460px){.ftr .xs .odd{visibility:hidden}}
@media (forced-colors:active){.ftr i{forced-color-adjust:none}}
@media print{.ftr{border:0;padding:0}.ftr .b{break-inside:avoid}.ftr .tbl{display:none}}
`.trim();
