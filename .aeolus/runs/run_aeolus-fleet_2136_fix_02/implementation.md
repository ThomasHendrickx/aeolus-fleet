## 🛠 Implementor

**Summary**

Reallocated six percentage points from Runs on to Seen and let last-seen and activity wrap within the Seen cell where needed. Compact padding and the existing row height leave room for the activity icon and text without changing the activity component or wording.

**Acceptance criteria**
- [x] At a 1280 px window in fleet overview List view, the Seen cell visibly renders the activity kind and age (or the word unknown) alongside its last-seen age, without requiring hover, for every activity kind.: FleetTable Activity Laptop browser story at 976 px content (1280 px console): all seven kinds and unknown render without clipped text; row height remains 40 px.
- [x] The 1920 px list continues to show both ages and the activity icon/text; a row without observed activity continues to show only its last-seen age, or nothing if it has no session.: FleetTable Activity Wide browser story at 1616 px content (1920 px console): both values fit, no-activity and no-session rows remain unchanged.
- [x] At 1280 and 1920 px the table fits its available content width without horizontal scrolling or overlap, all column headers and the Ship, Status, Report, Squadron and labels, Runs on and Actions cells remain usable, and row menu and Seen sorting remain accessible.: Activity Laptop and Activity Wide verify table containment, row action visibility and Seen sorting; all 54 FleetTable stories passed, including existing neighbouring-column and phone scenarios. Live console verification remains for QA.
- [x] Ship detail activity retains its existing full wording and hover title, unknown tone and null state; the phone list continues to show its existing session metadata and actions.: ActivityLine full consumer and phone markup unchanged; all five ActivityLine stories and all FleetTable stories passed; activity formatting unit tests included in passing unit layer.

**How to verify**

- Run the repository gate: `npm run check:push` with Node 26.
- Run the two affected Storybook files in the `console:stories` project. Activity Laptop and Activity Wide model the page's available content widths at 1280 and 1920 px.
- In the live console, open Fleet overview, select List, and check the Seen cell and neighbouring actions at both widths; open a ship detail and check phone layout.

**End-to-end scenarios affected**

None intentionally changed. Live console verification remains for QA; no end-to-end specs were run.

**Notes for reviewer**

The Activity Laptop story failed on the base layout (58 px text scroll width, 2 px client width), then passed after the fix. All 59 affected stories passed. The full repository gate passed (323 integration checks, typecheck, lint, 7593 passing unit tests and one skip, and query plans). No scope beyond the desktop cell and its regression stories.

```json
{
  "task": "run-aeolus-fleet-2136-fix-02-78ae56-2-implement",
  "issue": "https://github.com/ThomasHendrickx/aeolus-fleet/issues/2136",
  "status": "done",
  "runId": "run_aeolus-fleet_2136_fix_02",
  "step": 2,
  "stage": "implement",
  "decision": "done",
  "summary": "Reallocated Seen column space and allowed its ages to wrap without clipping at laptop widths; browser regression covers all activity kinds.",
  "criteria": [
    {
      "id": "AC1",
      "criterion": "At a 1280 px window in fleet overview List view, the Seen cell visibly renders the activity kind and age (or the word unknown) alongside its last-seen age, without requiring hover, for every activity kind.",
      "met": true,
      "evidence": "FleetTable Activity Laptop browser story at 976 px content (1280 px console): all seven kinds and unknown render without clipped text; row height remains 40 px."
    },
    {
      "id": "AC2",
      "criterion": "The 1920 px list continues to show both ages and the activity icon/text; a row without observed activity continues to show only its last-seen age, or nothing if it has no session.",
      "met": true,
      "evidence": "FleetTable Activity Wide browser story at 1616 px content (1920 px console): both values fit, no-activity and no-session rows remain unchanged."
    },
    {
      "id": "AC3",
      "criterion": "At 1280 and 1920 px the table fits its available content width without horizontal scrolling or overlap, all column headers and the Ship, Status, Report, Squadron and labels, Runs on and Actions cells remain usable, and row menu and Seen sorting remain accessible.",
      "met": true,
      "evidence": "Activity Laptop and Activity Wide verify table containment, row action visibility and Seen sorting; all 54 FleetTable stories passed, including existing neighbouring-column and phone scenarios. Live console verification remains for QA."
    },
    {
      "id": "AC4",
      "criterion": "Ship detail activity retains its existing full wording and hover title, unknown tone and null state; the phone list continues to show its existing session metadata and actions.",
      "met": true,
      "evidence": "ActivityLine full consumer and phone markup unchanged; all five ActivityLine stories and all FleetTable stories passed; activity formatting unit tests included in passing unit layer."
    }
  ],
  "findings": [],
  "commit": "39574f9f262648167cc4f526851849c87c9d1e68",
  "tests": [
    {
      "project": "unit",
      "outcome": "passed",
      "count": "7593/7594",
      "skipped": 1
    }
  ],
  "worktree": [
    {
      "command": [
        "npm",
        "exec",
        "--yes",
        "--package=node@26",
        "--",
        "npm",
        "ci",
        "--no-audit",
        "--no-fund"
      ],
      "ok": true,
      "tail": "npm warn deprecated tsconfck@3.1.6: unmaintained\nnpm warn deprecated glob@10.5.0: Old versions of glob are not supported, and contain widely publicized security vulnerabilities, which have been fixed in the current version. Please update. Support for old versions may be purchased (at exorbitant rates) by contacting i@izs.me\n\n> postinstall\n> npm run generate --workspace @aeolus-fleet/core\n\n\n> @aeolus-fleet/core@0.0.0 generate\n> prisma generate\n\nLoaded Prisma config from prisma.config.ts.\n\nPrisma schema loaded from src/adapters/prisma/schema.prisma.\n\n✔ Generated Prisma Client (7.10.1) to ./src/adapters/prisma/generated in 649ms\n\n\nadded 899 packages in 20s\nnpm warn install-scripts 5 packages have install scripts not yet covered by allowScripts:\nnpm warn install-scripts   @prisma/engines@7.10.1 (postinstall: node scripts/postinstall.js)\nnpm warn install-scripts   esbuild@0.28.2 (postinstall: node install.js)\nnpm warn install-scripts   prisma@7.10.1 (preinstall: node scripts/preinstall-entry.js)\nnpm warn install-scripts   protobufjs@7.6.6 (postinstall: node scripts/postinstall)\nnpm warn install-scripts   ssh2@1.17.0 (install: node install.js)\nnpm warn install-scripts\nnpm warn install-scripts Run `npm install-scripts ls` to review, or `npm install-scripts approve <pkg>` to allow.",
      "attempts": 1
    }
  ],
  "notes": [
    "Red browser story reproduced text scrollWidth 58 px against clientWidth 2 px. The same story and all FleetTable and ActivityLine stories were green with the implementation (59/59).",
    "Repository check:push passed including 323 database expected-list integration tests, typecheck, lint, 7593 unit tests with one skipped, and query plans. No end-to-end specs run.",
    "Only the FleetTable layout changed: 6 percentage points moved from Runs on to Seen, Seen cell uses compact horizontal padding, and the existing flex items wrap at narrow content widths. Shared ActivityLine and all text formatting remain unchanged."
  ],
  "pitfalls": {
    "applied": [],
    "repeated": []
  },
  "files": [
    ".aeolus/runs/run_aeolus-fleet_2136_fix_02/implementation.md"
  ]
}
```
