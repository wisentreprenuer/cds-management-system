# CDS Report — AI Assist Expansion Roadmap

**Status:** Planned (not yet implemented)
**Scope:** AI Assist (`/ai-assist/chat`, `/ai-assist/run`, `/ai-assist/reverse`) enhancements based on what users are likely to expect or assume it can do.

---

## 1. Current baseline

AI Assist classifies the latest user message into **exactly one intent** and returns JSON entries:

| Intent | Behaviour |
|---|---|
| `register_members` | Register one or more corp members (state code, call-up number, name, phone, dates, batch). |
| `record_payments` | Record payments for one or more members (months, custom due names, `payAllOutstanding`, amount, payment method). |
| `update_dues_status` | Waive / mark unpaid / mark paid dues (`applyToAll` supported). |
| `chat` | Answer questions from a live group snapshot plus read-only lookup tools (members, payments, monthly dues, custom dues, clearance). |
| `clarify` | Ask one focused question when essential details are missing. |

Execution is server-side in `executeAiIntent()` after per-intent role checks, and results render as cards (executed / duplicate / skipped / failed) with per-action **Reverse** buttons for payments and registrations only.

### Key constraints that shape this roadmap

- **Roles are singular and disjoint:** registering requires admin/president/VP/secretary; recording payments and updating dues status require treasurer/payment_recorder. No ordinary user can execute both halves of a combined prompt today.
- **One intent per message:** a prompt containing two different actions (e.g. “register her and record her January payment”) is classified as one or the other.
- **Execution is immediate:** there is no preview/confirmation step; reversal is button-only and does not cover dues-status changes.
- **State codes are effectively required:** entries keyed only by name cannot be resolved.
- **Role assignment is out of scope for AI Assist:** only President/Admin/Platform Admin assign roles, via Governance. AI Assist should explain this, never execute it.

---

## 2. Explicitly out of scope

The following were considered and are **excluded** from this roadmap:

- ❌ **Browser voice/mobile dictation input** — no speech-to-text input in AI Assist.
- ❌ **Role-aware prompt suggestions in the UI** — no clickable example-prompt chips tailored by role.

---

## 3. Phase 1 — Multi-intent prompts (composite tasks)

**Goal:** “Register AB/26A/0556 … and record her January payment” works in one message.

- Change the classifier schema in `aiProviderService.js` from a single `intent` to `tasks[]`, each task carrying its own intent and entries. The model emits one task per distinct action in the prompt. Keep the legacy single-intent shape working for `POST /ai-assist/run` by wrapping it as a one-task list.
- Add an orchestrator in `aiAssistService.js` that executes tasks **sequentially in dependency order**: registrations first, then payments / dues-status updates (so payments can target just-registered members).
- **Per-task authorisation:** execute the tasks the user’s role permits; for denied tasks, return an explanatory partial result (required role + what was not done) instead of failing the whole prompt. The conversation continues.
- **Aggregation:** overall summary plus per-task summaries; the chat reply reports per-task executed/duplicate/skipped/failed counts.
- **UI:** `buildResultCards()` renders one result section per task within a single assistant message, preserving the existing per-item cards and Reverse buttons. Legacy single-intent results still render unchanged.
- **Tests:** parser fixtures (mocked Gemini JSON) for mixed prompts; orchestration tests with mocked Supabase for ordering, partial authorisation, and summary arithmetic (`executed + duplicate + skipped + failed = totalParsed` per task).

**Acceptance:** a Treasurer prompt containing only payments behaves exactly as today; a Secretary prompt with register + pay registers the member and reports the payment task as denied-for-role with a clear explanation.

## 4. Phase 2 — Preview/confirm drafts and cross-role handoff

**Goal:** users review AI-proposed actions before money/records change, and cross-role work can be handed off.

- Add a **preview mode**: parse + validate only (reusing `validateAndPreviewBulkMembers` / `validateAndPreviewBulkPayments` and dues-status matching), returning draft entries with warnings, duplicates, and proposed allocations — no mutations.
- **Confirm/Cancel** in the chat UI. Confirm posts the draft entries to a new execute endpoint; the server **re-validates and re-checks roles** on confirm (draft payloads are never trusted). Start stateless (entries round-trip through the client message) before considering persisted drafts.
- Default preview **on** for multi-intent and bulk prompts; single, unambiguous actions may keep instant execution if product decides so (configurable per intent).
- **Pending-task handoff:** tasks denied for role (Phase 1) can be saved as pending drafts visible to the authorised role in AI Assist, who can preview and execute them. Requires a small persisted draft store (group, intent, entries, created-by, status) with expiry.
- **Tests:** preview performs zero writes (assert no insert/update calls); confirm executes exactly the confirmed entries; tampered/replayed confirm payloads fail re-validation.

## 5. Phase 3 — Name-based member resolution

**Goal:** prompts that use names instead of state codes work.

- Add a deterministic resolver in `aiAssistService.js`: search this group’s active members by full-name fragment and by state-code fragment (including codes typed without slashes, e.g. `AB26A0556`).
- Post-process classified entries: missing `stateCode` + present name → resolve if a **unique** group match exists; ambiguous matches → return a `clarify` response listing candidates (name + state code) for the user to pick; no match → skipped with a “member not found” warning and closest suggestions.
- Apply uniformly across register (new members have no match by definition — resolver only fills *payment/dues* entries), payments, and dues-status intents.
- **Tests:** unique name match, ambiguous name (two members share a first name), no match, slash-less state code normalisation.

