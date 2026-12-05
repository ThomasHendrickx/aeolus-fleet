## 🔍 Analyst (replan after review)

**Problem statement**

A ship page can identify one computer by two different names. The initial fix uses the trierarch name but combines independently refreshed lease snapshots, leaves the page's ShipActions release/re-crew confirmation inconsistent and lacks outer-edge regression coverage. Lead step 5 explicitly directs a replan, sustaining review B1-B4.

**Acceptance criteria**

- [ ] AC1: On a ship page where the current session's computer has trierarch ship name host-a and location/machine description machine-a, the computer is identified by one consistent name, host-a, across the current location, crew request and delivery information; machine-a is not presented as a second computer. _(ticket)_
- [ ] AC2: A computer's own trierarch ship page likewise does not introduce a second computer name via its location description when that description differs from its ship name. _(added, must)_
- [ ] AC3: When there is no known trierarch for a session, its existing location description or location kind remains visible; when uncrewed the existing No session indication remains. A different computer is not conflated with the current one. _(added, must)_
- [ ] AC4: Crew request links still open the assigned trierarch's machine/ship by its ID, and delivery state (silent, busy, idle, waiting) and location kind, model and last-seen information remain intact and readable on desktop and mobile. _(added, must)_
- [ ] AC1: Both current-session release confirmations (ShipCrewRequest and ShipActions, including Re-crew) show the same computer name as the location; no raw second name appears when the canonical identity is established. _(added, must; elaborates AC1, not a new ID)_
- [ ] AC3: With detail for lease B and way for old lease A, or detail A with new way B, show the reported location fallback (or kind) without the stale Delivery row; matching snapshots restore canonical display. Never infer identity from labels, timestamps, assignment, or response arrival order. With unavailable lease identity, do not infer a trierarch; retain the own-trierarch page rule. _(added, must; elaborates AC3)_
- [ ] AC3: The authorized ship-way read exposes the existing open lease's typed ID, preserves null for no usable open lease, and does not expand read scope, fleet reach or queries. Existing pull, watcher, gateway and adapter semantics are preserved. _(added, check; elaborates AC3)_
- [ ] AC4: Outside-in visible assertions cover the actual page composition and both confirmation paths; shared formatter resides in ship services, not state. _(added, check; elaborates AC4)_

**Out of scope**

- Storage/schema migrations, mutations, new endpoints, broader authorization, additional reads, renaming computers or changing reported location data. The step 5 lead decision explicitly supersedes the previous blanket no-read-contract-change constraint: exposing an already-read, authorized lease ID is in scope.
- Changing assignment identity, historical message/event identities, redesign #2151, or changing overview and needs-crew behaviour. Their import updates and regressions from required ShipActions relocation are in scope.
- Rewriting prior commits or modifying generic LocationTag and message delivery formatting.

**Relevant code**

- `packages/core/src/adapters/prisma/history.ts`: shipWay already selects open lease ID, scopes by fleet/ship and passes it to wayLeases. Reuse this fact; verify returned lease remains open/ended behaviour. No extra query.
- `packages/core/src/domain/shared/history.ts` (ShipWayRead), `delivery-way.ts` (WayLease), `read-ship-way.ts`: existing typed lease projection loses identity at the use-case boundary; retain ID only from its own lease snapshot. Existing checkRead records refusals.
- `packages/core/src/adapters/trpc/fleet.ts`: fleet.shipWay is scoped fleet:read and serializes by/turn but currently omits ID. `packages/common/src/schemas/history.ts`: shipWayOutputSchema open lease object lacks ID; use existing idSchema('lease'), preserving lease null and all other fields. ShipDetail.currentLease already has ID, null and omission semantics.
- `packages/console/app/(console)/ships/[shipId]/ship-page.tsx`: independent useShip/useShipWay snapshots currently feed sessionComputerOf and shipWayView. Use a single matched current-lease projection for page delivery and location, and pass the session presentation to both confirmation paths. Review neighbouring gatewayReaderOf use of leaseBy without disturbing its independent gateway attribution logic.
- `packages/console/features/ship/services/session-computer.ts`, `state/ship-crew-request.tsx`, `ui/organisms/ship-header.tsx`: existing naming rule, state-local sessionLocationOf and optional prop fallbacks. Move pure formatting into ship services and reuse a canonical fallback; preserve LocationTag.
- `packages/console/features/ship-actions/organisms/ship-actions.tsx`, `release-dialog.tsx` and associated stories: remaining raw description path (B2). Minimal old-layout feature migration required by AGENTS.md, including imports, stories and any necessary services/state separation; overview and needs-crew keep their existing defaults.
- `packages/console/lib/fixtures/ship-page.fixtures.ts`, `lib/ship.ts`, `lib/live-fleet.ts`: reuse typed fixtures and separate refetches; update fixture open lease IDs and test response order, do not synchronize via arrival timing.

