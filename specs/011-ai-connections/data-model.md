# Data Model: AI Connections & Visual Reports (R11)

## `private.ai_clients` (assistants that registered themselves)

`id` uuid · `name` 1-80 · `redirect_uris` text[] (1-5; https, or http on this computer) · `created_at`

## `public.ai_connections` (a user's approval; select own)

| Field | Rules |
|-------|-------|
| `id`, `user_id`, `client_id` | one live connection per user and client |
| `name`, `host` | what the approval page showed |
| `can_record` | default false; the user changes it |
| `approved_at`, `last_used_at`, `revoked_at` | disconnected = `revoked_at` set; its keys are deleted |

## `private.ai_codes`, `private.ai_keys` (hashes only)

Codes: single use, 5 minutes, tied to the redirect address and PKCE challenge. Keys: `access` (1 hour) or `refresh` (90 days). A refresh key is
replaced on use; using a replaced one after 60 seconds disconnects the assistant.

## `public.ai_reports` (select own)

`id` · `user_id` · `title` 1-120 · `design` jsonb (≤ 64 KB, no figures) · `made_by` (the assistant that last designed it, or null) · `created_at` · `updated_at`. At most 200 per
user. Removed by a data reset and by erasure.

## Report design (core, version 1)

`{ version: 1, title, subtitle?, period, blocks: Block[1..12] }`. `period` is a preset or `{ from, to }`.

| Block | Shows | Main options |
|-------|-------|--------------|
| `key_figures` | up to 6 figures with change | `figures`, `compare` |
| `trend` | months as bars or lines | `measures`, `categories`, `style` |
| `breakdown` | parts of a whole, opening to payees | `of`, `by`, `category`, `style`, `limit` |
| `comparison` | what changed against another period | `of`, `by`, `against`, `limit` |
| `ranking` | largest payees, categories or transactions | `of`, `by`, `limit` |
| `calendar` | spending per day | `of` |
| `matrix` | categories by month as a shaded table | `of`, `limit` |
| `commentary` | the assistant's words, marked as such | `text` (≤ 2,000) |

Every block may have `title`, `note`, its own `period` and `width` (`full` or `half`).

## History (added)

`ai_connected`, `ai_disconnected`, `ai_recording_changed`, `ai_report_saved`, `ai_report_deleted`. Every event caused by an assistant carries its name.
