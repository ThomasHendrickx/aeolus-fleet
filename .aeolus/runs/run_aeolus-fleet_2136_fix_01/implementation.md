## 🛠 Implementor

**Summary**
The desktop Seen cell stacks last-seen age above activity, receives 13% of the table width (four percentage points from Runs on), and uses tighter padding. Row activity wraps; the full ShipHeader activity line is unchanged.

**Acceptance criteria**
- [x] AC1: Activity Laptop browser story checks all fresh kinds plus stale unknown for actual text bounds.
- [x] AC2: Activity Laptop and Activity Wide check table width, text bounds and row action placement.
- [x] AC3: Existing activity, phone, last-seen and ship-header stories pass; null activity is also checked explicitly.

**How to verify**
- `npm run check:push` passed: 322 integration tests, typecheck, lint, 7569 passed unit tests, 1 skipped, query plans.
- `npm run test:stories -- packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx packages/console/components/molecules/activity-line.stories.tsx packages/console/features/ship/ui/organisms/ship-header.stories.tsx`: 116 passed.
- In the running console, open Fleet overview, select List and inspect a crewed ship with activity at 1280px and 1920px. Running-product verification remains for QA.

**End-to-end scenarios affected**
None.

**Notes for reviewer**
No design deviation. The regression failed before the production change. The red commit's marker precedes the ticket suffix. Only the desktop row variant changes; existing phone and full activity rendering remain intact.

**Decision:** done

```json
{"decision":"done","status":"done","commit":"cd665007aef442c3bbc1628dd8f4df9f7b10c5a3"}
```
