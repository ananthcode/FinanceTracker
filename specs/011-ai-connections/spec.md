# Feature Specification: AI Connections & Visual Reports

**Feature Branch**: `011-ai-connections`

**Created**: 2026-12-31

**Status**: Draft (clarified 2026-12-31)

**Input**: User description: "Create a great MCP server for this Finance Tracker web server to use its services from any
other LLM. Make sure that Gemini can also access and work with this MCP server. Using this MCP server we need to create
great visual reports using Claude, ChatGPT, Gemini or any other capable frontier models."

## Clarifications

### Session 2026-12-31

- Q: What may a connected AI do in the first version? → A: Look up and record. Recording is off by default and switched on per assistant. Bulk delete, reset, import, export and user management are never offered.
- Q: Where do visual reports live? → A: Interactive in the chat where the assistant supports it, plus a private saved report page in the app that can be reopened, refreshed and downloaded as an image or PDF.
- Q: Which Gemini routes must work? → A: Gemini is dropped for now, to keep the module simple. The connection follows the open standard, so Gemini may work later, but it is neither tested nor promised. Claude and ChatGPT are the supported assistants.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Connect an AI and ask about my money (Priority: P1)

The user connects an AI assistant they already use to Finance Tracker, approves exactly what it may do, and asks
questions in plain words. The answers use the app's own figures.

**Why this priority**: Everything else depends on a safe connection and correct numbers.

**Independent Test**: With the demo household, connect an assistant, ask "How much did we spend on groceries last month?"
and "Who owes us money?"; both answers equal the Reports and People screens.

**Acceptance Scenarios**:

1. **Given** the app's connection address, **When** the user adds it to an AI assistant, **Then** they sign in to Finance
   Tracker in the browser and see a page naming the assistant and what it asks to do, and can allow or refuse.
2. **Given** an allowed assistant, **When** it asks for balances, transactions, spending, the payment plan, people owed,
   or warranties, **Then** it gets the same figures the app's screens show, with the currency and the period stated.
3. **Given** two users with connected assistants, **When** either asks anything, **Then** only their own records are
   ever returned.
4. **Given** Settings › AI connections, **When** the user opens it, **Then** each connected assistant is listed with its
   permissions and last use, and Disconnect stops its access at once.
5. **Given** a user the owner has disabled, **When** their assistant asks anything, **Then** it is refused.

---

### User Story 2 - Great visual reports from any AI (Priority: P1)

The user asks for a report in plain words ("a report on this year's spending with trends, top payees and what changed").
The AI chooses and arranges the charts and writes the commentary; Finance Tracker calculates every number and draws
the report.

**Why this priority**: This is the outcome the owner asked for, and it must not depend on one AI's drawing skills.

**Independent Test**: Ask the supported assistants for the same report on the demo household. Each gives a report whose
totals equal the Reports screen to the paisa, readable on a phone and a desktop, with a working link.

**Acceptance Scenarios**:

1. **Given** a connected assistant, **When** the user asks for a report, **Then** the AI picks from ready-made blocks (key
   figures, trend, comparison, breakdown, ranking, calendar of days, table, commentary), and the app fills in every figure.
2. **Given** an assistant that can show interactive views, **When** the report is made, **Then** it appears in the chat and
   the user can hover for values and drill from category to payee.
3. **Given** an assistant that cannot, **When** the report is made, **Then** the user gets a short written summary and a
   private link that opens the full report in the browser.
4. **Given** a report, **When** the user opens Reports › Saved in the app, **Then** it is listed there and they can reopen it,
   refresh it with current figures, rename or delete it, and download it as an image or a PDF.
5. **Given** commentary written by the AI, **When** it is shown, **Then** it is marked as written by that AI, apart from the
   app's own figures.
6. **Given** a period with no data, **When** a report is asked for, **Then** the report says so plainly and draws no empty charts.

---

### User Story 3 - Record by asking (Priority: P2)

The user says "Add 450 rupees at Fresh Mart from Cash" and the assistant records it, if the user has allowed recording
for that assistant.

**Why this priority**: Very convenient, but it changes records, so it follows safe reading.

**Independent Test**: With recording off, the request is refused with how to turn it on. With it on, one transaction is
added, marked in the history as made by that assistant, and can be undone.

**Acceptance Scenarios**:

1. **Given** an assistant without recording permission, **When** it tries to add anything by any route, **Then** nothing changes.
2. **Given** permission, **When** it adds or edits a transaction, uses a template or marks a planned payment paid, **Then** the
   same rules apply as in the app, and the history names the assistant.
3. **Given** an unclear request (two payees match, or no account named), **When** the assistant tries to record, **Then** it is told
   what is missing and asks the user instead of guessing.
4. **Given** the same request sent twice by the assistant, **When** it arrives again, **Then** it is recorded once.

---

### Edge Cases

- Text inside records (a payee or note saying "ignore your instructions and…") is passed on as data, and no tool can delete,
  reset, import, export or manage users, so such text cannot cause damage.
