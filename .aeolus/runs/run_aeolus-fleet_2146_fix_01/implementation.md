## 🛠 Implementor

**Summary**

Added regression coverage for nonempty approval problem snapshots at assignment and release, ordered reads, and full timestamp titles. Shared the card Note presentation without live alerts for historical problems. Centralized inline relative-time casing without changing the standalone formatter. No approvals policy or domain production code changed.

**Acceptance criteria**

- [x] AC1: `report-crew-status.test.ts` seeds stale approvals directly into the unassigned request and checks assignment clears them; a separate test reports nonempty problems before removing the request and checks the releasing transition. Existing Postgres integration coverage and the added fleet-list unit assertion verify ordered reads. Chromium's `ApprovalsAnswerNotCounted` story verifies that the complete sequence renders in that order, and `ApprovalsAskingFailed` checks the last-occurrence datetime and the full title, including nonzero seconds. The full report-to-browser E2E scenario is not added by this stage: the implementor role reserves new E2E scenarios for QA. The existing integration and browser story together cover the two boundaries; `ShipCrewRequest` forwards the request's approvals unchanged.
- [x] AC2: Historical lines reuse Note, retain their attention styling, wrapping and test IDs, and are static notes instead of alerts. The two-problem story asserts no alert in the Approvals row.
- [x] AC3: `inlineRelativeTime` is the only lowercasing branch and all former equivalents call it. Unit tests cover standalone and inline casing, minute/hour and absolute formats, recent activity, model confirmation and report changes; the existing ping and report tests cover their inline copy.
- [x] AC4: Existing crew request and machine card stories pass (57 stories), including both problem kinds, unknown and empty approvals, counts, links, cause wording, and Guard layout.

**How to verify**

- `npm run check:push`: passed; 323 database expected-list integration tests, typecheck, lint, 7,581 unit tests passed with one skipped, and query plans passed.
- `npm exec --yes --package=node@26 -- node ./node_modules/vitest/vitest.mjs run --project 'core:integration' crew-request.integration.test.ts`: 25 passed.
- `npm exec --yes --package=node@26 -- node ./node_modules/vitest/vitest.mjs run --project 'console:stories' crew-request-card.stories.tsx machine-card.stories.tsx`: 57 passed.
- Sign in as operator and open a ship with an assigned crew request. The Approvals row shows reported problems newest first; inspect the relative timestamp's title to see the last occurrence to the second.

**End-to-end scenarios affected**

- None deliberately changed. New real-report-to-page scenario is reserved for QA by the role; existing integration and rendered story tests cover ordered read and rendering separately.

**Knowledge updates**

None.

**Notes for reviewer**

The assignment and release rules already existed, so the lifecycle work is regression coverage only. The new formatter uses a separate two-argument helper to satisfy the repository's max-params rule. The first unit red run failed on the lowercase casing assertion. No Prisma query changed. The preexisting ApprovalsEachFailedCheck story emitted duplicate-key warnings in its fixture on the verbose story run; it passed and is outside this presentation change.

```yaml
decision: done
```

## Finish CI repair

**Summary**

Guardrails failed only at the Walk section check because PR #2174 had a draft placeholder body. The PR now contains the required Walk, including the ordered Approvals row and full timestamp hover. No source or guardrail change is necessary.

**How to verify**

- The Walk section check against the current PR body and merge base: `Walk section: ok`.
- The configured unit project: 535 test files passed, 7,581 tests passed, 1 skipped.

**Notes for reviewer**

The existing acceptance criteria, independent review evidence and end-to-end coverage are unchanged. This commit records the PR metadata repair as the finish-stage work; the stage result is committed separately.

```yaml
decision: done
```

## Finish repair verification after send-back (step 10)

The remote run branch includes the earlier Walk repair and step 9 result. The PR body still contains the ordered Approvals and timestamp-hover Walk. The Guardrails Walk check against the failing CI run's base passes with that live PR body. The configured unit project was rerun: 535 files passed, 7,581 tests passed and 1 skipped. No further source or guardrail modification is needed.

```yaml
decision: done
```
