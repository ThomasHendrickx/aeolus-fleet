## 🔍 Analyst

**Problem statement**

Operators clearing a backlog on Health's undeliverable cause page must act on each delivery separately, and the row remains visible while the server and fleet refresh finish. Both Dismiss and Resend take the same single-item path, so a backlog results in repetitive UI actions, network requests and cache refreshes.

**Acceptance criteria**

- [ ] AC1: Select several deliveries or select all deliveries currently shown and dismiss exactly those in one mutation request, including a selection spanning different visible places. _(ticket)_
- [ ] AC2: As soon as Dismiss is triggered, selected rows disappear without waiting for its response. Refused rows return with their original message and place and a meaningful failure reason; successful rows stay gone, with success feedback. _(ticket)_
- [ ] AC3: Resend has the same selection, single-request and optimistic behavior as Dismiss; each successfully resent delivery has exactly one replacement from its original sender, with the original dismissed. _(ticket, reworded because resend is confirmed to have the same single-item path)_
- [ ] AC4: Unselected deliveries remain visible; after a mixed success/refusal, only rows actually refused return, and feedback distinguishes successes and failures. No row flickers back due to an older in-flight read or live update; a later refresh reflects committed state. _(added, must)_
- [ ] AC5: Only authorized operators can select and act on these rows. A ping can be dismissed but is never resent, and an unresolved or otherwise refused resend leaves its original undeliverable. The batch cannot silently bypass the existing read reach or send protections. _(added, must)_
- [ ] AC6: All selected rows disappearing leaves the existing empty state, or the remaining loaded places and Load more control if more results are available. Place headers, message links, waiting scale, since and state remain usable on narrow and wide screens; selection controls have accessible names and keyboard operation. _(added, must)_
- [ ] AC7: Committed dismisses remain in timelines; concurrent or repeated actions do not create duplicate resend messages or duplicate dismissal events. Preserve per-delivery transactional event and notification guarantees and existing single-delivery semantics. _(added, check)_

**Out of scope**

- Redesigning Health, altering retry/acknowledgement rules, bulk acting on deliveries not loaded on the page, or introducing a fleet-wide select-all across unseen pages.
- Adding selection to the not-handled section on a ship page; its existing row actions remain supported and are regression scope.
- New retention rules, a new notification system, or changing the meaning of a resend.

**Relevant code**

- `packages/console/features/health/state/drilldown-container.tsx`: passes the complete places array to the UI and tracks pending IDs only for disabling buttons. Both callbacks do a single mutation and then a toast; no optimistic filtering.
- `packages/console/features/health/ui/organisms/stuck-drilldown.tsx`: shared cause drill-down with grouped places and single row actions; currently limits Resend to a known non-ping message. Selection, pending presentation, empty state and pagination must remain coherent.
- `packages/console/lib/needs-attention.ts`: existing single-delivery mutation hooks and fleet query invalidation on success; use or extend the existing mutation/refresh approach instead of per-row refreshes. Existing toast helpers provide UI wording.
- `packages/console/lib/fleet-health.ts`, `packages/console/lib/live-fleet.ts`, `packages/console/features/health/hooks/use-stuck-messages.ts`: paged live state, separate message reads, health summaries and count invalidation, including updates during a mutation. The console uses httpLink in `packages/console/app/providers.tsx`; simply looping mutations is not a batch.
- `packages/common/src/schemas/needs-attention.ts`: existing input/output schemas take one ID, and resend returns one message ID; new batch contract must identify each outcome for reconciliation.
- `packages/core/src/adapters/trpc/fleet.ts`, `packages/core/src/adapters/trpc/context.ts`, `packages/core/src/wiring.ts`: current procedures require messages:resend and delegate to single-item use cases. Use the same scope and domain boundaries for batch.
- `packages/core/src/domain/messaging/dismiss-delivery.ts`, `resend-delivery.ts`, `delivery.ts`: existing locked unit-of-work, read reach, idempotent resend, ping exclusion, delivery state, events, wakeups, message limits, format and sealing rules. Each item needs the existing safeguards and a truthful outcome; don't reproduce the rules in transport.
- `docs/blueprint.md` Health and DeliveryDismissed/DeliveryUndeliverable: a successful dismissal remains in history, successful resend creates a new message naming the original, an unresolvable resend is refused, and pings may only be dismissed.
- Existing `Checkbox` and `Button` parts from @aeolus-fleet/ui, used for example in `packages/console/features/trierarchs/ui/organisms/join-machine-dialog.tsx`, avoid new generic controls.

**Reach**

- `StuckDrilldown` ← `DrilldownContainer` ← `packages/console/app/(console)/fleet-health/[cause]/cause-page.tsx`: four Health cause routes including undeliverable. Existing `stuck-drilldown.stories.tsx`, `health-view.test.ts`, and `e2e/fleet-health.e2e.test.ts` exercise drill-down, row actions, read-only and ping presentation. Other causes must not get batch actions.
- `useDismissDelivery` / `useResendDelivery` ← Health drill-down and `packages/console/app/(console)/ships/[shipId]/not-handled.tsx`: ship page row actions and toast behavior; `packages/console/lib/needs-attention.test.ts`, `packages/console/components/organisms/needs-attention-list.stories.tsx`, `e2e/fleet-health.e2e.test.ts` (ship not-handled scenario).
- Fleet read refresh / live events ← Health cause page, Health board (`health-container.tsx`), navigation Health attention count, and ship-page needs attention/history, including `packages/console/lib/live-fleet.test.ts`, `packages/console/features/health/ui/organisms/health-board.stories.tsx`, `packages/console/features/ship/services/delivery-history.test.ts` and `timeline-sentence.test.ts`.
- `fleet.dismiss` / `fleet.resend` ← single-delivery hooks above ← the Health and ship routes; `DismissDelivery` / `ResendDelivery` wired in core and invoked by those procedures. Regression: `packages/common/src/schemas/needs-attention.test.ts`; `packages/core/src/domain/messaging/dismiss-delivery.test.ts`, `resend-delivery.test.ts`, `resend-delivery-sealed.test.ts`, `account-console-actions.test.ts`, `daily-message-limit.test.ts`, `send-message-reach.test.ts`; `packages/core/test/needs-attention.integration.test.ts` (including concurrent resend and dismiss/race), `ship-removal.integration.test.ts`; `e2e/fleet-health.e2e.test.ts`.

**How to reach it**

Sign in to Console as an operator with messages:resend, open Health, then the Undeliverable cause card, or visit /fleet-health/undeliverable directly. In the test environment create a backlog by sending messages to crewed ships and letting them reach the existing undeliverable attempt limit without acknowledgement. Select across the visible places, then invoke either action.

**Test data needed**

- Operator session and isolated fleet, existing fixture helpers `signedInPage` and `crewedOverRest` in `e2e/fleet-health.e2e.test.ts` - existing.
- Multiple ordinary deliveries across two places, with a subset unselected and optionally more pages (including the reported 21-delivery case); extend the existing `undeliverable` helper - created.
- A refused resend (e.g. retired recipient), a ping, and a read-only session or appropriately scoped account; use existing core and console fixtures, create scenario data - created.
- Response held open by the browser test, and mixed outcome cases or a request-level refusal; use controlled request timing in E2E to prove the rows leave before the server replies and return only when refused - created.

**Designs**

- None linked. Follow the existing StuckDrilldown stories and console design system rather than adopting a new visual language.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```