## 🔍 Analyst

**Problem statement**
Operator sign-in is correlated with release and re-crew of healthy squadron members and a trierarch, interrupting their sessions and multiplying fleet events. The scope is preventing unrelated crew churn, not changing sign-in frequency.

**Acceptance criteria**
- [ ] AC1: Operator sign-in and takeover leave every already crewed squadron member on its original lease without a new starting prompt, claim or check-in/role/on-station cycle. _(ticket)_
- [ ] AC2: Operator sign-in and takeover leave an already crewed trierarch started through the operator on its original lease, with its active crew and work intact. _(ticket)_
- [ ] AC3: Repeated fresh operator sign-ins and sign-outs cause only operator session/lease changes, no additional release, credential revoke, starting prompt or claim for unrelated ships; their existing crews can still call the fleet. _(ticket)_
- [ ] AC4: The previous operator console session ceases to authenticate after takeover; the current session authenticates and argo's in-flight deliveries return to pending, with no change to unrelated in-flight deliveries. _(added, check)_
- [ ] AC5: Explicit authorized release/re-crew still invalidates the intended crew's previous token and returns its in-flight deliveries; deliberate trierarch release retains its documented dependent-crew behavior. _(added, check)_

**Out of scope**
- Investigating why the operator signs in repeatedly, changing session duration or disabling legitimate operator takeover (ADR 0010/0012).
- Optimizing the console rendering or defining a new performance target from the observed timing.
- Changing authorized deliberate release, retirement, account cut-off or re-crew behavior.

**Relevant code**
- `packages/core/src/domain/identity/start-console-session.ts`: password sign-in and operator ticket redemption enter here; endAll is scoped to fleet and argo's ship, then takeOverOperatorLease is called with argo.
- `packages/core/src/domain/registry/leases.ts`: takeOverOperatorLease locks only the supplied operator ship, ends its lease with reason takenOver, and records the new argo claim. endLease operates on the exact fleet and lease, returns only its claims and records only its revocation. It contains no squadron or trierarch re-crew logic.
- `packages/core/src/adapters/prisma/identity.ts` and `packages/core/src/adapters/prisma/registry.ts`: SQL predicates preserve these boundaries, including findOpenForUpdate and end.
- `packages/core/src/domain/identity/sign-out.ts`, `sign-out-account.ts`: end leases held by the ending console sessions, not arbitrary ships.
- `packages/core/src/domain/registry/recrew-ship.ts`, `release-ship.ts`, `starting-prompt.ts`, `claim-ship.ts`: explicit management actions can produce the observed released, credential revoke, prompt, claim sequence. The reason released differs from operator takenOver. The direct sign-in path does not call these.
- `packages/core/src/adapters/trpc/fleet.ts`: fleet.release and fleet.recrew are explicit scoped mutations. `packages/console/lib/connect-plugin.ts` releases a crewed plugin ship only when explicitly connecting a disconnected plugin. Settings initiates connect upon request, not on sign-in. Neither is established as the reported member release path.
- `docs/decisions/0010-leases-without-heartbeats.md`, `0012-operator-is-a-ship.md`, `0049-release-trains.md`: only argo's lease is taken over; squadrons and trierarch plugin are separate trains whose reacting code is not in this checkout.

**Reach**
- startConsoleSession ← password sign-in and ticket redemption ← console sign-in and hosted/account sign-in as argo. Tests: packages/core/src/domain/identity/sign-in.test.ts, redeem-sign-in-ticket.test.ts, viewer-session.test.ts; packages/core/test/sign-in-ticket.integration.test.ts; e2e/console-sign-in.e2e.test.ts, console-sign-in-as-argo.e2e.test.ts, hosted-sign-in.e2e.test.ts.
- endLease ← takeover, sign-out, account sign-out/cut-off, password reset, release, re-crew, retire, deregister, crew-request give-back and restore. Corresponding use-case tests under packages/core/src/domain/registry and identity, notably leases.test.ts, release-ship.test.ts, recrew-ship.test.ts, sign-out.test.ts, sign-out-account.test.ts, cut-off-account.test.ts; packages/core/test/release.integration.test.ts. Do not alter shared semantics in the absence of a failing scenario.
- Downstream squadron member reconciliation and trierarch setup/recovery are potentially involved; their actual consumers and test files must be traced in the owning trains rather than inferred from an event's timing.

**How to reach it**
In an isolated fleet, form a squadron and wait until its members are on station. Start a trierarch as described in the issue. Record lease IDs, current crew status and event cursor; redeem a fresh operator sign-in ticket, redeem another while the first stays signed in, and sign out. Repeat. Compare events after the cursor and verify that each original unrelated crew still operates. Check the actor, affected ship and reason on LeaseRevoked and which caller initiated the ensuing starting prompt. Run a core-only control with crewed ships and no plugins, then with the affected plugins to distinguish core behavior from its downstream consumers.

**Test data needed**
- Isolated fleet, operator sessions, ticket fixtures and Postgres test harness: existing.
- Unrelated agents, trierarch and in-flight deliveries in the core control: created.
- Real squadron with on-station members, trierarch started through the operator and affected plugin versions: not available in the supplied core checkout. Needed for cross-train reproduction; no production credentials or personal information needed.

**Designs**
- None; behavior follows ADR 0010 and ADR 0012.

**Open questions**
1. Can the runner route this investigation to the affected squadrons and trierarch plugin/trierarch repositories, or supply a sanitized reproduction trace identifying the procedures and callers initiating the member and trierarch releases? The supplied core code only establishes that direct operator takeover closes argo, not which downstream caller issues separate releases. Distinguishing reconciliation, browser/operator mutation and explicit setup-line renewal determines the fix location.

**Decision:** needs-info

```yaml
decision: needs-info
```
