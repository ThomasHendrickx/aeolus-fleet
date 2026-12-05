## 🛠 Implementor

**Summary**

Retain the fleet's configured retention setting in the fleet-manager read result alongside effective days and the history cutoff. The Overview Limits section remains hidden for entirely inherited unset limits, but appears when retention is set explicitly to unlimited. Existing wording, meters and enforcement stay unchanged.

**Acceptance criteria**
- [x] AC1: With ship and daily-message quotas unset, explicitly setting fleet retention to unlimited while installation default is 30 days shows Limits and the exact line Finished history is kept for good; both existing meters say No limit. Named console unit regressions for visibility, kept-for-good wording and no-limit meter state; common schema and core read regressions passed. ExplicitUnlimitedRetention card story added for CI.
- [x] AC2: With quotas unset and retention following an unset installation default, Limits remains absent. Named console unit shows nothing when all limits are inherited and unset; core read test returns default/null distinctly.
- [x] AC3: With quotas unset, inherited 30-day retention and a fleet override of 1 day show their corresponding text; setting retention back to default restores 30 days. Core read test and limits.integration.test.ts passed for explicit null, own one day and restored 30-day default; named retentionLine unit covers day/days.
- [x] AC4: Existing quota meters, reached-limit notices, access-dependent account link and kept-history cutoff remain unchanged. Named limits unit tests and 98 related integration tests passed, including quota boundaries, REST retention, history pruning and indexed-read regression; existing account link stories remain unchanged.

**How to verify**

- `npm run test:unit`: 7,572 passed and one skipped.
- `npm run check:push`: green (database expected lists, typecheck, lint, units and query-plan check).
- Related Postgres integration regressions: `rest.integration.test.ts`, `limits.integration.test.ts`, `installation-fleet-plan.integration.test.ts`, `history-pruning.integration.test.ts`: 98 passed.
- On Fleet overview, set installation retention to 30 days then fleet retention to 1 day, unlimited and back to default, with both quotas unset. Check Limits and the matching retention text. The inherited unset case stays hidden.

**End-to-end scenarios affected**

- `console-limits.e2e.test.ts`: extend configuration transitions to explicit unlimited and back to default → for QA. No end-to-end spec was run or added.

**Knowledge updates**

None.

**Notes for reviewer**

- Breaking: the `fleet.limits` output now requires `retention.setting`; effective `days` and `keptFrom` are unchanged.
- The existing fleet limit resolver supplies provenance from the same two settings reads; no migration, additional query, or change to enforcement.
- The new explicit unlimited story documents the exact text and both No limit meters. Storybook and end-to-end are left to CI/QA.

```yaml
decision: done
```

## Fix: review B1

**Summary**

Updated `docs/blueprint.md` to describe when Limits remains visible for explicit fleet retention, including kept for good, and when inherited unset retention hides it. Updated `docs/architecture.md` to describe the required configured retention setting alongside effective days and keptFrom.

**Acceptance criteria**

AC1 to AC4 remain met by the implementation and existing tests. No product code or tests changed.

**How to verify**

`npm run check:push` passed: 322 database tests, typecheck, lint, 7,572 unit tests passed (one skipped), and query plans.

**End-to-end scenarios affected**

None beyond those already listed above.

**Notes for reviewer**

B1 fixed. No deviations or follow-ups.

```yaml
decision: done
```

## Fix: size check

Moved the shared retention schemas and type into the fleet schema module, which the installation schema already depends on indirectly. Removed the separate retention schema file and barrel addition. The shape, exports through the public barrel, behavior, tests and B1 documentation are unchanged.

**How to verify:** `npm run check:push` passed (322 database tests, typecheck, lint, 7,572 unit tests passed and one skipped, query plans).

```yaml
decision: done
```

## Fix: verification retry

B1 remains resolved by the blueprint and architecture documentation commit. No product code or tests changed in this retry. The original behavior was implemented red-first in d5c5e6bc3 and 410ff0bce; the later schema relocation ba9756a1c preserves the behavior.

**How to verify:** Installed locked dependencies with the profile's install command, then `npm run check:push` passed: 322 database tests, workspace typecheck, lint, 535 unit test files (7,572 passed, one skipped), and query plans. End-to-end verification remains QA's responsibility.

```yaml
decision: done
```

## Fix: repeated checker rejection

The runner again rejects ba9756a1ce under redFirst because it changes production paths with no preceding red commit for that refactor, and the result names no redTestFiles. Step 7 verified the unchanged product tree successfully. B1 remains fixed. Following the Lead's decision, stop and escalate the repeated checker rejection rather than rewrite history or modify product code.

```yaml
decision: blocked
```