## 6. Phase 4 — Conversational undo and edit

**Goal:** “undo that”, “change it to ₦2,500”, “unwaive March” work in chat.

- Record **prior obligation statuses** when `update_dues_status` executes (store previous status per obligation in the result items and audit log) so dues changes become reversible. Today reversal covers only payments and registrations (`reverseAiAssistAction`).
- Add intents: `reverse_last` (resolve against the actor’s most recent AI action), `edit_payment` (amount/payment-method correction on a just-recorded payment), and dues-status reversal. All go through the same preview + role checks as execution.
- Audit every reversal/edit with actor, prior/new values, and the original AI action reference.
- **Tests:** dues-status round-trip (waive → reverse restores prior status), payment amount edit updates allocations consistently, undo with nothing to undo returns a friendly “nothing to undo” reply.

## 7. Phase 5 — Expanded executable intents

Each new intent reuses the Phase 2 preview/validate/confirm machinery and existing service functions; none bypass current route permissions.

- `create_custom_due` — create a custom due (admin/president/VP), with amount and optional description; obligations generated per existing rules.
- `set_monthly_rate` / generate obligations — schedule a new monthly rate and generate obligations for a month (admin/president/VP).
- `clear_member` — treasurer clearance, respecting existing outstanding-dues rules.
- `update_member_details` — edit phone, dates, batch/stream for an existing member (register-capable roles).
- Member lifecycle transitions (relocate / withdraw / pass out) — only via existing member services, preview-filtered, never for another group.
- **Explicitly excluded:** assigning/revoking/transferring system roles or leadership positions (Governance only, President/Admin/Platform Admin per current rules), deleting members/payments outside the audited reversal paths, and anything touching another CDS group.

## 8. Phase 6 — Richer read-side answers and outputs

**Goal:** questions beyond single-record lookup, and usable outputs.

- New read tools in `aiChatToolsService.js`: aggregate payments by method/month, month-over-month comparison, top outstanding balances, members-without-batch, and per-batch collection totals.
- **Exports from chat:** generate a CSV/list of query results (e.g. defaulters with phone numbers) client-side from tool data; trigger existing PDF flows (monthly group report, member statement) from chat via an action descriptor returned in the response.
- **Reminder drafting:** compose a polite dues-reminder message for a member/list (amounts from live data), shown in chat with the existing copy button; no actual sending.

## 9. Phase 7 — Messier text inputs

- **Pasted lists/tables:** a deterministic pre-parser for common pasted formats (bank alerts, WhatsApp lists, CSV-ish lines) feeding the same entry schemas, so bulk prompts survive real-world formatting.
- **Image upload (OCR):** accept a photo/screenshot of a payment alert or register list, transcribe with Gemini vision, then run the normal classify → preview → execute pipeline. Requires client upload plumbing and size/rate limits.
- Amount-in-words and local phrasing normalisation (“five thousand”, “jan, feb and march” without a year) — already partly prompt-handled; harden with examples and tests rather than new inputs.

## 10. Phase 8 — Expenditure and attendance intents (blocked on roadmap features)

- Once expenditure tracking and attendance marking exist as first-class features (see `docs/cds-report-roadmap.md` §2 and §6), add intents to record expenditures and mark attendance, feeding the existing “Coming Soon” KPI cards in Reports.
- Until those features ship, AI Assist must continue to answer expenditure/attendance questions with the current Coming Soon explanation and **never** claim to have recorded them.

---

## 11. Cross-cutting requirements

- **Safety:** every mutating intent keeps server-side validation, role checks, duplicate detection, and audit logging; previews never mutate.
- **Cross-role honesty:** partial execution and denied tasks are always surfaced explicitly — never silently dropped.
- **Backwards compatibility:** `/ai-assist/run` (single-shot) and persisted chat history keep working; new fields (`tasks[]`, `duplicateCount`, `skipKind`) are additive.
- **Costs/quotas:** composite and preview flows increase Gemini calls per message; keep an eye on free-tier rate limits in dev and prepaid balance in production.
- **Testing per phase:** mocked-provider parser fixtures, resolver/classifier unit tests, execute-path tests with mocked Supabase (assert zero writes on preview/deny), client build, and a manual role-matrix pass (secretary, treasurer, president, VP, viewer).

## 12. Sequencing summary

| Phase | Delivers | Depends on |
|---|---|---|
| 1 | Multi-intent prompts, per-task authorisation, multi-section cards | — |
| 2 | Preview/confirm, cross-role pending handoff | 1 |
| 3 | Name/state-code resolution, candidate clarification | 1 (shares post-processing) |
| 4 | Conversational undo/edit incl. dues-status reversal | 2 (preview discipline) |
| 5 | Custom dues, rates, clearance, member edits/lifecycle intents | 2 |
| 6 | Aggregate read tools, exports, reminder drafts, PDF triggers | — (parallel-safe) |
| 7 | Pasted-list parsing, image OCR | 1–3 |
| 8 | Expenditure & attendance intents | Roadmap §2/§6 features |
