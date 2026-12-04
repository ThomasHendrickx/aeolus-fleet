## 🔍 Analyst

**Problem statement**

Console users inspecting a ship can read the trierarch's addressing name and the reported computer description as two computers even when they describe the same host. The current ship header renders these names separately without reconciling their identity.

**Acceptance criteria**
- [ ] AC1: On a crewed ship page, when a trierarch's ship name and the label reported for that same computer differ, the current hosting computer is presented under one consistent name, not as two computers. _(ticket, reworded for testability)_
- [ ] AC2: The assigned trierarch link still opens the correct trierarch or ship by its ID; running, restarting, silent and releasing states remain intelligible without introducing a second name for that same computer. _(added, must)_
- [ ] AC3: A ship crewed by hand or without an identified trierarch still shows available location information; unknown or absent location does not become an invented computer name. _(added, must)_
- [ ] AC4: The trierarch's own ship page does not present its own reported computer label as a second named computer; the actual ship title, other genuinely distinct ship names, and user-assigned labels remain intact. _(added, must)_

**Out of scope**
- Changing fleet ship names, machine reports, crew placement, user-defined labels, database or API contracts.
- Redesign of the ship page (#2151) beyond what is necessary to present one computer consistently.
- Other pages and stored historical event contents, unless a shared presentation change would regress them; avoid changing the generic location component.

**Relevant code**
- `packages/console/features/ship/ui/organisms/ship-header.tsx`: ship title and MetaStrip LocationTag render ship.name and lease location independently; the Delivery area is separately populated with the way.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: combines the ship detail, crew request card and ship way; the way lease already identifies its actual trierarch by ID. Inspect the current lease versus assignment before associating identities; an assignment alone is not proof of the current host.
- `packages/console/features/ship/services/ship-way.ts`: current delivery trierarch name and silence line, keyed by trierarch ID.
- `packages/console/features/ship/ui/organisms/crew-request-card.tsx` and `state/ship-crew-request.tsx` in the same feature: assignment text, named link and status copy; link destination uses ID, not display name.
- `packages/console/components/molecules/location-tag.tsx`: generic kind and description, already accepts an omitted description. Scope any suppression or normalized display to the ship-page presentation rather than changing every use.
- `docs/blueprint.md` domain glossary and decision 0050 distinguish the trierarch ship from the computer; use “computer” in user-facing copy. Existing ship-way tests and crew request link establish the trierarch ship name as the consistent display name for a known trierarch. Where no trierarch is known the reported description is the fallback.
- Reuse search: existing LocationTag, shipWayView, holderWordsOf, crewRequestStage, and TrierarchLink cover formatting, identity, and navigation. No new data contract or name-string comparison is warranted.

**Reach**
- ShipHeader / MetaStrip: ship detail route `/ships/[shipId]`; tests `packages/console/features/ship/ui/organisms/ship-header.stories.tsx`, `e2e/ship-page.e2e.test.ts`.
- shipWayView: same route through ShipWayLines; `packages/console/features/ship/services/ship-way.test.ts`. Its shared holderWordsOf also feeds message delivery sheets through messageWay; keep shared delivery wording unchanged or cover `packages/console/features/ship/services/message-way.test.ts` if touched.
- CrewRequestCard / ShipCrewRequest: ship detail route; `packages/console/features/ship/ui/organisms/crew-request-card.stories.tsx`, `e2e/request-crew.e2e.test.ts`.
- LocationTag (shared, prefer unchanged): fleet overview FleetTable, squadron MemberList, Trierarchs MachineCard and MachineDetail, ship header. Existing adjacent component stories exercise them. Changes localized to ship-header props avoid regressions to those callers.

**How to reach it**
Sign in to the console with fleet read access, open the fleet overview and select a ship with a trierarch-crewed session (and then that trierarch's own ship via its ship link). Observe its Location, Delivery and crew request status. Repeat with a manually crewed ship and an uncrewed ship.

**Test data needed**
- A trierarch with ship name host-a, actual computer description machine-a, and a crewed agent with that trierarch as current lease holder and assigned crew, plus a matching-name case and another distinct trierarch: created using test fixtures and existing fleet setup, not actual computers.
- Silent, active, and restarting/releasing variants: created with existing ship-way and crew request fixtures; fake trierarch plugin available in `e2e/support/fake-trierarch-plugin.ts`.
- Hand-crewed and uncrewed agents: existing fixtures; use an OTHER location with a description where using real claim APIs (the core claim validator only permits descriptions for OTHER).

**Designs**
- None supplied. #2151 is context for the review; preserve existing layout and controls. Existing current tests and component stories are the baseline.

**Decision:** analyzed

size: standard
