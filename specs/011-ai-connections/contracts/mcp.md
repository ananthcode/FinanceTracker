# Contract: connection, tools and screens (R11)

## Connecting

| Address | Purpose |
|---------|---------|
| `/api/mcp` | the connection address (Streamable HTTP); 401 with where to sign in when there is no valid key |
| `/.well-known/oauth-protected-resource[/api/mcp]`, `/.well-known/oauth-authorization-server` | discovery |
| `POST /api/oauth/register` | an assistant registers itself; rate-limited |
| `/oauth/authorize` | the approval page (signed-in users) |
| `POST /api/oauth/approve` | allow or refuse; answers where to go next |
| `POST /api/oauth/token`, `POST /api/oauth/revoke` | code or refresh key to keys; ending them |
| `PATCH /api/me/assistants/:id`, `DELETE /api/me/assistants/:id` | recording on or off; disconnect |

## Tools

Read: `get_overview`, `list_accounts`, `list_people`, `find_names`, `search_transactions`, `get_spending`, `get_monthly_trend`, `get_payment_plan`,
`list_warranties`, `list_templates`, `list_reports`, `open_report`.
Reports: `create_report`, `update_report`.
Record (only when allowed): `record_transaction`, `edit_transaction`, `record_from_template`, `record_planned_payment`.

Rules: names or ids are accepted; an unclear name returns up to 5 matches and does nothing. Amounts are decimal strings (`"450.00"`) with a `text` for
people. Lists are paged. A likely duplicate is not recorded unless `allow_duplicate` is true. Errors say what to do next.

## Screens

| Place | Shows |
|-------|-------|
| `/oauth/authorize` | who is asking and where answers go, what it can do, "Also allow recording" (off), Allow, Refuse |
| `/settings` › AI assistants | the connection address with Copy, steps for Claude, each connection with recording and Disconnect |
| `/reports/saved`, `/reports/saved/:id` | saved reports; one report with Refresh, Rename, Delete, Save image, Save PDF |
