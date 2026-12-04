## 🛠 Implementor

**Summary**
The ship page named the session's computer two ways: the Location cell (and the crew request's release confirm) by the description the session reported, the crew request card and the Delivery row by the trierarch ship. A new pure rule, `sessionComputerOf` (`packages/console/features/ship/services/session-computer.ts`), names the computer once: the ship's own name on a trierarch's page, the trierarch's name when the open lease says a trierarch serves the session, otherwise the reported description. `ship-page.tsx` derives it from the ship and its way and hands it to `ShipHeader` (Location cell) and `ShipCrewRequest` (release confirm). `LocationTag`, `holderWordsOf`, the crew request card, links and stored data are unchanged.

**Acceptance criteria**
- [x] AC1: `session-computer.test.ts` "names the computer by its trierarch ship, host-a, not by the machine-a its session reported"; the header and release confirm use it, the crew card and Delivery row already name host-a.
- [x] AC2: `session-computer.test.ts` "names a trierarch's own computer by its ship name, not by its location description".
- [x] AC3: `session-computer.test.ts` "keeps the reported location description while no trierarch serves the session" and "names no computer for a ship no session crews, nor for a session that reported no description". Only the lease's own trierarch is used, never a crew assignment, so a different computer is not conflated.
- [x] AC4: links (`TrierarchLink` by id), the way lines, kind, model and last seen are untouched; existing ship unit tests (263) and the full unit suite (7573) pass. Desktop and mobile layout: end to end, QA.

**How to verify**
`npm run test:unit -- packages/console/features/ship/services/session-computer.test.ts`. In the console, open an agent ship crewed through a trierarch whose name differs from the machine description: the Location cell reads `<Kind> · <trierarch name>`, matching the crew card and the Delivery row; Release names the same computer. Open the trierarch's own page: Location names the trierarch.

**End-to-end scenarios affected**
none

**Notes for reviewer**
- The Release dialog of `ShipActions` (`features/ship-actions`, still in the old layout) also names the session by its reported description. Touching it would move the feature to the new layout, beyond this fix; follow-up.
- Until the way loads, the Location cell shows the reported description, as before.
- The `sessionComputer` prop on `ShipHeader` and `ShipCrewRequest` is optional and falls back to the reported description, so stories and other callers are unchanged.
