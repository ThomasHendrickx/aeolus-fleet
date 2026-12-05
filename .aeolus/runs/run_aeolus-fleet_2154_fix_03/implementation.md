## 🛠 Implementor

**Summary**

The ship page's full report note wraps normally and breaks unbroken references within its available width. The state aligns with the start of the note. Compact rows are unchanged.

**Acceptance criteria**

- [x] AC1: `LongReport` and `LongReportPhone` browser stories assert normal wrapping, no ellipsis, and line geometry at 360, 375, 1440, 1920 and 2560 px.
- [x] AC2: Those stories check the state, task, step, changed time, activity, neighboring metadata cells, and document width.
- [x] AC3: `LongNoteRow` asserts compact single-line ellipsis and visible state, task, step and age. All affected consumer stories passed.

**How to verify**

- Open a reporting ship on the console. Read its Location cell and resize the window; compare the report row in Fleet list view.
- Browser stories: `npm run test:stories -- report-line.stories.tsx ship-header.stories.tsx fleet-table.stories.tsx member-list.stories.tsx silent-members.stories.tsx`. 137/137 passed; the full-report stories failed first for the existing nowrap style.
- Unit suite: 7575 passed, 1 skipped. Workspace typecheck and changed-file lint passed.

**End-to-end scenarios affected**

None. The planned new real-page end-to-end scenario belongs to QA, and was not written or run in this stage.

**Knowledge updates**

None.

**Notes for reviewer**

No new helpers or contracts; the existing wrap-anywhere utility is reused only in FullReport. The row remains unchanged. The responsive stories cover the actual browser layout at the component boundary.

```yaml
decision: done
```
