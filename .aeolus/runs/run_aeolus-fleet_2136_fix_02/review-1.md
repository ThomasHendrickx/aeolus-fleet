## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** 89bb6a2d6b2a2d0494753aa446814df1b1614fd9

**Acceptance criteria**
- [x] AC1, at 1280 px the Seen cell shows the activity kind and age (or unknown) beside the last-seen age for every kind: `packages/console/features/fleet/ui/organisms/fleet-table.tsx:323-326` (compact cell padding, `flex-wrap`, Seen 15%); test `fleet-table.stories.tsx` `ActivityLaptop` (976 px content, all seven kinds and unknown, asserts `clientWidth > 0` and `scrollWidth <= clientWidth`; it failed red on the base layout per `9f4bebb37`). end to end: QA.
- [x] AC2, 1920 px keeps both values; no activity shows only last seen, no session shows nothing: same cell; test `ActivityWide` (1616 px), with the `triage` (no activity) and `awaiting-ship` (no session) assertions. end to end: QA.
- [ ] AC3, at 1280 and 1920 px every column stays usable without sideways scrolling: not met at 1280 px, the Runs on cell now clips its location tag (B1), and no test checks Runs on (B2).
- [x] AC4, ship detail activity and the phone list unchanged: `components/molecules/activity-line.tsx` and `PhoneList` are untouched by the diff; tests `activity-line.stories.tsx` (Row, RowUnknown, ShipPage, ShipPageUnknown, CrewedByHand) and `fleet-table.stories.tsx` `ActivityPhone`, `Phone`, `MockupRowsPhone`, all passing. end to end: QA.

