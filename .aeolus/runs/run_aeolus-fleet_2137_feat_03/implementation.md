## Implementor

**Summary**

Added the approved authenticated direct-child query over the existing fleet-scoped ownership records. It returns one boolean without disclosing the reason for a negative. It changes no ownership, messages or events.

**Acceptance criteria**

- AC1: the owner approved the design at the design gate before code.
- AC2, AC3, AC7: the unit scenarios cover live committed ownership, direct-child vs negative cases, reparenting, retirement and pruning. Authenticated REST and MCP tests verify the boolean and refusal contracts.
- AC4: the tRPC query generates REST and MCP from the same schemas and implementation; transport tests exercise the generated doors.
- AC5: the full unit suite, the named Postgres ownership and plan cases, and the database expected-list gate pass.
- AC6: the compatibility, blueprint, approval path and ship contract docs name the query and its release requirement.
- AC8: the in-memory and Postgres tests compare stored state before and after a read; the existing API and registry units pass.

**How to verify**

- `npm exec --yes --package=node@26 -- npm run check:push`
- `npm exec --yes --package=node@26 -- npx vitest run --project core:integration --reporter verbose packages/core/test/installation-fleet-plan.integration.test.ts packages/core/test/owners.integration.test.ts packages/core/test/mcp.integration.test.ts -t 'checks direct ownership through a single indexed point read|reads direct ownership from committed records|checks the same direct-child fact'`
- With the owner's crew credentials call `isDirectChild` using a child's immutable ship id.

**End-to-end scenarios affected**

None. This is an API-only additive read; no browser behaviour changes.

**Notes for reviewer**

The existing point read is reused unchanged. The query plan was captured at two fleets of 3,000 seeded ships each. No latency claim is made beyond the indexed plan. The plugin rollout follows the core/common release; no release version is invented.

```yaml
decision: done
```
