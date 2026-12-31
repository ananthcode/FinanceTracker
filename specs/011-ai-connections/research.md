# Research: AI Connections & Visual Reports (R11)

Decisions for [plan.md](plan.md). Spec: [spec.md](spec.md) (clarified 2026-12-31).

## R11-01 Our own connection keys, not Supabase's OAuth server

**Decision**: the web app is its own small OAuth 2.1 authorization server (PKCE S256, public clients, dynamic registration) and
issues opaque keys. Only their SHA-256 hashes are stored. Access keys last 1 hour; refresh keys 90 days, replaced on every use.

**Why**: tested on 2026-12-31 against the local Supabase OAuth server (beta). Its token for an assistant is a full sign-in. With it,
`PUT /auth/v1/user` changed the user's **password** (200), `reset_my_data` ran, other sessions could be signed out, and every web
API route accepted it. Database rules cannot stop the first of these, because Supabase Auth does not use them. That breaks FR-004, FR-005
and SC-004. Our keys mean nothing to Supabase Auth or Storage, or to the web API.

**Alternatives**: Supabase's OAuth server with rules on `client_id` (password change remains); holding Supabase's token on our server
and giving out our own (needs both systems); a fixed personal key pasted into the assistant (no approval page, and Claude's custom
connections sign in with OAuth).

## R11-02 One gate in the database, closed by default

**Decision**: the MCP server calls the database with the public key plus the connection key in the `x-ft-assistant` header. PostgREST runs
`app.ai_gate()` before every request (`pgrst.db_pre_request`). With the header it checks the key, its connection and the user's status,
refuses any path not on a short list (`AI_NOT_ALLOWED`), then becomes that user (`authenticated`, own id) for that one request, so all
existing row rules apply. Without the header it does nothing.

**Fails closed**: if the gate is ever missing, the request stays anonymous, which can read nothing.

**Verified** 2026-12-31 locally: identity switches, only listed paths answer, a reset is refused, and without the key nothing is readable.

## R11-03 What the list allows

Reads: the user's own accounts, groups, categories, tags, payees, transactions, rates, plan, templates, attachment names, preferences and
saved reports. Calls: report readers, search, balances, `ai_touch`, `ai_report_save`, `ai_record`. Everything else, now and in later
modules, is refused until added here.

`ai_record` also needs "Allow recording" on that connection, takes only creating or editing transactions (at most 10 at a time), and
uses the same appliers as the app.

## R11-04 The MCP server

**Decision**: `mcp-handler` 2.x with `@modelcontextprotocol/server` 2.x at `/api/mcp` in the web app (stateless; both current and 2025-era
clients). Tools take names or ids and answer with exact amounts plus ready-to-show text. Ambiguous names return the matches.

## R11-05 The AI designs, the app calculates

**Decision**: a report is a small design (title, period, ordered blocks). Core computes every figure from database totals and draws HTML
with inline SVG, with no scripts and all text escaped. The same drawing serves the chat view, the saved page and the downloads.

- **In the chat**: an MCP App view (`ui://`), with no network access; it receives the drawn report with the tool result.
- **Elsewhere**: the tool result has the figures in words and the private link.
- **Saved**: `ai_reports` holds the design only; figures are calculated on opening.

**Alternatives**: letting the AI draw charts (figures and quality vary); a chart library (heavier, needs scripts in the chat view).

## R11-06 Downloads

**Decision**: the browser draws the report onto a canvas from SVG and saves a PNG, or a PDF through the R6 writer. If a browser refuses, the
page offers its print view.

## R11-07 Prompt injection

Text from records is returned as data. The damage a misled assistant could do is limited by R11-03: with recording off, nothing changes;
with it on, transactions can be added or edited, each named in the history and correctable by the user.
