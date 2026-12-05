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

## 🛠 Implementor (step 8, replan)

**Summary**

The authorized fleet.shipWay read now retains the ID of the open lease it already selected. The ship page correlates that ID with ShipDetail.currentLease before naming the current session after its trierarch or showing its Delivery row. During either refresh order, a different or unavailable lease falls back to the reported location and suppresses the stale Delivery row. The trierarch's own page keeps its own ship name. Both Release paths and Re-crew receive the same canonical session presentation. ShipActions and its dialogs/stories migrated to the current feature layout without altering the overview or Needs crew defaults.

**Acceptance criteria**

- [x] AC1: Actual ShipPageFor stories cover matching host-a/machine-a, Release and Re-crew from ShipActions, and the crew card's assigned and hand-crewed Release confirmations.
- [x] AC2: Actual ShipPageFor Trierarch Own Page story verifies the trierarch name instead of machine-a without any matching way.
- [x] AC3: Actual page stories cover both refresh orders, unknown trierarch, unavailable identity and No session. Core read tests and Postgres integration cover authorized open, ended and replacement leases and preserve the existing read reach.
- [x] AC4: Page stories verify the assigned-trierarch link remains ID-based, location kind, model, last seen, Idle and Received. Release On Phone passes. Existing ship-way unit scenarios preserve silent, busy, idle and waiting.

**How to verify**

- `npm run check:push`: final gate passed (323 integration cases, typecheck, lint, 7,575 unit tests and query plan check).
- Targeted core integration history, console-account and read-reach: 69 passing cases, including replacement lease and authorized ship-way snapshot.
- Console stories for the actual ship page and moved ship-actions organisms: 29 passing stories. The original stale-snapshot and raw-name regressions were observed failing before the page correction and passing afterwards.
- Open a crewed agent ship whose trierarch name and machine label differ. Check Location, Delivery, the crew-request link, both Release controls and Re-crew. During a replacement lease, verify the stale way does not identify the new session. Repeat on the trierarch's own page.

**End-to-end scenarios affected**

None. Existing identity-independent scenario behaviour is unchanged; end-to-end specs were not run during implementation.

**Notes for reviewer**

- B1: Compare non-null typed lease IDs, never names or response order.
- B2: Both on-page confirmation paths receive the same formatted location; other callers retain their reported-location default. ShipActions relocation is a standalone refactor commit.
- B3: The stories render ShipPageFor and exercise query snapshot transitions and real dialog controls, rather than testing only the formatter.
- B4: Canonical presentation lives in ship/services/session-presentation.ts. The generic location fallback lives in shared lib/location.ts because both features use it; no state-local formatter remains.
- Read contract: fleet.shipWay's non-null lease includes its existing typed ID; no scope or read reach change.

**Plans**

None: the Prisma projection returns the already selected ID, without changing or adding any query.

```yaml
decision: done
```
