## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** 1c332a748bd7fc29849f48485cab802000d905c0

**Acceptance criteria**
- [x] AC1: one name for the assigned or serving trierarch's computer across crew request, Location and Delivery: `features/ship/services/ship-location.ts` (`shipLocationDescription`) used by `ship-header.tsx` MetaStrip, with `servedBy` passed from `ship-page.tsx`; tests `ship-location.test.ts` ("uses the assigned trierarch name...", "names the serving trierarch...") and story `ShipHeader/AssignedComputer` (crew request link, Delivery "Trierarch on computer-one silent" and Location all read `computer-one`, `label-one` absent). end to end: none (QA off)
- [x] AC2: link keeps its destination and status lines name the same computer: `TrierarchLink` unchanged (ID-based href), stories `AssignedComputer` (`local-path/<id>`) and `AssignedComputerWithoutPlugin` (`local-path/<id>`); the silent Delivery line in `AssignedComputer`; crew request status wording still reads `stage.trierarch.name`, the same name Location now shows. end to end: none (QA off)
- [ ] AC3: hand crew keeps its reported location: holds only when the ship has no assigned request (`ship-location.test.ts` "preserves the reported description...", story `HandCrewLocation`). A hand crew of a ship whose request is still assigned to a trierarch shows the trierarch's name instead: see B1.
- [x] AC4: a trierarch's own page shows no second computer name: `shipLocationDescription` returns null for `kind: 'trierarch'`; test "keeps only the kind for the trierarch own page" and story `ShipHeader/Trierarch` (`label-one` absent, `Other`, ship report and type visible). end to end: none (QA off)

**Blocking**
- **B1** `packages/console/features/ship/services/ship-location.ts:11`: when the serving side is not a trierarch (a pull lease, `by: null`, or `pluginWatcher`, `personApp`, ...) or not yet loaded, the function falls back to `ship.crewRequest?.assignedTo?.name` whenever the request is assigned, without checking who crewed the session. A hand crew of an assigned ship is reachable: argo (fleet:manage) gets a starting prompt for any ship in its reach that awaits crew, assigned or not (`packages/core/src/domain/registry/managed-or-assigned.ts:43-52`), for example after the assigned trierarch crashed and its lease ended. The request then holds `assignedTo: <trierarch>` and `crewedBy: argo` (decision 0029: crewedBy is derived from the open lease's claim), and the Location cell and the release confirm ("the session on <trierarch>") name the trierarch's computer while the session runs on the hand crew's own computer, so AC3 is not met and a wrong computer is named. Fix within the plan: name the assigned trierarch only when the crew request says that trierarch crewed the session (`crewRequest.crewedBy?.id === crewRequest.assignedTo.id`), or when `servedBy.kind === 'trierarch'`; otherwise keep `ship.location.description`. Add unit cases in `ship-location.test.ts` for an assigned request crewed by argo (servedBy undefined, null and `pluginWatcher`) returning the reported label, and set `crewedBy` to the trierarch in the existing assigned case and the `ASSIGNED_SHIP` story fixture.

**Suggestions**
- `packages/console/features/ship/state/ship-crew-request.tsx:178`: the release confirm's location now comes from `shipLocationDescription` with `servedBy`, but no test would fail if that wiring were reverted; the pure function is tested, so a test of the wiring is optional (no ShipCrewRequest harness exists today).
- `ship-location.test.ts`: the case named "preserves the reported description for hand crew, pull and plugin watchers" uses a ship with no crew request at all, so it does not exercise hand crew beside an assignment; B1's new cases cover that.

**Looked at**
- correctness: `shipLocationDescription` across every `ComputerSide` kind, null `by` (pull lease), way not loaded, no lease, no crew request, assigned request crewed by its trierarch or by argo, trierarch ship, uncrewed ship (`location: null`); the ship page's `useShipWay` source of `servedBy`; release confirm `sessionLocationOf`; `crewRequestStage`; decision 0029 and the starting prompt reach. One defect: B1.
- reuse-placement: the new helper is a pure function in `features/ship/services/`, the layer `requirements.md` planned (ship-page local; shared `LocationTag`, `shipWayView`/`messageWay` and historical delivery text untouched); searched the console for another helper naming a ship's computer from `assignedTo` or its location: none. `sessionLocationOf` now reuses it. No duplicates.
- tests: red commit `48cf524ae` precedes fix `a86c9ce5c`; the new assertions fail on revert (`label-one` absent in `Trierarch` and `AssignedComputer`). Ran at worktree HEAD `9036cca36` (code identical to `1c332a748`): `vitest run --project '*:unit' packages/console/features/ship packages/console/lib/crew-request`: 12 files, 264 passed, 0 failed; `vitest run --project console:stories ship-header.stories.tsx`: 60 passed, 0 failed. eslint on the six changed files: clean; `npm run typecheck --workspace @aeolus-fleet/console`: clean. Missing coverage for B1.
- accessibility: text-only change inside existing cells; no new interactive element, the crew request link keeps its name and href; no colour or focus change. Nothing found.
- api: not applicable (no endpoint, message, schema or public module changed; `ShipHeader` and `ShipCrewRequest` gain an optional internal `servedBy` prop, called from `ship-page.tsx` and stories only).
- project-rules: no project.md configured; AGENTS.md conventions checked one at a time over the added lines: em dashes: none; domain language: none; English: none; web layout (features/ship/services, state, ui): none; `(red)` test commit before `fix`: none; `vi.mock`: none; untyped `any`: none. No knowledge updates.

```yaml
decision: changes
blocking: [B1]
```
