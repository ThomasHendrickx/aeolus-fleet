## 🧐 Reviewer (round 1)

**Verdict:** needs-human (stage decision: blocked)
**Commit:** e550f03c39f90c38a62333b251935f7dc7f1def4

**Acceptance criteria**
- [ ] AC1: On a ship page where the current session's computer has trierarch ship name host-a and location/machine description machine-a, the computer is identified by one consistent name, host-a, across the current location, crew request and delivery information; machine-a is not presented as a second computer. session-computer.test.ts AC1 covers the helper; ship-page.tsx:122,156,163 and ship-header.tsx:161 pass/render it; crew-request-card.tsx:77-83,460 and ship-way.test.ts:34-44 identify the trierarch. The separate on-page release confirmation remains inconsistent (B2), and visible coverage is missing (B3).
- [ ] AC2: A computer's own trierarch ship page likewise does not introduce a second computer name via its location description when that description differs from its ship name. session-computer.test.ts AC2 covers trierarch's own name and ship-header.tsx:161 consumes it; no changed visible story exercises the differing-name trierarch page (B3).
- [ ] AC3: When there is no known trierarch for a session, its existing location description or location kind remains visible; when uncrewed the existing No session indication remains. A different computer is not conflated with the current one. session-computer.test.ts AC3 covers null-location and unknown trierarch fallback; LocationTag renders kind or No session. Independent stale lease response can mislabel a distinct computer (B1); distinct-ID regression absent (B3).
- [ ] AC4: Crew request links still open the assigned trierarch's machine/ship by its ID, and delivery state (silent, busy, idle, waiting) and location kind, model and last-seen information remain intact and readable on desktop and mobile. crew-request-card.tsx:77-83 retains ID-based links; ship-way.test.ts:20-61 covers busy, idle, waiting, silent, pull and uncrewed; ship-header.tsx:158-170 retains kind, model, last seen and grid; ship-header.stories.tsx:186-198 has delivery and phone stories. Desktop/mobile: end to end: QA.

**Blocking**
- **B1** `packages/console/app/(console)/ships/[shipId]/ship-page.tsx:122`: Line 122 combines independently refreshed ship detail and way snapshots. After re-crew on computer B, the new location may be shown under the previous lease's trierarch A. ShipDetail.currentLease carries an ID but ShipWay.lease lacks one; require reliable same-lease correlation or an authoritative snapshot and fall back until established. A distinct-lease transition regression is needed. The plan explicitly excludes API-contract changes, so the design must settle this first.
- **B2** `packages/console/features/ship-actions/organisms/ship-actions.tsx:286`: Line 286 still names the current session by its raw machine label in the Release/Re-crew confirmation opened from ship-page.tsx:155. Use the same canonical presentation for both on-page paths without changing overview behavior. The old-layout feature must move to the current layout if touched, so revise the design to cover that move.
- **B3** `packages/console/features/ship/ui/organisms/ship-header.tsx:161`: Line 161 and ship-crew-request.tsx:188 lack outer-edge user-visible scenario coverage; all four added tests call the naming helper directly and would stay green if either prop were ignored. Add Storybook/component scenarios asserting visible name, absence of raw machine label, fallback and distinct IDs, and release confirmation. Rule: web-frontend meaningful-state stories and behaviour-driven-development outside-in.
- **B4** `packages/console/features/ship/state/ship-crew-request.tsx:27`: Lines 27-28 change a pure presentation formatter in state/ (composition only). Extract the formatter into ship services and use it from the container, leaving LocationTag unchanged. Rule: web-frontend structure.

**Suggestions**
- Preserve defaults for existing story callers; prefer one presentation fallback instead of duplicating optional-prop fallbacks.

**Looked at**
- correctness: independent detail and way refresh, lease and assignment identity, current-session confirmation paths, unknown/pull/uncrewed cases.
- reuse-placement: searched session location and delivery helpers, LocationTag, ShipActions and ShipCrewRequest. B4 names the pure formatter in the wrong layer.
- tests: at e550f03c39f90c38a62333b251935f7dc7f1def4, original round's related unit test attempt exited 127 (vitest missing); typecheck exited 127 (tsc missing); lint reported MODULE_NOT_FOUND for eslint. No node_modules or independent executed test results; implementor reports green, not independently verified. git diff --check on console code passed. No end-to-end tests run; retry is schema-only, same reviewed code/commit.
- accessibility: kind icon/text, ID link, dialog structure, layout and status retained; no new interactive element. Responsive verification remains QA.
- api: no contract changes, but absent lease identity prevents reliable snapshot correlation, B1.
- project-rules: web-frontend, aeolus-fleet-console, BDD and testing; coding convention and architecture passes identified B3/B4. Red-green commits present; no PR supplied to assess CI waste.

**Independent axes**
- Acceptance: three blocking findings; worst B1.
- Standards: two blocking findings; worst B3 (overlaps acceptance, counted once in Blocking).

```yaml
decision: blocked
blocking:
  - B1
  - B2
  - B3
  - B4
```