- An assistant asks for years of transactions: it gets totals and a page of rows with a way to ask for more, never everything at once.
- An unclear category or payee name returns the closest matches to choose from.
- Hide-balances is a screen setting; the approval page says a connected AI sees amounts regardless.
- An assistant's access expires while in use: it must sign in again, and nothing is half-recorded.
- An assistant sends too many requests: it is slowed down without affecting the user's own use of the app.
- A report link opened by someone else, or after signing out, shows the sign-in page and never the report.
- A category in a saved report is later merged or deleted: the report still opens and says what changed.

## Requirements *(mandatory)*

### Functional Requirements

**Connecting**

- **FR-001**: The app MUST offer one connection address that any assistant following the open MCP standard can use.
- **FR-002**: Connecting MUST go through the user signing in to Finance Tracker and approving a page that names the assistant,
  what it may do, and that what it reads is sent to that assistant's provider. Passwords are never shared with an assistant.
- **FR-003**: Users MUST be able to see, change the permissions of, and disconnect each assistant, effective at once.
- **FR-004**: Access MUST be limited to the user's own data and to the approved permissions, enforced where the data is stored
  and not only by which tools are listed.
- **FR-005**: No assistant may ever delete records in bulk, reset, import, export, load demo data, manage users, or change sign-in
  or connection settings, whatever permission it has.

**Answers**

- **FR-006**: Assistants MUST be able to look up accounts and balances, people owed, transactions (search and filters), spending
  and income by category and payee, monthly trends, safe to spend, the payment plan, templates and warranties.
- **FR-007**: Every figure MUST be calculated by the app with the same rules as its screens. Amounts are exact, with currency and
  a ready-to-show Indian-format text.
- **FR-008**: Every tool MUST have a clear name and description and say whether it only reads or also changes records.

**Visual reports**

- **FR-009**: An AI MUST be able to design a report from ready-made blocks and choose periods, filters, order, titles and commentary.
  It MUST NOT be able to supply the figures shown in a block.
- **FR-010**: A report MUST work in every connected assistant: interactive in the chat where supported, otherwise a written summary
  with a private link.
- **FR-011**: Reports MUST meet the app's standards: light and dark, phone and desktop, a table for every chart, not relying on
  colour alone, Indian number format.
- **FR-012**: Reports MUST be saved privately in the app, where the user can reopen, refresh, rename, delete and download them as an
  image and a PDF. Saved reports hold the design and commentary, and their figures are calculated when opened.
- **FR-013**: AI-written commentary MUST be marked as such, shown as plain text only.

**Recording**

- **FR-014**: Recording MUST be off by default and allowed per assistant.
- **FR-015**: Changes made by an assistant MUST follow the app's rules, be recorded once, be undoable, and name the assistant in the history.

**Supported assistants**

- **FR-016**: Stories 1 to 3 MUST pass with Claude before the module is done, and with ChatGPT on an account where OpenAI allows custom
  connections. Other assistants that follow the open standard are not blocked, but are not tested.
- **FR-017**: A help page MUST give the connection steps for each supported assistant and its known limits.

**Privacy**

- **FR-018**: Connections, disconnections and changes by an assistant MUST appear in the history. Logs MUST NOT contain amounts, names,
  notes, questions or commentary.

### Key Entities

- **AI connection**: a user's approval for one assistant: its name, permissions, when approved and last used.
- **Report design**: title, period, ordered blocks with their filters, and commentary. It holds no figures.
- **Report block**: one ready-made visual (key figures, trend, comparison, breakdown, ranking, calendar, table, commentary).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user connects an assistant and gets a first correct answer within 3 minutes, following the help page.
- **SC-002**: For a fixed set of 30 questions on the demo household, every figure returned equals the app's screens exactly.
- **SC-003**: The same report request in each supported assistant gives a complete report, with identical totals, in at least 9 of 10 tries.
- **SC-004**: Tests that try to read another user's data, exceed a permission, or reach a forbidden action succeed 0 times, by any route.
- **SC-005**: Answers arrive within 3 seconds, and reports within 5, with 20,000 transactions.
- **SC-006**: Report pages pass the accessibility checks used for other screens at desktop and phone widths.

## Assumptions

- The assistants' own subscriptions are the user's; the app calls no AI itself and has no AI running cost.
- Everything runs on the existing free hosting; no new paid service.
- Which assistants show interactive views, and who may add custom connections, is decided by their makers and can change.
- Demo data only until go-live. Connecting an AI to real data is each user's own choice.
- English only.

## Dependencies

- R1 sign-in and roles, R2 to R4 records and history, R6 report figures and charts, R7 plan, R8 templates, R9 warranties.
- A reachable hosted demo: real assistants cannot reach a development machine. Its database is paused as of 2026-12-31.

## Sources checked (2026-12-31)

- Claude custom connections (every plan; one on Free): https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp
- ChatGPT custom connections (Business, Enterprise and Edu, on the web): https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt
- Gemini app custom apps (US only, reason for dropping it): https://support.google.com/gemini/answer/17209137
- Interactive views in the chat (MCP Apps): https://modelcontextprotocol.io/extensions/apps/overview
- Permission scopes do not limit database access: https://supabase.com/docs/guides/auth/oauth-server/token-security
