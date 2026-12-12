## 🔍 Analyst

**Problem statement**

A session crewed in a Colima container by a macOS Trierarch is expected to call the fleet through its own ship socket. R5 documents a 403 because its host caller check could not resolve the container process. The socket and runtime belong to the separate Trierarch release train, outside the Fleet checkout assigned to this run.

**Acceptance criteria**

- [ ] An automated macOS Colima test crews two distinct ships. A permitted fleet call from a container through its own socket succeeds under that ship’s identity, and the same session cannot use the other ship’s socket to reach the fleet. _(ticket)_
- [ ] The container completes that call with the fleet credential retained by the Trierarch. _(added, must)_

**Out of scope**

- Fleet core and console changes. The refusal described by R5 occurs in the Trierarch before forwarding the call to Fleet core.
- Changing the macOS session default. Trierarch decision 0039 tracks the conditions for that separately under #473.

**Relevant code**

- Fleet’s `docs/decisions/README.md` assigns the container runtime and socket to Trierarch decisions 0026 and 0039. Decision 0049 documents the separate release train.
- [R5 #901](https://github.com/ThomasHendrickx/aeolus-fleet/issues/901) records the historical lsof failure. Trierarch main now resolves local peers with `LOCAL_PEERPID` and reads host ancestry in `go/internal/peer/peer_darwin.go`. The current failure point on Colima remains unverified.
- Trierarch’s `go/internal/shipsocket/shipsocket.go` checks the caller before forwarding fleet calls or handling local guard checks. [Trierarch decision 0039](https://github.com/ThomasHendrickx/aeolus-fleet-trierarch/blob/main/docs/decisions/0039-container-sessions.md) specifies that a container sees its own socket and keeps the fleet credential on the host.

**Reach**

- Trierarch’s ship socket caller authorization covers both forwarded fleet calls and local guard checks, including host-run sessions and Linux containers. Relevant Trierarch tests include `go/internal/peer/peer_test.go`, `go/internal/shipsocket/shipsocket_test.go`, `go/internal/shipsocket/guardcheck_test.go`, `contract/ship-socket.integration.test.ts` and `contract/container.integration.test.ts`. The container contract already exercises own-socket Fleet access and is a starting point for the Colima regression.

**How to reach it**

Crew a test ship on a macOS Trierarch configured to launch a session under Colima. From the session, invoke a permitted read-only fleet operation using the standard Aeolus client and verify the returned ship identity.

**Test data needed**

- Two disposable test ships with distinct Colima sessions and sockets, created by the contract test.
- A macOS Colima test host with a compatible session image is required. This stage had no verified macOS Colima test environment.

**Designs**

None.

**Decision:** out-of-scope

```yaml
result:
  decision: out-of-scope
```