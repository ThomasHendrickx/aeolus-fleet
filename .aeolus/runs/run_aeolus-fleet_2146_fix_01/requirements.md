## 🔍 Analyst

**Problem statement**

Operators inspecting a ship's crew request need confidence that historical approval problems are cleared at lifecycle boundaries, are presented newest first, and expose precise timestamps. The #2145 review identified missing regression coverage and two duplicated presentation patterns; this follow-up should close those findings without changing approval decisions or the approved card design.

**Acceptance criteria**

- [ ] AC1: Each of the review's three missing tests exists and would fail without the corresponding behaviour, or the finding is closed with a concrete reason. Specifically:
  - A new assignment does not inherit a previous assignment's approval problems; release clears the previous approval snapshot at the transition to releasing. A newly reported releasing snapshot is still permitted, as before.
  - A report containing multiple distinct problems with descending last-occurrence timestamps produces the same ordered sequence on the ship and fleet-list reads and the ship's Approvals row, without reversal or accidental reordering.
  - Each displayed problem's relative time has a title with its full date and time (including seconds), derived from its last occurrence, not first occurrence. _(ticket, reworded for testability)_
- [ ] AC2: The attention-tone problem lines reuse the card's existing Note presentation, or a shared presentation primitive from it, rather than repeating the container classes. A list of up to 20 historical problems does not create 20 independent assertive alerts; existing live status/error notes retain their semantics. _(added, check; ticket standards finding)_
- [ ] AC3: Lowercase “just now” formatting is implemented once in the existing relative-time utility and reused by the approval line and existing equivalent call sites; absolute dates keep their capitalized month and callers that need “Just now” still get it. _(added, check; ticket standards finding)_
- [ ] AC4: Preserve existing card states, open count, problem cause wording, repeat count, message link, attention styling, narrow-card wrapping and the position of neighboring Guard/Refusals and request actions. Unknown approvals show no row; known empty problems show only the count. _(added, must)_

**Out of scope**
- Changing approval policy, how a question is answered or escalated, whether a reported problem authorizes anything, or the trierarch's generation/deduplication of problems. Core consumes the ordered snapshot as reported; #2146 is a follow-up in this repository, not the producer repository.
- Schema changes, migrations, different ordering rules for simultaneous timestamps, new UI surfaces or new alert/notification mechanisms.
- Unrelated date/time copy and formatting changes.

**Relevant code**
- `docs/design/approval-problems/README.md` sections 4.2–4.5 and 5: existing contract and approved states, including newest first, lifecycle clearing and full timestamp on hover.
- `packages/common/src/schemas/approvals.ts`: ordered array of at most 20; input may omit problems. No new validation or sorting is implied.
- `packages/core/src/domain/registry/crew-request.ts`: assignCrew and removeCrewRequest already null approvals; reportCrewStatus accepts a fresh snapshot even while releasing. The assignment branch requires an unassigned request. Public give-back and settings replacement already clear it, so asserting null after give-back then assignment alone does not detect removal of the assignment reset. Use a direct domain/seeded port regression with a valid unassigned request carrying sentinel stale approvals to isolate the reset, plus a normal lifecycle scenario, or explicitly document why that defensive reset is not independently reachable. Release must be tested with nonempty problems immediately before removal, not by starting with an empty request or merely omitting approvals in a status report.
- `packages/core/src/domain/registry/report-crew-status.test.ts`: existing problems fixtures and tests for give-back/new settings version; existing approvals test also permits reporting approvals with releasing. Extend without weakening those cases.
- `packages/core/src/domain/registry/list-fleet.ts`, `get-ship.ts`, `packages/core/test/crew-request.integration.test.ts`: read projection normalizes omitted problems; existing real-Postgres test already asserts equality to a two-item descending input on both reads. Retain this evidence, then connect it to a browser flow; assert complete sequence using distinct actions and times.
- `packages/console/features/ship/ui/organisms/crew-request-card.tsx`: Note, Time, ApprovalProblemLine, ApprovalsRow and SettingsGrid. Time already sets dateTime and fullDateTime title; Note defines tone and status roles. Reuse these instead of introducing a second design.
- `packages/console/features/ship/ui/organisms/crew-request-card.stories.tsx`: ApprovalsUnknown, ApprovalsNoneOpen, ApprovalsAskingFailed, ApprovalsAnswerNotCounted and ApprovalsEachFailedCheck provide coverage for count, copy, link and partly order/dateTime; title and aggregate alert behavior are not asserted. Preserve stable test IDs.
- `packages/console/lib/relative-time.ts` and `relative-time.test.ts`: shared formatter distinguishes relative and absolute times; consolidate only the Just now casing rule (do not lowercase a whole date).
- `e2e/request-crew.e2e.test.ts` and `e2e/support/fake-trierarch-plugin.ts`: browser/core fixtures for signed-in operator and crew request with plugin. Add a report-to-page scenario using actual core reads rather than mocking the approval array in the browser.

**Reach**
- Crew request lifecycle transitions: assignCrew and removeCrewRequest use cases, their fleet procedures in `packages/core/src/adapters/trpc/fleet.ts` (and REST/MCP mappings), crew request storage, getShip and listFleet projections, ship detail and fleet consumers. Regression: `packages/core/src/domain/registry/report-crew-status.test.ts`, `request-crew.test.ts`, `packages/core/test/crew-request.integration.test.ts`, `e2e/request-crew.e2e.test.ts`.
- CrewRequestCard ← ShipCrewRequest ← ship detail (/ships/:id). Its Note is also used for crewing, restarting, crashed, releasing, key/login and waiting situations within that card. Cover via `crew-request-card.stories.tsx` and `e2e/request-crew.e2e.test.ts`; preserve role=alert/status/note where appropriate on other existing notes.
- New shared lowercase relative-time formatting will reach crew request approval lines, `lib/activity.ts` (activity copy), `lib/ping.ts` (ping status), `lib/report.ts` (reported/changed), `lib/harness.ts` (models confirmed), and `features/trierarchs/ui/organisms/machine-card.tsx` (last answer). Regression: `lib/activity.test.ts`, `ping.test.ts`, `report.test.ts`, `harness.test.ts`, `relative-time.test.ts`, `machine-card.stories.tsx`, `crew-request-card.stories.tsx`, and `e2e/ping.e2e.test.ts`, `e2e/last-seen.e2e.test.ts`. Other relativeTime callers keep the default casing and formatting.

**How to reach it**
Sign in to the console as operator, open a ship with an assigned crew request (/ships/:id), and read the Crew request card under its settings and Refusals. Create an approval report through the assigned trierarch's reportCrewStatus use case/procedure. Exercise assignment and removal via the corresponding core use cases and verify state on the ship and fleet list. The real-core browser flow must observe the report through the actual reads.

**Test data needed**
- Isolated fleet, operator session, Postgres and Chromium, fake trierarch plugin, existing test helpers: existing.
- Commissioned ship and assigned trierarch with crew:run, nonempty problems of both kinds with different last-occurrence and first-occurrence timestamps, repeat counts and a message reference: created using test fixtures.
- Deterministic clock/browser timezone and more than one timestamp; include under-one-minute, minute/hour and older absolute date cases for formatting: created.
- Assigned request with stale problems before release and a seeded unassigned request with sentinel approvals for the defensive assignment branch: created. No external service or live approval is needed.

**Designs**
- `docs/design/approval-problems/README.md`, section 5 and its mockups: keep the three existing card states and layout, and section 4.3's attention tone, exact time hover, link and order. No new design needed.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
