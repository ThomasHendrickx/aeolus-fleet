## 🛠 Implementor

**Summary**

Show Harbour cards as soon as their first page arrives instead of waiting for every page and the separate fleet count. Continue loading the remaining pages, and do not publish the final filtered count early. Retain the validated fleet ID from each fresh named-read session check, so its account-name read does not ask for the same session again. Add route and phase spans to distinguish console-owned response time from upstream waiting.

**Acceptance criteria**

- [ ] AC1: Signed-in overview containing ships shows its first real ship within two seconds under representative normal and peak load, within the five-second page budget. Harbour first-page tests and FleetOverview render state remove the wait for later pages and the independent count request. The normal/peak two-second browser timing is not measured; no representative deployment or signed-in load trace was supplied.
- [ ] AC2: With fast dependencies, console-owned reads behind the overview answer close to their upstream calls; prove via before/after route and dependency timing, targeting the existing read budgets p95 <100 ms, p99 <500 ms and errors <1%. account-name.test.ts proves one fewer console.session call for each gated account-name read; telemetry.test.ts proves report route and upstream phase spans. Production before/after latency percentiles and error rate are not measured.
- [ ] AC3: Optional header, plugin and task enrichment work does not unnecessarily block ship presentation; filtering, paging, cards/list and live updates still work. Harbour cards appear from loaded pages and count stays pending; live-fleet.test.ts preserves page and filter updates. Independent named reads are covered by console-read.test.ts. Hosted report list enrichment remains synchronous until the trace identifies its impact; no browser check was run.
- [x] AC4: Existing session expiry, signed-in-elsewhere, refusals and per-viewer cross-fleet task authorization remain unchanged. console-gate.test.ts, console-read.test.ts, proxy.test.ts, session-fetch.test.ts and report-read.test.ts preserve ended/signed-in-elsewhere/refusal handling and fresh per-request and cross-fleet task authorization; message-task-views tests remain unchanged.
- [x] AC5: Regression evidence separates console overhead from upstream latency and preserves independently requested reads rather than batching behind the slowest. telemetry.test.ts verifies report route histogram and upstream phase spans, and console-read.test.ts proves a fast read completes while another is held with a different authenticated fleet. account-name.test.ts proves the redundant dependency call is gone.

**How to verify**

- Run `npm exec --yes --package=node@26 -- npm run check:push`. Passed with 323 database integration tests, workspace typechecks, zero lint errors, 7,594 unit tests passed and one skipped, and query plans green.
- The targeted console test run covered 175 tests across nine files. The Harbour progression, fresh request-local session facts, account-name call counts and telemetry assertions were observed red before the change and green afterwards.
- Sign into an overview with ships. In cards mode the first real ships must appear when the first Harbour page returns, not when later pages or counts arrive. Check list mode, filters, paging, and live updates.
- Compare navigation-to-first-ship and route p95, p99 and error rate under matching normal and peak load. Inspect `reads.session`, `reads.answer`, `reports.fleet`, `reports.fleet.body` (hosted path), `reports.session`, and `reports.taskViews` spans against their route and upstream traces. These deployment measurements were not available during implementation.

**End-to-end scenarios affected**

- None deliberately change their final expected behaviour. Existing overview, sign-in and live-fleet scenarios were not run by this stage.

**Notes for reviewer**

No cross-request session cache is added; the fleet ID is parsed from the successful session response for that request only. The account lookup still authenticates with the same cookie. Unknown and ended session responses retain their existing meanings. Cross-fleet task authorization is unchanged.

The reported production wait still needs trace attribution; the reduced calls and earlier card presentation are demonstrated, but the target p95/p99 and first-ship timing cannot be asserted. Hosted list task enrichment remains in the authorized report read; do not speculate about whether that dependency caused the incident without comparable timing.

```yaml
decision: blocked
cause: trace-attribution
```
