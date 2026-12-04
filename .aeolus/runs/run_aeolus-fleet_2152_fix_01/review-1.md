## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** 72520d30c072f4869bceac2bc81d79f31698d16d

**Acceptance criteria**
- [x] AC1: one consistent name for the hosting computer when the trierarch name and reported label differ: `packages/console/features/ship/services/ship-location.ts:4` (the current lease's trierarch name replaces the reported description), wired in `ship-header.tsx:158` and `ship-page.tsx:159`; tests `ship-location.test.ts` (mismatched, matching) and story `HostedByTrierarch` (Location shows host-a, machine-a absent). The route wiring: end to end: QA.
- [x] AC2: trierarch link and states unchanged: `crew-request-card.tsx` and `ship-way.ts` untouched; story `HostedByTrierarch` asserts the ID-based href `/trierarchs/<id>`, the trierarch name and the silent line; `ship-way.test.ts` and `message-way.test.ts` pass. end to end: QA.
- [x] AC3: hand-crewed or unidentified keeps the reported location, nothing invented: `ship-location.ts:8-12` falls back to `ship.location`; `ship-location.test.ts` covers pluginWatcher, unavailable way, null location and null description.
- [x] AC4: a trierarch's own page names its computer by its ship title; title and labels untouched: `ship-location.ts:11` (`ship.kind === 'trierarch'`); `ship-location.test.ts` own-trierarch case; `ShipHeader` changes only the LocationTag input. end to end: QA.

**Blocking**
- none

**Suggestions**
- `packages/console/features/ship/ui/organisms/ship-header.tsx:158`: while `shipWay` is still loading, or if its read fails, an agent page shows the reported label and then switches to the trierarch name, while the crew request card already names the trierarch. Transient, or on a failed read only; worth a QA look, not blocking.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx:159`: no unit or story test fails if the `leaseBy` prop is dropped from the page; the stories pass it directly. QA's ship page scenario should cover the mismatched-name case (requirements.md Test data: host-a and machine-a).

**Looked at**
- correctness: `shipLocation` for every ComputerSide kind, null location and description, the status gate (location comes from the open lease, `list-fleet.ts:152`, so a released ship has none), the trierarch's own page, assigned versus actual trierarch (an assignment alone does not rename), the async load of `useShipWay` (same `fleet:read` scope as the ship read). No defect found.
- reuse-placement: searched `features/ship/services`, `lib/` and `components/` for an existing lease-to-computer-name helper (`holderWordsOf`, `message-way.ts:61`, `delivery-history.ts:58`, `gateway-reader.ts`); none returns a location. The pure logic sits in `features/ship/services`, the header only renders it, and the shared `LocationTag` is unchanged as the requirements asked.
- tests: `console:unit` for `ship-location`, `ship-way`, `message-way` and `gateway-reader`: 33/33 passed; `console:stories` for `ship-header.stories.tsx`: 59/59 passed (including `HostedByTrierarch` and `HostedByTrierarchPhone`), at 72520d30c072f4869bceac2bc81d79f31698d16d. The new unit tests fail if `shipLocation` is reverted to the reported location. Lint of the changed files is clean; console `tsc` shows only the `RouteContext` errors that need `next typegen`, none in changed files.
- accessibility: a text change inside the existing LocationTag only; no new interactive element, focus or role; a phone viewport story was added. Nothing found.
- api: not applicable (no endpoint, schema or shared contract changed; `ShipHeader` gains an optional prop).
- project-rules: AGENTS.md conventions over the added lines, one at a time: no em dashes: none; domain language (computer, trierarch, lease; no machine in new copy or names): none; feature layout (logic in services/): none; no `any` or eslint-disable: none.