**Blocking**
- **B1** `packages/console/features/fleet/ui/organisms/fleet-table.tsx:221`: the fix moves the clipping from Seen to Runs on. Runs on drops from 25% to 19%, and its `LocationTag` is `shrink-0` inside a `overflow-hidden` span (`RunsOn`, line 154). Measured in the Storybook browser at the 976 px content width of a 1280 px window (the same width as `ActivityLaptop`): the Runs on content box is 142 px while the harness and location tag of an ordinary Claude Code ship on a device is 165 to 170 px, so the tag is cut mid-word ("Claude Code · Dev…") with no ellipsis, and the model hint is pushed fully out of view (scroll width 213 px against 142 px). On the base layout the same box was about 197 px, so the tag fitted. Codex on cloud and Copilot keep their tag (127 and 137 px) but lose the model hint entirely (content 175 and 185 px). This breaks AC3 ("Runs on ... cells remain usable") and is the kind of moved problem step 8 rules out. Compliant fix within the design: give Seen its room without shrinking Runs on below its tag, for example stack the last-seen age above the activity line in the Seen cell (the issue's own suggestion, keeping Seen near its old share), or take the space from a column whose content truncates with an ellipsis and a title (Report or Squadron and labels), and keep the row inside the page width.
- **B2** `packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx:283`: `activityAtWidth` proves AC3 only for the action button and the table width; it never checks the neighbouring cells the criterion names, which is why B1 passes. Extend the play function to assert, per row at 976 and 1616 px, that the Runs on location tag fits its cell (`[data-slot=location-tag]` right edge within the cell's content box, or `scrollWidth <= clientWidth` of `fleet-runs-on` up to the truncating model hint), so the test fails on the current layout and passes with the fix.

**Suggestions**
- `fleet-table.tsx:323`: the Seen cell now pads 8 px while its sort header's label sits 16 px in (`TableSortHead` px-2 plus the button's px-2), so the Seen values no longer line up under their header as every other column does. Worth keeping aligned once B1 settles the layout.
- `fleet-table.stories.tsx:300`: the 40 px row-height assertion runs only for rows with both activity and last seen; a narrower window (the 64 px rail between sm and lg) wraps the Seen cell to two lines, which is acceptable, but nothing documents that intent. Optional comment.
- The `HarnessUnknown` tag (`lookout`, 292 px) overflows Runs on at both the old and new widths: pre-existing, `system follow-up`.

**Looked at**
- correctness: the Seen cell's flex and padding change, `COLUMN_WIDTHS`, `RunsOn`, `LocationTag`, `ModelHint`, `SeenTime`, `ActivityLine`, table atoms; measured every Runs on cell at 976 px and 720 px with a scratch story probe over the Activity, CopilotRunsOn, HarnessUnknown and MockupRows fixtures. Found B1.
- reuse-placement: no new function, constant, type or component; layout stays in the organism and the shared `ActivityLine` and `lib/activity.ts` are reused unchanged. None.
- tests: `vitest run --project console:stories` on `fleet-table.stories.tsx` and `activity-line.stories.tsx` at the worktree head f8287d6a4 (code as 89bb6a2d6): 59 passed, 0 failed, including `ActivityLaptop` and `ActivityWide`; eslint on both changed files clean. The new stories assert real geometry and failed red on the base (B2 covers their gap). No end-to-end specs run.
- accessibility: Seen sort button and row menu remain reachable (asserted in the new stories); no change to names, roles, focus or contrast; the clipped Runs on text in B1 is also a readability loss with no ellipsis.
- api: not applicable, no interface other code calls changed.
- project-rules: per convention over the added lines (`git diff -U0`): no em dashes, English, npm only, domain words (none); web layout in `features/fleet/ui` as the web-frontend skill places it (none); tests from scenarios with a red commit `9f4bebb37` before the green one (none). No knowledge updates.

```json
{
  "task": "run-aeolus-fleet-2136-fix-02-78ae56-3-review",
  "issue": "https://github.com/ThomasHendrickx/aeolus-fleet/issues/2136",
  "status": "done",
  "runId": "run_aeolus-fleet_2136_fix_02",
  "step": 3,
  "stage": "review",
  "decision": "changes",
  "summary": "Seen now reads at 1280 px, but taking 6 points from Runs on clips its location tag there; two blocking items.",
  "commit": "89bb6a2d6b2a2d0494753aa446814df1b1614fd9",
  "criteria": [
    {
      "id": "AC1",
      "criterion": "At a 1280 px window in fleet overview List view, the Seen cell visibly renders the activity kind and age (or the word unknown) alongside its last-seen age, without requiring hover, for every activity kind.",
      "met": true,
      "evidence": "fleet-table.tsx:323-326; fleet-table.stories.tsx ActivityLaptop (976 px, all kinds and unknown, text scrollWidth <= clientWidth), red on base in 9f4bebb37, passing at head. End to end: QA."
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
      "met": false,
      "evidence": "Not met: at 976 px content Runs on (19%) has a 142 px box while its shrink-0 location tag is 165-170 px for Claude Code, so the tag is clipped mid-word and the model hint hidden (content 175-218 px) (B1); no story checks Runs on (B2)."
    },
    {
      "id": "AC4",
      "criterion": "Ship detail activity retains its existing full wording and hover title, unknown tone and null state; the phone list continues to show its existing session metadata and actions.",
      "met": true,
      "evidence": "activity-line.tsx and PhoneList untouched; activity-line.stories.tsx (5) and ActivityPhone, Phone, MockupRowsPhone stories passing. End to end: QA."
    }
  ],
  "blocking": [
    {
      "id": "B1",
      "file": "packages/console/features/fleet/ui/organisms/fleet-table.tsx",
      "finding": "Moving 6 points from Runs on to Seen clips Runs on at 1280 px: its 142 px box cuts the shrink-0 LocationTag (165-170 px for Claude Code on a device) mid-word, and the model hint is hidden for every agent row (content 175-218 px); base gave about 197 px. Give Seen its room without shrinking Runs on below its tag: stack last seen over the activity line in Seen, or take the space from a column that truncates with ellipsis and title (Report, Squadron and labels)."
    },
    {
      "id": "B2",
      "file": "packages/console/features/fleet/ui/organisms/fleet-table.stories.tsx",
      "finding": "activityAtWidth checks only the action button and table width for AC3, so B1 passes. Assert per row at 976 and 1616 px that the Runs on location tag fits its cell, so the story fails on the current layout and passes with the fix."
    }
  ],
  "findings": [],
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
      "tail": "npm warn deprecated tsconfck@3.1.6: unmaintained\nnpm warn deprecated glob@10.5.0: Old versions of glob are not supported, and contain widely publicized security vulnerabilities, which have been fixed in the current version. Please update. Support for old versions may be purchased (at exorbitant rates) by contacting i@izs.me\n\n> postinstall\n> npm run generate --workspace @aeolus-fleet/core\n\n\n> @aeolus-fleet/core@0.0.0 generate\n> prisma generate\n\nLoaded Prisma config from prisma.config.ts.\n\nPrisma schema loaded from src/adapters/prisma/schema.prisma.\n\n\u2714 Generated Prisma Client (7.10.1) to ./src/adapters/prisma/generated in 496ms\n\n\nadded 899 packages in 22s\nnpm warn install-scripts 5 packages have install scripts not yet covered by allowScripts:\nnpm warn install-scripts   @prisma/engines@7.10.1 (postinstall: node scripts/postinstall.js)\nnpm warn install-scripts   esbuild@0.28.2 (postinstall: node install.js)\nnpm warn install-scripts   prisma@7.10.1 (preinstall: node scripts/preinstall-entry.js)\nnpm warn install-scripts   protobufjs@7.6.6 (postinstall: node scripts/postinstall)\nnpm warn install-scripts   ssh2@1.17.0 (install: node install.js)\nnpm warn install-scripts\nnpm warn install-scripts Run `npm install-scripts ls` to review, or `npm install-scripts approve <pkg>` to allow.",
      "attempts": 1
    }
  ],
  "pitfalls": {
    "applied": [],
    "repeated": []
  },
  "lessons": [
    {
      "text": "A layout fix that reallocates fixed table column percentages must assert the geometry of every neighbouring cell it shrinks, not only the target cell; shrink-0 content in an overflow-hidden cell clips silently.",
      "paths": [
        "packages/console/features/fleet/ui/organisms/fleet-table.tsx"
      ]
    }
  ],
  "notes": [
    "Story probe numbers: at 976 px content Runs on box 142 px; LocationTag 165 px (Claude Code, Device), 127 px (Codex, Cloud), 137 px (Copilot, Device); scrollWidth 175-218 px."
  ]
}
```
