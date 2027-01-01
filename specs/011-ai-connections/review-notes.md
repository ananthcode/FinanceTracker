# Review notes: AI Connections & Visual Reports (R11)

Code the constitution requires the owner to review explicitly before merge (authorization/RLS, money, privacy). Links are relative to this file.

## 1. The keys ([20270101000002](../../supabase/migrations/20270101000002_ai_connections.sql), [oauth.ts](../../apps/web/lib/assistant/oauth.ts))

- The app issues random 256-bit keys. Only SHA-256 hashes are stored. They mean nothing to Supabase Auth, Storage or the web API.
- Approval codes: 5 minutes, once, tied to the assistant, its registered address and PKCE S256. A code or a replaced refresh key used
  again ends the connection; a refresh retried within 60 seconds is forgiven.
- Return addresses: https, or this computer. An unregistered address is never redirected to, not even on refusal.
- Disconnecting deletes the keys. A disabled user's keys stop at once.

## 2. The gate and the role ([20270101000003](../../supabase/migrations/20270101000003_ai_gate.sql))

- `app.ai_gate()` runs before **every** API request, the app's own included; without the header it returns at once.
- `ft_assistant` reaches only what is granted by name; own rows only. Deleting, reset, import, export, sync, users, attachments and
  settings are not granted, whatever the tools say.
- `app.ai_record`: needs "Allow recording" on this connection, checked in the database on each call; create or edit transactions only, 10 at most,
  through `app._apply_one`.
- `search_transactions` and `to_confirm_count` became SECURITY DEFINER. Both filter on `auth.uid()`.
- `write_audit` adds the assistant's name to every event it causes.

## 3. The approval page and routes

- [authorize](../../apps/web/app/%28public%29/oauth/authorize/page.tsx) shows who asks, where answers go and which account; it cannot be framed. Names come
  from the assistant itself, so the page always shows the address too.
- [approve](../../apps/web/app/api/oauth/approve/route.ts): signed-in user, same-origin check, validated again in the database.
- [/api/mcp](../../apps/web/app/api/mcp/route.ts): an assistant key only; cookies and app sign-ins are ignored. 120 calls a minute per key.
- [sign-in and callback](../../apps/web/app/auth/callback/route.ts): the return address check now also refuses backslash forms (`/\\host`), a small
  open redirect that was there before R11.

## 4. Reports

- The AI sends a design; [compute.ts](../../packages/core/src/ai-reports/compute.ts) calculates every amount as whole paise and
  [draw.ts](../../packages/core/src/ai-reports/draw.ts) escapes all text. No scripts in the report. Checked before saving and again on opening.
- The chat view loads nothing from the network. Saved reports hold no figures.

## 5. Money reader ([20270101000005](../../supabase/migrations/20270101000005_rpt_reader_speed.sql))

- `category_payee_totals` without the second user condition; `private.transaction_postings.user_id` is written by trigger from the transaction.

## Decided while building

- Assistants cannot see attachments (not even names) or interest rates: no tool needs them.
- Recording tools are always listed, and say how to switch recording on; the database is what refuses.
- "Undo" for a recorded transaction is editing or deleting it in the app. The undo screen for history is Phase 4, as in the roadmap.
- Hide balances covers a whole saved report, because bars and shades give amounts away too.

## Privacy to know about

What an assistant reads goes to its provider (Anthropic for Claude). The approval page says so.
