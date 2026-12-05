## 🧐 Reviewer (round 2)

**Verdict:** approve
**Commit:** 14a83785b8753cbde288e9f69a83070319335f31

**Acceptance criteria**
- [x] AC1: one name for the assigned or serving trierarch's computer across crew request, Location and Delivery: `features/ship/services/ship-location.ts` (`shipLocationDescription`) used by `ship-header.tsx` MetaStrip; tests `ship-location.test.ts` ("uses the assigned trierarch name...", now with `crewedBy: COMPUTER`, and "names the serving trierarch...") and story `ShipHeader/AssignedComputer` (fixture now crewed by the trierarch). end to end: none (QA off)
- [x] AC2: link keeps its destination and status lines name the same computer: stories `AssignedComputer` and `AssignedComputerWithoutPlugin` (ID-based hrefs, silent Delivery line), untouched by the fix round; crew request status wording reads `stage.trierarch.name`, the name Location shows. end to end: none (QA off)
- [x] AC3: hand crew keeps its reported location: `ship-location.ts:11-15` names the assigned trierarch only when `crewRequest.crewedBy.id === assignedTo.id` (both ship ids, `packages/common/src/schemas/crew-request.ts:87,95`); test "preserves the reported location when argo hands crews an assigned ship" (servedBy undefined, null and `pluginWatcher` all return `label-one`), the no-request fallback case, and story `HandCrewLocation`. end to end: none (QA off)
- [x] AC4: a trierarch's own page shows no second computer name: `shipLocationDescription` returns null for `kind: 'trierarch'`; test "keeps only the kind for the trierarch own page" and story `ShipHeader/Trierarch`. end to end: none (QA off)

**Blocking**
- none. B1 (round 1) is fixed in `2900fb625`, with its red test in `aa6e6819b` before it.

**Suggestions**
- `packages/console/features/ship/state/ship-crew-request.tsx:178`: still no test of the release confirm's wiring to `shipLocationDescription` (carried from round 1, optional).

**Looked at**
- correctness: fix-round diff `1c332a748..14a83785b` (three files under packages/console): the new branch in `shipLocationDescription` for every case: served by a trierarch, assigned and crewed by that trierarch, assigned and crewed by argo (servedBy undefined, null, pluginWatcher), assigned but not yet crewed (`crewedBy: null`, reported description), no request, trierarch ship, `location: null`. `crewedBy` and `assignedTo` are both `{ id: ShipId, name }` in the crew request schema, so the id comparison is sound. B1 fixed; no regression.
- reuse-placement: the change stays inside the existing pure helper in `features/ship/services/`; no new symbol. Nothing found.
- tests: red commit `aa6e6819b` adds the argo hand-crew case (fails on the round-1 code, which returned `computer-one`) before fix `2900fb625`; assigned test and `ASSIGNED_SHIP` story fixture now set `crewedBy` to the trierarch. Ran at worktree HEAD `723764c9a` (code identical to `14a83785b`): `vitest run --project '*:unit' packages/console/features/ship packages/console/lib/crew-request`: 12 files, 265 passed, 0 failed; `vitest run --project console:stories ship-header.stories.tsx`: 60 passed, 0 failed. eslint on the three changed files: clean; `npm run typecheck --workspace @aeolus-fleet/console`: clean.
- accessibility: no UI markup changed in the fix round (text source only); nothing found.
- api: not applicable (no endpoint, message, schema or public module changed).
- project-rules: no project.md configured; AGENTS.md conventions checked one at a time over the fix round's added lines: em dashes: none; domain language: none; English: none; web layout: none; `(red)` test commit before `fix`: none; `vi.mock`: none; untyped `any`: none. No knowledge updates.

```yaml
decision: approve
blocking: []
```
