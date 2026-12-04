## 🔍 Analyst

**Problem statement**

The console ship page presents a session's reported machine description as its location, but names the same physical computer by its trierarch ship identity in crew and delivery information. If those strings differ, an operator sees two apparent computers. Use the established trierarch ship name when the identity of that computer is known; keep useful location information when no such identity is known.

**Acceptance criteria**
- [ ] AC1: On a ship page where the current session's computer has trierarch ship name host-a and location/machine description machine-a, the computer is identified by one consistent name, host-a, across the current location, crew request and delivery information; machine-a is not presented as a second computer. _(ticket)_
- [ ] AC2: A computer's own trierarch ship page likewise does not introduce a second computer name via its location description when that description differs from its ship name. _(added, must)_
- [ ] AC3: When there is no known trierarch for a session, its existing location description or location kind remains visible; when uncrewed the existing No session indication remains. A different computer is not conflated with the current one. _(added, must)_
- [ ] AC4: Crew request links still open the assigned trierarch's machine/ship by its ID, and delivery state (silent, busy, idle, waiting) and location kind, model and last-seen information remain intact and readable on desktop and mobile. _(added, must)_

**Out of scope**
- Renaming trierarch ships or changing stored session location data, machine label selectors, crew assignment, or server/API contracts.
- Redesigning the ship page (#2151), other screens, or rewriting historical event payloads. These are not the current computer's presentation; preserve distinctions for past sessions on different computers.

**Relevant code**
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: knows the ship, current lease way, crew assignment and machine list; composes the header, crew card and message sheet. Suitable boundary for deriving consistent current-location presentation without changing stored data.
- `packages/console/features/ship/ui/organisms/ship-header.tsx`: Location cell currently renders raw ship.location.description and the surrounding model, last-seen, activity and delivery information.
- `packages/console/components/molecules/location-tag.tsx`: existing shared location-kind/description display; can use a presentation-only description without changing the generic component or erasing the kind.
- `packages/console/features/ship/ui/organisms/crew-request-card.tsx`: assigned trierarch link and lifecycle status words use stage.trierarch.name; link uses the stable id.
- `packages/console/features/ship/services/ship-way.ts` and `message-way.ts`: current lease delivery and silence text use the trierarch Party.name; the machine status lookup uses the id. Preserve those semantics.
- `packages/console/features/ship/state/ship-crew-request.tsx`: release confirmation currently derives its session location from ship.location.description; check consistent presentation in this on-page dialog too. `packages/console/lib/crew-request.ts` projects assignedTo into the current assigned stage.
- `packages/console/lib/fixtures/ship-page.fixtures.ts` and `packages/console/lib/fixtures/machines.fixtures.ts`: existing fixtures provide independently named machine/location and trierarch data.

**Reach**
- ShipHeader / current-location presentation: ship detail route `/ships/[shipId]` on all ship tabs and kinds, including agent, hand crew, uncrewed, and trierarch itself; covered by `e2e/ship-page.e2e.test.ts`, `e2e/trierarch-kind.e2e.test.ts`, `ship-header.stories.tsx` and `ship-header-plugin-reads.stories.tsx`.
- CrewRequestCard / ShipCrewRequest: ship detail route, assigned lifecycle states and release dialog; existing `crew-request-card.stories.tsx`, `e2e/request-crew.e2e.test.ts`, and `packages/console/lib/crew-request.test.ts`.
- ShipWayView: ship page delivery line; `ship-way.test.ts`, `ship-way-lines.stories.tsx`, `ship-header.stories.tsx`. Its existing holderWordsOf is shared with the MessageSheet; do not globally rewrite that helper because those consumers already use trierarch ship names.
- LocationTag is shared elsewhere (fleet list and other detail views); keep its generic behaviour unchanged. Its consumers can continue supplying their existing data.

**How to reach it**

Sign in to the console, open Fleet overview and choose a crewed agent with an assigned trierarch (or open its `/ships/[shipId]` detail URL). Compare the Location cell, crew card and Delivery row; open the linked trierarch and exercise the release confirmation without actually releasing. Also open the trierarch's own ship page. Exercise hand-crewed and awaiting-crew pages.

**Test data needed**
- Current trierarch Party with ship name host-a, location description machine-a, matching current lease and assignment IDs: created in the automated console test using the existing ship-page fixtures/crew setup.
- Same-name and null-trierarch cases, uncrewed ship, distinct trierarch identities, and silent trierarch: created using existing fixture factories or test setup.
- Existing ship-page interaction stories and end-to-end console fixture setup; no real machine or secret needed.

**Designs**
- None linked in the supplied task; #2151 is contextual, not a request to redesign. Preserve existing layout, accessible link semantics, icons and status labels.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```