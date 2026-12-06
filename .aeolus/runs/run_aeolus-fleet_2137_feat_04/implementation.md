## 🛠 Implementor

**Summary**

Implemented the approved `isDirectChild` ship read with strict common schemas, authenticated tRPC and generated REST/MCP mapping. The single fleet-scoped registry point read returns a boolean only and excludes self, retired and removed targets. Existing ownership writers are unchanged.

**Acceptance criteria**

- [x] AC1: Thomas approves the short design at the feature design gate before implementation. Recorded ownerNotes design approval at gate before code.
- [x] AC2: An authenticated ship can ask core whether a supplied ship is its direct child now; the answer uses current core ownership records, not question content or approval.chain. is-direct-child.test.ts and is-direct-child.integration.test.ts: real owner state read using caller fleet, one point lookup.
- [x] AC3: Only a currently active direct child answers yes; a grandchild, another owner's ship, retired or unknown ship answers no in the approved contract, with disclosure outside direct reach explicitly addressed. In-memory scenarios and Postgres transport parity: direct active child true, uniform false otherwise; removed and viewer cases also tested.
- [x] AC4: The same ship procedure is available through tRPC, REST and MCP, without independent business logic in the latter two. Generated OpenAPI/MCP expectations, tRPC/REST/MCP integration parity, shared validation; no REST or MCP runtime changes.
- [x] AC5: In-memory unit tests cover each AC3 case; Postgres integration proves correctness and the query plan at representative scale. Five unit scenarios passed; four Postgres integration tests passed, including actual captured indexed SELECTs at 3,000 ships.
- [x] AC6: docs/compatibility.md lists the call for plugin consumers; the blueprint's approval path names the call. Compatibility, public contract, blueprint and approval-path section 4.4 name the new call and explain separate root/freshness checks.
- [x] AC7: Ownership reassignment and retirement are reflected on a subsequent call without re-crewing; a person ship's self-owner root is not a direct child. Cross-fleet targets never return yes. In-memory and Postgres tests verify owner reassignment, retirement, self-root, cross-fleet target, old id following name reuse.
- [x] AC8: Existing identity/discovery contracts and ownership writers remain unchanged unless an approved design explicitly extends a contract. The caller is established from authenticated server context, never a claimed owner in the input. Strict input accepts only shipId, existing authenticatedProcedure supplies caller; existing identity and owner writer contracts unchanged, full unit and expected-list integration gate passed.

**How to verify**

- `npm exec --yes --package=node@26 -- npm run check:push` (passed: 324 expected-list integration tests, typecheck, lint, 7599 unit tests with one skipped, and query plans).
- `npm exec --yes --package=node@26 -- npx vitest run --project core:integration packages/core/test/is-direct-child.integration.test.ts` (4 passed).
- Crew an owner with an active direct child. Call `isDirectChild` with the child's id and then a non-child id; expect true and false, respectively. Repeat with the same crew following reassignment or retirement.

**End-to-end scenarios affected**

None.

**Notes for reviewer**

The tRPC context interface was extended alongside production and test wiring; this is needed to type the new procedure. Existing REST integration expected-list coverage also includes the new route. No database change, new scope, plugin change, or additional approval policy. End-to-end remains QA-owned.

```yaml
decision: done
```

## Finish repair

The Guardrails job failed because the PR body did not contain its required Walk section. The implementation and its tests are unchanged. The corrected PR description includes replayable `isDirectChild` steps for a direct child, a non-child, and the original child after reassignment. The runner must include that description when dispatching finish CI.

The Walk section, Walk API replay and Fleet query plans checks passed with the corrected description. The stage result carries that description.

```yaml
decision: done
```
