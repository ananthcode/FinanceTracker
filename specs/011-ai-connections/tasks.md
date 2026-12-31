# Tasks: AI Connections & Visual Reports (R11)

## Phase 1: Database
- [ ] T001 Enums and tables: clients, connections, codes, keys, reports (`supabase/migrations/20270101000001..2`)
- [ ] T002 pgTAP: own rows only, single-use codes, key replacement, reuse disconnects (`supabase/tests/ai_keys.test.sql`)
- [ ] T003 Key functions, the gate and its list, `ai_touch`, `ai_record`, report save; history names the assistant (`..3_ai_gate.sql`, `..4_ai_reports.sql`)
- [ ] T004 pgTAP: gate list, recording permission, disabled user, report limits (`supabase/tests/ai_gate.test.sql`)

## Phase 2: Core
- [ ] T005 [P] Report design schema; T006 [P] figures; T007 drawing; vectors for each block (`packages/core/src/ai-reports/`, `packages/core/test/ai-reports*.test.ts`)

## Phase 3: US1 Connect and ask
- [ ] T008 [US1] Repositories and the assistant client (`packages/db`)
- [ ] T009 [US1] Authorization endpoints and approval page (`apps/web/app/api/oauth`, `apps/web/app/oauth/authorize`)
- [ ] T010 [US1] MCP route and read tools (`apps/web/app/api/mcp`, `apps/web/lib/assistant`)
- [ ] T011 [US1] Settings › AI assistants
- [ ] T012 [US1] Integration: full connection with a real MCP client; attacks by every route; parity with screens

## Phase 4: US2 Visual reports
- [ ] T013 [US2] Report tools and the chat view; T014 [US2] saved pages; T015 [US2] image and PDF
- [ ] T016 [US2] E2E: the chat view in a test host, saved page, downloads, hide-balances, a11y

## Phase 5: US3 Record
- [ ] T017 [US3] Record tools; T018 [US3] integration: permission, unclear names, duplicates, history

## Phase 6: Finish
- [ ] T019 Review notes, validation, help steps, roadmap, deploy checklist
- [ ] T020 Hosted check with Claude (needs the restored demo and the owner's approval to deploy)