**Reach**

- fleet.shipWay → readShipWay → ShipHistory.shipWay / existing Prisma and in-memory read projection → common ShipWay schema → console useShipWay → ShipPage → ShipHeader, ShipWayLines, gatewayReaderOf and both release confirmations. Relevant tests: packages/core/src/domain/shared/read-ship-way.test.ts, packages/core/test/history-read-audit-ship-history.integration.test.ts, packages/core/test/read-reach.integration.test.ts, packages/core/test/console-account.integration.test.ts, packages/common/src/schemas/history.test.ts; console ship-way.test.ts, session-computer.test.ts, gateway-reader.test.ts, ship-way-lines.stories.tsx and ship-header.stories.tsx. Update typed fixtures including TRIERARCH_WAY, PULL_WAY and all non-null way fixtures. Search all typed producers and schema consumers before implementation.
- ShipActions reaches ship detail /ships/[shipId], / overview (table, phone, next layouts) and /needs-crew; release-dialog.stories.tsx and existing ship actions stories and overview/needs-crew/release e2e scenarios. Move imports together; preserve non-detail defaults, dialog semantics and mutation behaviour.
- ShipCrewRequest reaches the ship detail crew card and CrewReleaseDialog; crew-request-card.stories.tsx, request-crew-dialog.stories.tsx and existing request-crew e2e scenarios. Stable ID link remains independent of session display.
- ShipHeader reaches agent, trierarch and other ship pages; ship-header.stories.tsx, ship-header-plugin-reads.stories.tsx and existing ship-page/trierarch-kind e2e scenarios. Shared LocationTag and holderWordsOf remain unchanged; message sheet and overview consumers need no new naming rule.

**How to reach it**

From Fleet overview, open a crewed agent ship with different trierarch ship and machine description names. Inspect location, crew and delivery, follow the stable assigned trierarch link and inspect both Release paths and Re-crew without carrying out mutations. Open the trierarch's own ship page. Use controlled fixture responses to exercise independent lease refresh order and fallback, then check desktop and phone widths.

**Test data needed**

- Matching and distinct lease IDs for old A/new B, with independently named computers and machine descriptions, both mismatch orders then matching B. Created using typed console fixtures or test-controlled query responses.
- A matching trierarch session, its own ship, pull/watcher/unknown location, missing/null lease, uncrewed, same-name, different assigned trierarch, busy/idle/waiting/silent. Created with existing fixture builders; no real machine required.
- Existing authorization and cross-fleet read-reach scenarios, plus newly created open, ended, replacement and pull leases in core tests. No secrets needed.

**Designs**

None supplied; #2151 is contextual. Preserve current copy, accessible controls, link targets and layout; avoid showing stale current-session delivery data.

**Implementation and test-first direction**

Standard size: multiple packages, a read projection contract, shared feature migration and composed UI test coverage. First add failing outside-in page/component or story scenarios for mismatched refreshes, fallback and both dialog paths; add schema, use-case and authorized adapter integration scenarios for lease ID, absent/ended lease and read reach. Then carry the existing ID through the existing read projection, correlate only equal non-null IDs, and present one canonical current-session name. When identities differ or are unavailable, use location fallback and suppress stale current-session delivery rows. Preserve the trierarch's own name, independent assignment and historical identities. Move the formatter to ship services and minimally relocate ShipActions to the current feature layout. Keep overview/needs-crew unchanged. Prove both dialog paths, actual page composition, responsive neighbouring metadata and delivery state, stable links and unknown/uncrewed fallbacks. QA owns running-product E2E scenarios; unit/story and projection tests plus quality gate are implementation obligations. No tests executed by analysis.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```