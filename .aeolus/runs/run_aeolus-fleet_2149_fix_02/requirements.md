## 🔍 Analyst

**Problem statement**

Signed-in console operators wait 3–4 seconds for the first ship on the overview and 5–7.5 seconds at peaks. The ticket records 1.5–3 seconds per console-owned API read while the fleet calls answer under 100 ms. The console must stop adding seconds to otherwise fast reads.

**Acceptance criteria**

- [ ] AC1: For signed-in overview requests with healthy downstreams, console-owned API reads on the opening path answer close to the downstream reads; measure matching before/after spans and achieve p95 <100 ms, p99 <500 ms and errors <1% at the repository's target scale. _(ticket, clarified)_
- [ ] AC2: With an already signed-in browser and a nonempty fleet, the first non-argo ship is visible within 2 seconds of overview navigation under the measured normal conditions, and within the 5-second page budget under comparable peak conditions. _(ticket, clarified)_
- [ ] AC3: Independent reads and mutations do not hold up first ship rendering; cards and list, loading/error/retry, filters, live updates, navigation and account/plugin header data continue to work. _(added, must)_
- [ ] AC4: Live session checks, refusal status and words (including signed-in-elsewhere), unknown-read handling, fleet/account separation and authorization remain intact; no stale credential result or response reuse across requests. _(added, check)_
- [ ] AC5: The fix identifies the expensive console-side phase from comparable measurements, including navigation gate, per-read session verification, downstream call, response parsing and any shared runtime/queue overhead; retain request telemetry without reporting credentials. _(added, check)_

AC1's percentile budgets and scale are the existing performance design's targets; assess healthy downstream requests separately from genuine downstream failures. AC2 preserves the ticket's expected one-to-two seconds and five-second peak page budget. Report actual sample counts, percentiles, conditions and both before/after timings; do not confuse a timeout or failed read with a fast answer.

**Out of scope**
- New fleet query/data-model optimization when the paired fleet trace is already fast.
- UI redesign, different Harbour/list semantics or a new sign-in policy.
- Unrelated plugin/remote-service latency and PR-body guard corrections (P1 does not apply).

**Relevant code**
- `packages/console/proxy.ts`: signed-in page gate and account renewal, independent of the API route, awaits sessionOf before rendering.
- `packages/console/app/api/reads/[read]/route.ts`, `packages/console/lib/console-read.ts`, `packages/console/lib/console-gate.ts`: shared dynamic handler awaits console.session before it dispatches any named read. The gate has a 3-second timeout; do not attribute latency to it without timing its actual execution and distinguishing remote processing from console-side wait.
- `packages/console/lib/console-reads.ts`: named reads for plugin status, machines, accounts, apps, inbox, usage and crew settings. `plugin-call.ts`, `inbox-reads.ts`, `server-url.ts`, `account-name-read.ts`, `apps-list-read.ts`: transport, cookie forwarding, parsing, local/server URL selection and existing page-load reuse.
- `packages/console/lib/call-telemetry.ts`, `telemetry.ts`, `telemetry-sdk.ts`, `packages/console/instrumentation.ts`: existing spans and duration histogram. Instrument subphases only as needed; compare matched console and downstream requests with no secret logging.
- `packages/console/app/providers.tsx`, `app/(console)/signed-in-layout.tsx`, `app/(console)/overview-page.tsx`, `features/fleet/state/fleet-overview.tsx`, `features/fleet/hooks/{fleet-pages,harbour}.ts`: actual overview data path. fleet.list and fleet.harbour use direct, non-batched browser tRPC; shared layout starts ancillary console reads via hooks. Harbour waits for all its pages before groups are supplied; instrument this separately from wrapper delay, and preserve its semantics.
- `docs/design/performance/performance.md`, `scripts/measure-reads.ts`: budgets and existing scale measurements; the latter measures fleet procedures and is not itself a console navigation benchmark.

**Reach**
- `sessionOf` ← proxy (every signed-in page, including overview and deep links); ← console read route (every registered name); ← account-sign-in (session verification). Tests: console-gate.test.ts, console-read.test.ts, e2e/console-sign-in.e2e.test.ts, e2e/console-account-sign-in.e2e.test.ts, e2e/console-account-renewal.e2e.test.ts, e2e/console-reads-session-ended.e2e.test.ts, e2e/viewer-console.e2e.test.ts.
- `answerConsoleRead` and `CONSOLE_READS` ← local-path/reads/[read] ← fetch-console-read / useConsoleRead: signed-in layouts (account name/apps, gateway, squadrons, watch, trierarch connections, machines and navigation); inbox/detail/thread; commands/palette across apps; squadron pages, repositories/catalogue/blueprint/kept messages; settings/crew settings/model and machine pages; usage; account names on ship timeline. These include disabled-plugin and account states. Tests: console-read.test.ts, fetch-console-read.test.ts, telemetry.test.ts, e2e/console-reads-beside-mutations.e2e.test.ts, e2e/console-reads-session-ended.e2e.test.ts, e2e/console-without-squadrons.e2e.test.ts, e2e/console-navigation.e2e.test.ts, e2e/inbox.e2e.test.ts, e2e/account-menu.e2e.test.ts, e2e/palette-across-apps.e2e.test.ts, e2e/ship-page.e2e.test.ts. If transport changes, expand caller regression based on its imports, since plugin-call is shared by reads and mutations.
- `useHarbour` / `useFleetPages` ← FleetOverview ← OverviewPage at / and /?view=list; `useHarbourNumbers` also drives the title and shared overview counts. e2e/harbour.e2e.test.ts, e2e/overview-list.e2e.test.ts, e2e/overview-pages.e2e.test.ts, e2e/fleet-bar-and-sort.e2e.test.ts, e2e/live-fleet.e2e.test.ts, e2e/console-reads-apart.e2e.test.ts.
- `measureCall` ← console reads and other instrumented calls; unit tests telemetry.test.ts. Retain measurements with same duration definitions and endpoint labels.

**How to reach it**
Sign in once through the console's supported sign-in flow, then navigate to / (cards) and /?view=list in the same browser session. Time from navigation to first visible non-argo ship. Collect matched console and downstream durations for requests made by the page, distinguishing warm/cold navigation and actual plugin availability. Reproduce using a production build and representative concurrent load, not dev-server compilation. Verify on target-scale staging with 3,000 ships and 10 million messages, per performance design, when available.

**Test data needed**
- Signed-in fleet with two or more ships, an active account and operator, with stable names and no retired row shown: created, existing E2E fixture setup.
- Healthy and deliberately slow/refused session or plugin responses: created using existing test seams and controlled fixtures; no production credentials.
- Representative staging dataset and peak concurrency, if available to the authorized measurement runner: existing design target; not available in this analysis worktree. Report staging evidence separately rather than claim it from local tests.

**Designs**
- No new visual design. Existing fleet overview and shared frame behaviour must remain unchanged; see docs/design/fleet-overview and docs/design/performance/performance.md.

**Decision:** analyzed

```result
decision: analyzed
size: standard
```