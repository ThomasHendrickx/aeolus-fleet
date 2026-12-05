## 🔍 Analyst

**Problem statement**
Signed-in operators wait 3–4 seconds, up to 5–7.5 seconds at peaks, to see their first overview ship, despite fleet API calls answering in less than 100 ms according to the ticket. Source shows extra console-side serial dependencies, but the supplied report does not establish which dominates.

**Acceptance criteria**
- [ ] AC1: Signed-in overview containing ships shows its first real ship within two seconds under representative normal and peak load, within the five-second page budget. _(ticket)_
- [ ] AC2: With fast dependencies, console-owned reads behind the overview answer close to their upstream calls; prove via before/after route and dependency timing, targeting the existing read budgets p95 <100 ms, p99 <500 ms and errors <1%. _(ticket)_
- [ ] AC3: Optional header, plugin and task enrichment work does not unnecessarily block ship presentation; filtering, paging, cards/list and live updates still work. _(added, must)_
- [ ] AC4: Existing session expiry, signed-in-elsewhere, refusals and per-viewer cross-fleet task authorization remain unchanged. _(added, must)_
- [ ] AC5: Regression evidence separates console overhead from upstream latency and preserves independently requested reads rather than batching behind the slowest. _(added, check)_

**Out of scope**
- Core database tuning without evidence of a core latency regression; new infrastructure or global authentication caching.
- Visual redesign or changed permission semantics.

**Relevant code**
- `packages/console/app/providers.tsx`: fleet.list, fleet.listedShip and fleet.ship use local-path/reports; other fleet tRPC calls are direct and unbatched.
- `packages/console/app/api/reads/[read]/route.ts`, `packages/console/lib/console-read.ts`, `console-gate.ts`, `proxy.ts`: each named read awaits fresh console.session; the session check has a 3 s timeout and is also on page navigation. This creates a serial dependency, not yet proven to explain the observed seconds.
- `packages/console/lib/console-reads.ts`, `squadrons-reads.ts`, `apps-list-read.ts`, `account-name-read.ts`, `plugin-call.ts`: plugin/account work follows the gate. Check connection time, routing, queueing and response-body time; internal server URL resolution already exists in server-url.ts.
- `packages/console/lib/report-read.ts`, `message-task-views.ts`: report reads can await session, fleet listing, token exchange and permission checks for hosted cross-fleet message tasks. Compare no-task, same-fleet and remote cases; preserve fail-closed permission behavior.
- `packages/console/app/(console)/overview-page.tsx`, `features/fleet/state/fleet-overview.tsx`, `features/fleet/hooks/harbour.ts`, `fleet-pages.ts`: cards wait for all harbour pages and counts; list uses fleet.list via report route. Establish first-ship critical path in both views; do not assume every slow read blocks it.
- `packages/console/lib/call-telemetry.ts`: existing named route duration span/histogram (reports route is not wrapped). Use it and attribute dependency time where absent.
- `docs/design/performance/performance.md` decisions 2/5, `docs/design/holding-scale.md`: independent reads, performance budgets, on-demand measurement, no new release gate.

**Reach**
- answerConsoleRead/sessionOf: all named reads (squadrons, gateway/watch/trierarch, machines, usage, crew settings, inbox/thread, header/account/apps and palette) and page proxy. Regression: lib/console-read.test.ts, console-gate.test.ts, proxy.test.ts, fetch-console-read.test.ts; e2e/console-sign-in.e2e.test.ts, console-account-sign-in.e2e.test.ts, console-navigation.e2e.test.ts, inbox.e2e.test.ts.
- answerReportRead/messageTaskViews: overview list, listed-ship live update, ship detail. Regression: lib/report-read.test.ts, live-fleet.test.ts; e2e/overview-list.e2e.test.ts, overview-pages.e2e.test.ts, live-fleet.e2e.test.ts.
- useHarbour/useHarbourNumbers: overview cards/counts, filtering and live updates; e2e/harbour.e2e.test.ts, fleet-bar-and-sort.e2e.test.ts, live-fleet.e2e.test.ts.
- createSessionFetch if touched: all browser tRPC and report requests; lib/session-fetch.test.ts and sign-in coverage; preserve sign-out ordering.

**How to reach it**
Sign in, navigate to / with ships present, measure navigation start to visible ship card/row in default and list modes. Compare warm/cold navigation and concurrent load, browser request timing, route and upstream traces using production build rather than dev-server compilation.

**Test data needed**
- Signed-in argo, fleet with ships and live events: created using e2e fixtures.
- Hosted account with fleet:read, ended session, permitted and forbidden remote message-task links: created using account/report-read fixtures.
- Representative hosted peak load and original trace breakdown: not available to this analysis. Use controlled dependency delays in tests and obtain comparable deployment measurements; local tests alone do not prove production timing.

**Designs**
- None; preserve existing overview behaviour.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```