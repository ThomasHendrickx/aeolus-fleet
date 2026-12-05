## 🔍 Analyst

**Problem statement**

Fleet managers reading a ship's Timeline see a trierarch-crewed session described by its reported location, even though the ship summary, crew request and Delivery identify the same computer by the trierarch ship name. The same inconsistency occurs on the trierarch's own Timeline. The timeline should identify the computer consistently without losing the meaning of older claims.

**Acceptance criteria**

- [ ] AC1: On a ship crewed by a trierarch named `host-a` whose session reports a different location description `machine-a`, the claim timeline row reads "Claimed by a session on host-a", consistent with the summary's Location, crew request and Delivery. _(ticket, reworded for testability)_
- [ ] AC2: On that trierarch's own ship page, its own claim row names `host-a`, not the separately reported `machine-a`. _(ticket, reworded for testability)_
- [ ] AC3: A hand-crewed ship with a reported description continues to show the description; when there is no description it continues to show the location kind. A pending assignment alone does not turn a hand claim into a trierarch claim. _(added, must)_
- [ ] AC4: After release and a subsequent claim on a different computer or by hand, earlier retained claim rows remain attributable to their own claims, rather than being relabelled with the ship's current computer. The result remains correct when older rows are loaded using pagination. _(added, must)_
- [ ] AC5: Timeline ordering, ordinary claim icon/tone and non-claim rows remain unchanged; the history read remains fleet-scoped, bounded and respects its existing read reach. _(added, check)_

**Out of scope**

- Changing lease registration, reported location values, assignment, delivery routing, permission policy, event retention, or unrelated timeline sentences.
- Redesigning the ship header, crew request or Delivery panel: those are already consistent and serve as the comparison for the fix.

**Relevant code**

- `packages/console/features/ship/services/timeline-sentence.ts`: `claimedWhere` reads only ShipClaimed details.locationDescription, then location kind; no trierarch identity is considered. `timeline-sentence.test.ts` already tests the reported-description and kind fallbacks.
- `packages/console/features/ship/services/ship-location.ts`: `shipLocationDescription` prefers a trierarch delivery side and a confirmed assigned trierarch over reported labels, and suppresses duplicate location description on a trierarch's own page. Existing tests define the naming/fallback behavior.
- `packages/core/src/domain/registry/ship.ts` and `claim-ship.ts`: agent claim writes ShipClaimed with lease ID, location and harness, but no computer party. `leases.ts` records operator takeover claims separately.
- `packages/core/src/adapters/prisma/registry.ts`: existing `crewedByOfShip` resolves current lease provenance from the last StartingPromptIssued event for the ship at or before lease start. `starting-prompt.ts` writes the issuing actor. Reuse the established provenance semantics for an individual claim rather than relying on the current assignment. `packages/core/src/adapters/prisma/history.ts` already pages events and resolves parties in batches. Investigate claim-time attribution using retained events and ship kind; no invented computer name if evidence is absent. Preserve the recorded raw description.
- `packages/core/src/domain/shared/history.ts`, `read-ship-timeline.ts`, `packages/common/src/schemas/history.ts`: existing timeline projection, response contract and read-reach checks.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`, `packages/console/features/ship/ui/organisms/ship-timeline.tsx` and `packages/console/lib/ship.ts`: same paged timeline renderer for both agent and trierarch ship pages, along with summary and Delivery reads. No separate trierarch timeline widget.
- `docs/blueprint.md` ShipClaimed event and `docs/decisions/0010-leases-without-heartbeats.md`, `0029-crew-request.md` establish reported location and claim provenance as separate facts.

**Reach**

- `timelineSentence` via ShipTimeline and ShipPage (all ship kinds at /ships/[shipId], Timeline tab), including links from fleet and Trierarchs; `timeline-sentence.test.ts`, `ship-timeline.stories.tsx`, `e2e/ship-page.e2e.test.ts`, `e2e/trierarch-kind.e2e.test.ts`, `e2e/ping.e2e.test.ts`, `e2e/ship-schedules.e2e.test.ts` exercise the page or its rows.
- `shipLocationDescription` feeds ShipHeader Location and ShipCrewRequest description on the ship page; `ship-location.test.ts` covers trierarch, hand-crew and no-location fallbacks. Preserve the existing summary behavior.
- `readShipTimeline` ← Prisma ShipHistory.timeline ← fleet tRPC and console timeline read; `read-ship-timeline.test.ts`, `packages/core/test/history.integration.test.ts`, `packages/core/test/history-read-audit-ship-history.integration.test.ts`, and `packages/common/src/schemas/history.test.ts` cover read, paging, scope and schema behavior. `claim-ship.test.ts`, `ship.test.ts`, `leases.test.ts`, `get-starting-prompt.test.ts`, `packages/core/test/crew-request.integration.test.ts` cover the relevant claim/provenance paths. No change to other history projections is required; if factoring common provenance logic, include its existing registry read consumers in regression coverage.

**How to reach it**

Sign into the console with fleet read access. Open a trierarch-crewed agent ship from Fleet, inspect its Location, crew request and Delivery, then its Timeline claim row. Open the trierarch's ship from Trierarchs and inspect its Timeline. Release and re-crew the agent to verify earlier claims via Load more where applicable.

**Test data needed**

- Signed-in fleet manager and local test fleet: existing in the console E2E harness.
- Trierarch with name differing from reported location; assigned agent claimed from its starting prompt, with pushed delivery side if needed for the summary: created using existing core fixture APIs, as in `e2e/trierarch-kind.e2e.test.ts` and `packages/core/test/crew-request.integration.test.ts`.
- Hand-crewed agent with description, agent with no description, and two successive claims on different computers: created in the same harness. Populate enough history to exercise the older page. No external computer or staging service required.

**Designs**

- None. Existing ShipTimeline layout and visual semantics remain; only claim sentence naming is corrected.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```