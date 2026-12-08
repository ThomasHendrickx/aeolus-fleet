## 🔍 Analyst

**Problem statement**
An operator looking at a ship can see two different names for a single computer because the summary combines the assigned or serving trierarch's ship name with the lease's separately reported location description. The result makes it look as though two computers are involved even when the same trierarch serves the session.

**Acceptance criteria**
- [ ] AC1: On a ship page where the assigned or serving trierarch is called host-a and the same computer is reported as machine-a, the computer is identified by one consistent name throughout the current ship summary: crew request, Location and Delivery (where present). _(ticket; reworded for testability)_
- [ ] AC2: The computer's link still opens the same machine (or trierarch ship if the plugin is absent), and silent/starting/restarting/releasing messages identify the same computer consistently without losing their status. _(added, must)_
- [ ] AC3: A hand-crewed ship or a ship without a known serving trierarch continues to display its reported location, including an OTHER description; no session, plugin-watcher and pull states retain their existing meaning. _(added, must)_
- [ ] AC4: A trierarch ship’s own page does not present its own reported computer label as a second computer name beside its ship name; the location kind and neighbouring model, activity, report and timing fields remain available. _(added, must)_

**Out of scope**
- Changing a trierarch's actual ship name, machine label, fleet record, crew assignment or identity. These are presentation changes, not changes to machine identity.
- Changing location text in the fleet overview, squadron member tables, or Trierarchs detail/list pages; their independent presentation is not the ship-page defect. Keep shared LocationTag behavior unchanged unless needed by this feature.
- Rewriting historical event text, request machine-label filter chips (placement criteria, not the actual computer), or the wider redesign in #2151.

**Relevant code**
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: composes ShipHeader, ShipCrewRequest and the ship way; already reads the way and machine list.
- `packages/console/features/ship/ui/organisms/ship-header.tsx`: MetaStrip passes the unmodified location description to LocationTag separately from the crew request and Delivery slot. A trierarch's title also names the ship.
- `packages/console/features/ship/state/ship-crew-request.tsx`: resolves the assignment via crewRequestStage; already matches assigned trierarch ID against machine shipId for login information. Its sessionLocationOf also names the location in the release flow.
- `packages/console/features/ship/ui/organisms/crew-request-card.tsx`: TrierarchLink displays stage.trierarch.name and links by ID; explanatory text for session states also uses it.
- `packages/console/features/ship/services/ship-way.ts` and `.../message-way.ts`: use ComputerSide.trierarch.name in current holder and silent lines. The ID, not a comparison of strings, identifies the computer. The existing WayMachine list is matched by shipId.
- `packages/console/components/molecules/location-tag.tsx`: existing props-only rendering of location kind and optional description; supports omitting the description without changing shared formatting.
- `packages/core/src/domain/registry/lease.ts`: an OTHER location has a nonempty description, unlike other location kinds. Keep this stored field and contract unchanged.
- `packages/console/lib/trierarch-plugin-schemas.ts`: machine has its trierarch shipId and name. No need to infer identity by comparing user-visible names.
- `docs/design/README.md`, ShipHeader: Location and Delivery appear in the meta strip; keep them meaningful.

**Reach**
- ShipHeader, MetaStrip and ShipCrewRequest: `local-path/[shipId]`; direct callers are ShipPage and ShipHeader stories (`ship-header.stories.tsx`, `ship-header-plugin-reads.stories.tsx`); `e2e/ship-page.e2e.test.ts`, `e2e/request-crew.e2e.test.ts`, `e2e/trierarch-kind.e2e.test.ts`.
- CrewRequestCard: ShipCrewRequest and `crew-request-card.stories.tsx`; regression for assigned running, starting, stopped and releasing states plus plugin-off links.
- shipWayView: ShipPage and ShipHeader stories; `ship-way.test.ts`. holderWordsOf is also used by messageWay (MessageSheet); `message-way.test.ts`, delivery behavior in `e2e/ship-page.e2e.test.ts`. Prefer a ship-page-local display choice so historic message delivery wording is not unintentionally changed.
- LocationTag: ShipHeader, FleetTable (fleet overview), MemberList (squadron detail), MachineCard and MachineDetail (Trierarchs list/detail). `location-tag.stories.tsx`, `e2e/fleet-bar-and-sort.e2e.test.ts`, `e2e/ship-page.e2e.test.ts`. Existing shared component supports a null description; do not change the generic rendering for other consumers.
- The ship page's existing release confirmation should not reintroduce the alternate computer name when displaying the known trierarch, and must still work for hand crew.

**How to reach it**
Sign in to the console as an operator, open Fleet overview, then open a ship crewed by the trierarch; inspect its crew request card, Location cell and Delivery row. Open the trierarch's own ship page too. Check the same page with the plugin unavailable or without a trierarch assignment.

**Test data needed**
- Signed-in operator, local database and web test harness: existing in `e2e/ship-page.e2e.test.ts`.
- A trierarch ship named host-a and a crewed agent with a lease reporting OTHER / machine-a, with crew assignment and/or lease serving side identifying the same trierarch ship ID: created, via existing fleet test setup and registration/crew lifecycle fixtures. The existing fake trierarch plugin in `e2e/support/fake-trierarch-plugin.ts` can supply machine data.
- A hand-crewed agent with an OTHER description, and a trierarch with/without a current report: created with the same fixtures. No real machine or personal data required.
- A silent serving trierarch, equal-name and plugin-unavailable cases: created using the existing test clock and mocked plugin fixtures.

**Designs**
- No linked design for this concrete defect. #2151 is context, not a requirement to redesign the page. Keep the existing ShipHeader layout and current accessible link.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```