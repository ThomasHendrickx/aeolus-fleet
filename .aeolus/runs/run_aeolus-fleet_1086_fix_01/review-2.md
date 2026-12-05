## 🧐 Reviewer (round 2)

**Verdict:** approve
**Commit:** 95d0faee1e9a9832ae83d2bed241159cb3f95ffb

**Acceptance criteria**
- [x] AC1: Select several or all shown and dismiss in one request: `useUndeliverableActions` (`packages/console/features/health/hooks/use-undeliverable-actions.ts`) sends every selected ID across shown places in one `fleet.dismissBatch` call (`packages/core/src/adapters/trpc/fleet.ts`); tests: `deliveryBatchInputSchema` in `packages/common/src/schemas/needs-attention.test.ts`, batch scenario in `dismiss-delivery.test.ts`, `Needs attention at the API` batch scenario in `api.integration.test.ts`, `SelectedDeliveries` story. Browser journey: end to end: QA.
- [x] AC2: Rows leave at once, refused rows return with reason, success and failure feedback: `use-undeliverable-actions.ts` with `visibleStuckPlaces` / `hiddenAfterBatch` (`features/health/services/health-view.ts`); tests: `optimistic delivery actions` in `health-view.test.ts`, `ProcessingDeliveries` and `RefusedDelivery` stories. Hiding before a held response: end to end: QA.
- [x] AC3: Resend batch, one replacement from the original sender: `resendBatch` composes the existing `ResendDelivery` per delivery (`delivery-batch-action.ts`); tests: API batch scenario (one message with `resendOfMessageId` from the original sender), existing `resend-delivery.test.ts` and `needs-attention.integration.test.ts` for idempotency and races. UI path shared with AC2: end to end: QA.
- [x] AC4: Unselected rows stay, only refused rows return, no stale flicker: `hiddenAfterBatch` keeps successes hidden from older reads, one refresh per settled batch (`packages/console/lib/needs-attention.ts`); test: `health-view.test.ts`. Live-update flicker in the running page: end to end: QA.
- [x] AC5: Only authorised operators; ping never resent; reach kept: `actorScopedProcedure('messages:resend')` on both batch procedures (FORBIDDEN tested in `api.integration.test.ts`); ping refusal and reach stay in `ResendDelivery` (`resend-delivery.test.ts`); hook returns no handlers without `canResend`; `UndeliverablePing` story. Read-only session in the page: end to end: QA.
- [x] AC6: Empty state or remaining places with Load more; accessible selection controls: `stuck-drilldown.tsx:110-127` (empty state keeps `more`), `Empty` and `ProcessingDeliveries` stories; B1 fixed: the row checkbox is now named after the message preview and sender (`stuck-drilldown.tsx:172`), asserted by role and name in the `SelectedDeliveries` story (`stuck-drilldown.stories.tsx:83`). Narrow and wide layouts: end to end: QA.
- [x] AC7: Timelines keep dismisses, no duplicates, per-delivery transactions kept: `deliveryBatchAction` deduplicates IDs and runs each existing transactional use case in order (`packages/core/src/domain/messaging/delivery-batch-action.ts`); test: batch scenario in `dismiss-delivery.test.ts`; existing resend idempotency and Postgres race scenarios. `check`: the composition adds no query.

**Blocking**

None. B1 (round 1) is fixed in `e0432e8de`: the checkbox's accessible name is `Select delivery: <preview> from <sender>`, or `Select delivery to <place> (message loading)` while the message loads, never the raw delivery ID. The red commit `d4189dba7` adds the story assertion first; it passes now.

**Suggestions**
- `packages/console/features/health/ui/organisms/stuck-drilldown.tsx:172`: a message with an empty preview gives `Select delivery:  from <sender>`. A fallback such as `message.preview || 'message'` would read better; not blocking (follow-up).
- Round 1 suggestions still stand, unchanged by this round: a use case that throws mid-batch marks committed deliveries refused until the refresh (`delivery-batch-action.ts`); single-row Resend toast lost its place description (`use-undeliverable-actions.ts`); stories could assert `ReadOnly` hides selection and an all-hidden list with `more`.
- The page journey (held response, rows leaving before it settles, mixed outcome, read-only session, cross-place select all, phone width) is for QA, as `implementation.md` says.

**Looked at**
- correctness: the changed checkbox label (`stuck-drilldown.tsx:172`): both branches (message loaded and still loading), `placeName` reused from `health-view`, user text passed as a React attribute string (escaped), no state touched. The rest was settled in round 1 and is unchanged since `9e2209aae`.
- reuse-placement: the label reuses `placeName` and the row's existing `message` lookup; no new helper or duplicate.
- tests: at `95d0faee1` ran `vitest run --project '*:unit'` on health (console), `needs-attention.test.ts`, `dismiss-delivery.test.ts`, `resend-delivery.test.ts`: 4 files, 78 tests passed; `npm run test:stories -- stuck-drilldown.stories.tsx`: 15 passed, including `SelectedDeliveries` with the new name assertion (red in `d4189dba7`, green in `e0432e8de`). eslint on both changed files clean. `tsc -p packages/console` reports only `RouteContext` missing in two untouched route files (Next.js generated types not built in this worktree), nothing in the changed files.
- accessibility: the row checkbox now announces the message preview and sender, matching what the row shows; select-all, live count, status and alert roles unchanged from round 1.
- api: not applicable this round (no interface changed since round 1).
- project-rules: AGENTS.md conventions over the added lines of this round: house rules (npm, English, no em dashes: none), domain language (delivery: none), red commit precedes the `fix` commit (`d4189dba7` then `e0432e8de`: none), web layout (feature folder unchanged: none).

```yaml
decision: approve
blocking: []
```
