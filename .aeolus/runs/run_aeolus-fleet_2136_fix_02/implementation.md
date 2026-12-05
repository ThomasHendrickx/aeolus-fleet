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

## Finish repair (step 10)

The Guardrails job failed at Walk section because draft PR #2180 had only the run preamble. The approved implementation and regression commits are unchanged. Updated the PR body with a user-visible Walk and verified the actual body against `scripts/check-walk-section.ts` (Walk section: ok). No manual walk has been performed.

The stage unit tests passed (7593 passed, one skipped); Walk API replay with the updated body passed (6/6). The full repository `check:push` gate passed, including typecheck, lint, 323 integration checks, unit tests and query plans.

Preserve the following body when finishing the draft. CI must run for a new pull request event with the updated body, rather than rerunning the old event payload.

## Summary

The fleet List view now stacks the last-seen age above terminal activity in the Seen column, leaving readable activity text at laptop widths. The Report column keeps enough room for its next-step text.

```
Seen
  last-seen age
  terminal icon + activity kind and age
```

## Evidence

- Before: Activity Laptop reproduced 58 px of activity text in a 2 px client width.
- After: Activity Laptop and Activity Wide assert that the activity text fits within the Seen cell, the table fits its content area, and the report next step and row menu remain accessible. Review recorded 59/59 FleetTable and ActivityLine stories passing.

## Walk

Start state: an authenticated console operator on the fleet overview with crewed ships reporting recent activity of each kind, a ship with unknown or stale activity, a ship without observed activity, and a ship awaiting a session. Use a desktop browser.

1. Set the browser window to 1280 px wide.
   Shows: the fleet overview is usable at laptop width.
2. Select List.
   Shows: the Seen column displays last-seen age and the terminal activity icon and kind with its age (or unknown), without needing hover. A row without observed activity displays only its last-seen age; a row without a session has no age. The table and row actions remain within the available width.
3. Sort by Seen.
   Shows: rows reorder by last-seen age and the activity text remains readable.
4. Open a row action menu.
   Shows: the menu opens and its actions are accessible.
5. Dismiss the menu.
   Shows: the list is visible again.
6. Set the browser window to 1920 px wide.
   Shows: both age and activity remain readable, with neighbouring columns and report next steps usable.
7. Open a crewed ship's details.
   Shows: its existing full activity wording and hover title are unchanged.
8. Set the browser to a phone width and return to the fleet overview.
   Shows: the phone layout retains session metadata and its row actions.

## Merge danger

- Door: two-way. Reverting restores the former table proportions and Seen cell layout.
- Blast radius: console. Fleet List layout and adjacent desktop columns.

Closes #2136

```json
{
  "task": "run-aeolus-fleet-2136-fix-02-78ae56-10-implement",
  "issue": "https://github.com/ThomasHendrickx/aeolus-fleet/issues/2136",
  "status": "done",
  "runId": "run_aeolus-fleet_2136_fix_02",
  "step": 10,
  "stage": "implement",
  "decision": "done",
  "summary": "Repaired PR #2180’s missing Walk section; guardrail, Walk replay and full check:push pass with the approved UI unchanged.",
  "criteria": [
    {
      "id": "AC1",
      "criterion": "At a 1280 px window in fleet overview List view, the Seen cell visibly renders the activity kind and age (or the word unknown) alongside its last-seen age, without requiring hover, for every activity kind.",
      "met": true,
      "evidence": "fleet-table.tsx:227,323-326 (Seen 13%, last seen stacked above activity); fleet-table.stories.tsx ActivityLaptop (976 px, all kinds and unknown, text scrollWidth <= clientWidth, within Seen, 40 px rows), red on base in 9f4bebb37, passing at 9c0f6ce8b. End to end: QA."
    },
    {
      "id": "AC2",
      "criterion": "The 1920 px list continues to show both ages and the activity icon/text; a row without observed activity continues to show only its last-seen age, or nothing if it has no session.",
      "met": true,
      "evidence": "fleet-table.stories.tsx ActivityWide (1616 px) with triage and awaiting-ship assertions, passing. End to end: QA."
    },
    {
      "id": "AC3",
      "criterion": "At 1280 and 1920 px the table fits its available content width without horizontal scrolling or overlap, all column headers and the Ship, Status, Report, Squadron and labels, Runs on and Actions cells remain usable, and row menu and Seen sorting remain accessible.",
      "met": true,
      "evidence": "fleet-table.tsx:216-225,314 (Report 18% px-1, Runs on 25%); activityAtWidth asserts table width, row menu, Runs on tag and Report next step (red in 2d25254d3, green at 530201701); scratch probe at 976/1616 px over 15 stories found no new overlap, production next step ends 10.8 px inside Report. End to end: QA."
    },
    {
      "id": "AC4",
      "criterion": "Ship detail activity retains its existing full wording and hover title, unknown tone and null state; the phone list continues to show its existing session metadata and actions.",
      "met": true,
      "evidence": "activity-line.tsx and PhoneList untouched; activity-line.stories.tsx (5) and ActivityPhone, Phone, MockupRowsPhone passing. End to end: QA."
    }
  ],
  "findings": [],
  "commit": "1725ecb6d7e25ede59e71f1d67981b611600314a",
  "tests": [
    {
      "project": "unit",
      "outcome": "passed",
      "count": "7593/7594",
      "skipped": 1
    }
  ],
  "pr": "https://github.com/ThomasHendrickx/aeolus-fleet/pull/2180",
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
      "attempts": 1,
      "tail": "Generated Prisma Client (7.10.1) in 501ms; added 899 packages in 15s."
    }
  ],
  "notes": [
    "The failure was Guardrails / Walk section, not a product defect. The draft PR body now contains the required start state and numbered user-visible Walk, evidence, merge danger and issue link; the approved product diff remains unchanged.",
    "Walk section: ok against the updated body; Walk API replay 6/6; full check:push passed (323 integration tests, typecheck, lint, 7593 unit tests with one skip, query plans). No manual walk or end-to-end specs run.",
    "Preserve the Walk in the final PR body; CI must use a fresh pull_request event with the updated body, not rerun the old event payload."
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
