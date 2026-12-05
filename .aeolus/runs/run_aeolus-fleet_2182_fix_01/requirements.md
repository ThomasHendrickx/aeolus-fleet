## 🔍 Analyst

**Problem statement**

On a ship page, operators see two names for the same computer: the summary names the trierarch, but the ShipClaimed timeline row uses the session's reported location. The trierarch's own timeline also uses that reported location. This makes it harder to identify which computer crewed a ship.

**Acceptance criteria**
- [ ] A trierarch-crewed agent whose reported location differs from its trierarch name shows the trierarch name in its ShipClaimed timeline sentence, matching the summary's Location and Delivery computer name. _(ticket)_
- [ ] A trierarch ship with a different reported location shows its own ship name in its ShipClaimed timeline sentence. _(ticket)_
- [ ] A hand-crewed ship retains its reported description or location-kind label when no trierarch is known; an assignment alone does not identify the claiming computer. _(added, must)_
- [ ] Earlier claims remain attributed to their own computer after release, re-crew on a different computer, or subsequent assignment; timeline order, page boundaries and visibility remain unchanged. _(added, must)_
- [ ] Name attribution remains fleet-scoped, uses existing lease/prompt provenance rather than duplicating session identity rules, and leaves raw reported location and underlying claim event semantics intact. _(added, check)_

**Out of scope**
- Changes to registration, credentials, lease lifecycle, crew request placement, reported location storage or delivery routing.
- Renaming computers, adding new timeline event types or changing other event sentences; the existing sentence's name is the issue.

**Relevant code**
- `packages/console/features/ship/services/timeline-sentence.ts`: ShipClaimed calls claimedWhere, which reads locationDescription or the location kind, with no way to identify a trierarch.
- `packages/console/features/ship/services/ship-location.ts`: current summary policy uses servedBy.trierarch or confirmed assignedTo/crewedBy; excludes a trierarch's separate location description. This is the existing naming convention, not a second policy to invent.
- `packages/core/src/domain/registry/ship.ts`, `claim-ship.ts`, `leases.ts`: claim event has leaseId and raw location, but no computer identity. Leave the raw event facts intact.
- `packages/core/src/adapters/prisma/history.ts`: timeline pages and resolves parties, then returns the event details; the existing lease history lookup (leasesOf) resolves a lease's trierarch using the latest StartingPromptIssued before that lease started. Reuse or extend this bounded, fleet-scoped provenance rather than substituting today's assignment for a historical claim. A trierarch's own claim is identified by the claimed ship kind/name.
- `packages/core/src/adapters/prisma/registry.ts`: crewedByOfShip similarly resolves the prompt's actor for the open lease. The current crew request is not sufficient for older claims.
- `packages/core/src/domain/shared/delivery-way.ts`, `read-ship-way.ts`: current computer-side read, including pushed lease and waker semantics. Preserve these delivery behaviours.
- `packages/common/src/schemas/history.ts`: TimelineEntry details are scalar records, actor/ship are parties; if adding explicit attribution, keep the read shape typed and validated.
- `packages/core/src/domain/shared/read-ship-timeline.ts`: reach filtering and pagination are existing constraints.

**Reach**
- `timelineSentence` ← `ShipTimeline` ← `packages/console/app/(console)/ships/[shipId]/ship-page.tsx` (all ship kinds at /ships/:shipId). Tests: `packages/console/features/ship/services/timeline-sentence.test.ts`, `e2e/ship-page.e2e.test.ts`, `e2e/trierarch-kind.e2e.test.ts`, `e2e/console-guide-phone.e2e.test.ts`; existing schedule, ping and rename E2E consume other timeline sentences and must not regress.
- `createPrismaShipHistory.timeline` ← `readShipTimeline` ← fleet.shipTimeline and console useShipTimeline (server read). Tests: `packages/core/test/history.integration.test.ts`, `packages/core/src/domain/shared/read-ship-timeline.test.ts`, common history schema tests and the E2E ship page. Test the historical computer lookup with different leases plus a manual claim; exercise constrained reader and paging.
- Existing lease provenance lookup in history.ts also serves delivery way/message delivery and ship way reads; if refactored, retain their existing semantics. Tests: `packages/core/src/domain/shared/delivery-way.test.ts`, `packages/core/test/history.integration.test.ts`, `packages/console/features/ship/services/delivery-history.test.ts`, `packages/console/features/ship/services/ship-location.test.ts`. Existing claim writers are not intended to change.

**How to reach it**
Sign in as a fleet manager, open a trierarch-crewed agent at /ships/:shipId, expand the timeline and find its claim. Compare it with the summary computer name. Open the trierarch's own ship page and inspect its claim. Repeat for a manually crewed ship and for an earlier claim after a re-crew.

**Test data needed**
- A fleet with a trierarch named host-a reporting a different location, machine-a, and an agent it crews with that distinct reported location - created through existing E2E fleet/claim fixtures and starting-prompt flow; no external computer required.
- A second trierarch for re-crew and a hand-crewed agent with and without a description - created through existing core and E2E fixture helpers.
- Signed-in fleet manager and restricted fleet reader - existing test harness; created per scenario.

**Designs**
- None. Existing timeline and ship summary are the reference; preserve row layout, claim icon/tone, and accessible sentence text.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```