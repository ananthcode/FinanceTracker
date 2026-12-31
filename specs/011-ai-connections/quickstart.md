# Quickstart: AI Connections & Visual Reports (R11)

| # | Steps | Expected |
|---|-------|----------|
| 1 | Claude › Settings › Connectors › Add custom connector › paste the address from Settings › AI assistants | Finance Tracker's approval page opens |
| 2 | Allow | Claude lists the tools; Settings shows the connection |
| 3 | "How much did we spend on groceries last month?" | The same figure as Reports |
| 4 | "Make a report on this year's spending with trends and what changed" | An interactive report in the chat, and a saved report in the app |
| 5 | "Add 450 at Fresh Mart from Cash in hand" | Refused, with how to allow recording |
| 6 | Allow recording, repeat | Recorded once; the history names Claude |
| 7 | Disconnect | Claude's next question is refused |

Automated: `pnpm test`, `pnpm db:test`, `pnpm --filter @ft/web test:int`, `pnpm e2e`.
