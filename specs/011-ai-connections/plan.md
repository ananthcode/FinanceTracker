# Implementation Plan: AI Connections & Visual Reports

**Branch**: `011-ai-connections` | **Date**: 2026-12-31 | **Spec**: [spec.md](spec.md)

## Summary

An MCP server in the web app lets an AI assistant look up a user's figures, design visual reports and, if allowed, record transactions. The app issues
its own limited keys (R11-01), one database gate refuses everything not listed (R11-02), and core calculates and draws every report (R11-05).

## Technical Context

TypeScript, Next.js 16, Supabase (as R10). **New packages (web)**: `mcp-handler` 2.6.0, `@modelcontextprotocol/server` 2.6.0; for tests only
`@modelcontextprotocol/client`. No new service and no running cost. Limits: 3 s answers, 5 s reports with 20,000 transactions.

## Constitution Check

| # | Status | How |
|---|--------|-----|
| I Isolation | PASS | The gate becomes the key's user; row rules unchanged; closed by default |
| II Money | PASS | Paise as bigint in core; decimal text outward; the AI never supplies figures |
| III Audit | PASS | Connections and every change name the assistant |
| IV Offline-first | N/A | Server feature; saved reports are web only for now |
| V No real data | PASS | Demo household in tests |
| VI Secrets | PASS | Only hashes stored; keys never logged |
| VII Shared core | PASS | Design schema, figures and drawing in core |
| VIII Validation | PASS | Zod at every boundary; appliers re-check |
| IX Testing | PASS | Attack tests by every route (SC-004), parity with screens (SC-002) |
| X Demo-first | PASS | A ready-made example report |
| XI Simplicity | PASS | One route, one gate; see below |
| XII India-first | PASS | Lakh grouping, April to March year |
| XIII Accessible | PASS | Table for every chart, not colour alone, light and dark |

## Structure

```text
packages/core/src/ai-reports/      design.ts, compute.ts, draw.ts, styles.ts
packages/db/src/repositories/      assistants.ts, ai-reports.ts
supabase/migrations/20270101*      enums, connections and keys, gate, record, reports, readers
apps/web/lib/assistant/            keys.ts, data.ts, names.ts, tools.ts, view.ts
apps/web/app/api/{mcp,oauth}/      routes; app/oauth/authorize; app/(app)/reports/saved
```

## Complexity Tracking

| Addition | Why | Simpler option rejected |
|----------|-----|-------------------------|
| Own authorization server | Supabase's token can change the password | R11-01 |
| Request gate in PostgREST | One closed-by-default place, covers later modules | A check in each function can be forgotten |
