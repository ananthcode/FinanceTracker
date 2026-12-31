# Validation: AI Connections & Visual Reports (R11)

Run on 2026-12-31 against the local Supabase stack, on branch `011-ai-connections`. Windows 11, Chromium. All data is synthetic
(`@example.com` users, the generated demo household, seeded transactions). Steps are in [quickstart.md](quickstart.md).

## Automated suites

| Suite | Result |
|-------|--------|
| Core unit | 384 passed; R11 adds the report design, figures and drawing |
| Web / DB / mobile unit | 32 / 5 / 48 passed; R11 adds names, PDF page cuts and file names |
| Database (pgTAP) | 44 files, 739 passed; R11: `ai_keys` 35, `ai_gate` 41 |
| Integration | 123 passed; R11: `connect` 11, `answers` 11, `record` 9, `performance` 1, using the real MCP client library |
| End-to-end, `next dev` | 141 tests: 134 passed, 0 failed, 7 skipped (they need a production build) |
| `r11-assistants` on a production build | 3 passed |
| Speed checks of earlier modules, production build | 6 of 7 passed (R2 to R4, R6, R8, R10); R7's month change **failed**, see below |
| Type check, lint | no errors; 3 lint warnings that were there before (`r10-us2-spreadsheets`) |

## Requirements and criteria

| Item | Covered by | Result |
|------|------------|--------|
| US1, FR-001 to FR-005 | `connect`, `ai_keys`, `ai_gate`, `r11-assistants` (approval in the browser, forged request, refusal, disconnect) | PASS |
| US2, FR-009 to FR-013 | `answers`, core vectors, `r11-assistants` (chat view in a sealed frame with no network, light, dark and 360 px; saved page; PNG and PDF) | PASS |
| US3, FR-014, FR-015 | `record` (off by default, each kind, duplicates, unclear names, template, plan) | PASS |
| SC-002 same figures as the screens | `answers` compares the tools with the functions behind the screens; not as a fixed set of 30 spoken questions | PARTLY |
| SC-003 9 of 10 complete reports | needs a real assistant | NOT RUN |
| SC-004 nothing beyond the permission | `connect`, `ai_gate`, `record` | PASS |
| SC-005 3 s / 5 s with 20,000 transactions | `performance`: 0.06 to 0.2 s per answer, 0.2 s for a report | PASS |
| SC-006 accessibility | `r11-assistants` (approval, Settings, saved report), axe WCAG 2.1 A and AA | PASS |

## Found by the runs

- The category report took 45 s right after 20,000 transactions arrived, for the app's own Reports page too (research R11-08). Now about 0.1 s.
- The recording switch jumped back until the page refreshed; the chat's "Open in Finance Tracker" button was unreadable on a light chat with the
  dark theme. Both fixed.
- R7 SC-003: with 100 plan items and 24 months of links, changing the month took 1.11 to 1.21 s in 6 of 6 runs, over its 1 s limit. The first
  time it was measured on a production build. This module does not change the payment plan. Open.
- `next build` stops once with a warning: Next.js 16.4.3 has known security holes, fixed in 16.4.5. Not changed in this module.

## Not covered yet

- **The real Claude.** The tests use the MCP client library and a stand-in chat. FR-016 asks for Stories 1 to 3 with Claude: T020 and T021.
- ChatGPT: the owner's plan does not offer custom connections.
