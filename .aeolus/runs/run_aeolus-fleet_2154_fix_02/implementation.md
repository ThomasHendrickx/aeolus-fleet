## 🛠 Implementor

**Summary**
The ship page cut the report note off on one line (`truncate` in `FullReport`, `packages/console/components/molecules/report-line.tsx`). The note now flows on after the state word and icon and wraps, breaking long unbroken words (`wrap-anywhere`), so the whole note reads at every width. The task and step line of the full variant wraps too (`flex-wrap`): on a phone the two `shrink-0` parts were wider than the Location cell and spilled out of it. Rows (`RowReport`) are unchanged: one line, note truncated, whole text in the title. The `ReportLine` doc comment and its row in `docs/design/README.md` say so.

**Acceptance criteria**
- [x] AC1: the note shows in full at 1280 and 375, wraps, long tokens break: `ShipPageLongNote` (`report-line.stories.tsx`), `LongReport` and `LongReportPhone` (`ship-header.stories.tsx`) via `expectNoteInFull` (no ellipsis, no sideways overflow, several lines), `console:stories`.
- [x] AC2: with a 200-character note, task, step, changed time and Activity stay visible and the Location cell does not overflow: `LongReport`, `LongReportPhone` (visibility of `ship-report-task`, `ship-report-step`, `ship-report-changed`, `ship-activity`; cell `scrollWidth <= clientWidth`).
- [x] AC3: rows stay one truncated line with the full text in the title: `LongNoteRow` (`report-line.stories.tsx`) plus the existing row stories; `RowReport` untouched.
- [x] AC4: the state aligns with the first line of the note: the state is inline at the start of the note's first line (`align-top`); `ShipPageLongNote` checks their tops match.
- [x] AC5: `ReportLine` doc comment and the ReportLine row of `docs/design/README.md` updated.

**How to verify**
- `npx vitest run --project console:stories packages/console/components/molecules/report-line.stories.tsx packages/console/features/ship/ui/organisms/ship-header.stories.tsx` (81 passed; the three new ship-page stories failed on the red commit with `expected 'ellipsis' not to be 'ellipsis'`).
- `npm run typecheck`, `npm run lint`, `npm run test:unit` (7569 passed, 1 skipped).
- In the product: a crew reports a 200-character note with a task and a step (`report` `{"state":"working","note":"..."}`); open `/ships/<shipId>` at 1280 and 375 wide: the whole note reads in the Location cell; the fleet overview row stays one truncated line.

**End-to-end scenarios affected**
- none (`e2e/ship-page.e2e.test.ts` and `e2e/last-seen.e2e.test.ts` are regression only).

**Notes for reviewer**
- Deviation from the analysis: instead of keeping the state and the note side by side in a flex line (`items-start`), the note flows inline after the state and wraps under it. Side by side, the note got 37 px of a 107 px phone cell (the state word takes the rest), about 35 lines for a 200-character note; inline it uses the whole cell width and the state still sits on the note's first line (AC4).
- Also beyond the plan, needed for AC2: the task and step line of the full variant wraps (`flex-wrap gap-x-2`), since at phone width the task label and step were 141 px in a 107 px cell and overflowed into the next cell.
- `LONG_REPORT_NOTE` (built from `REPORT_NOTE_MAX_LENGTH`) and `expectNoteInFull` live in `packages/console/lib/fixtures/report.fixtures.ts`, shared by both story files.
- `check:push` was not run as a whole: its integration step needs Postgres containers; typecheck, lint and unit tests (its other steps) ran green. No Prisma module changed (query plans: none).

```result
decision: done
```
