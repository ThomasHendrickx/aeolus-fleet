## 🧐 Reviewer (round 1)

**Verdict:** approve
**Commit:** 6824e39b289811277344bfe0b984a7baff205701

**Acceptance criteria**
- [x] AC1: timeline sentence wraps within row and viewport at 390 px: `packages/console/features/ship/ui/organisms/ship-timeline.tsx:103` (wrap-anywhere scoped to the timeline Sentence call site, so other Sentence users are unaffected); test `ship-timeline.stories.tsx` LongReport (text range rects inside row and viewport at 390 and 1440 px, no document scroll).
- [x] AC2: full report uses the header width at 390 px: `ship-header.tsx:158-161` and `:194` (Location and Ship id span both phone columns when a report exists); tests `ship-header.stories.tsx` LongReport / LongReportPhone (note wider than half the header at 390 px, full note geometry at 360, 375, 390, 1440, 1920, 2560 px).
- [x] AC3: neighbouring parts intact at phone width: header LongReport asserts state, task link href, step, changed time, activity, model, Crewed since, Commissioned, Ship id, Copy ship id; timeline LongReport asserts icon, time and that the nearby message button opens its message. The phone grid stays without holes (span 2, then 1+1, then span 2; without a report the old 2x2).
- [x] AC4: desktop unchanged: the span classes are `max-sm:` only; header LongReport at 1440/1920/2560 px and timeline LongReport at 1440 px pass, with no horizontal overflow.

**Blocking**
- None.

**Suggestions**
- `ship-timeline.stories.tsx:27`: the new LongReport story has no doc comment, unlike the stories after it, and sits directly against the `OwnerRetired` doc comment with no blank line; a one-line `local-path/** ... *` would keep the file's pattern.
- `ship-header.stories.tsx:129`: the half-width check runs only at exactly 390 px; at 360 and 375 px the same layout applies, so the check could run for every width below the `sm` breakpoint.

**Looked at**
- correctness: the MetaStrip grid at phone width with and without a report (no empty grid cells showing the border background), the operator kind that renders no report, desktop classes untouched, timeline wrap inherited by ShipName links in the sentence.
- reuse-placement: MetaCell gains an optional className through the existing `classNames` helper; `max-sm:col-span-2` and `wrap-anywhere` follow existing patterns in this file and `report-line.tsx`; no new helpers or duplicates.
- tests: `npm run test:stories -- --project console:stories --maxWorkers=1 ship-header.stories.tsx ship-timeline.stories.tsx` at 6824e39: 2 files, 72/72 passed. Red commit dcaceb1 holds only the story changes; the new assertions depend on the fix (pre-fix 390 px note width and sentence rects). eslint on the four changed files: clean. Console typecheck: clean. No existing e2e asserts the header layout (checked ship-page and last-seen e2e).
- accessibility: only grid spans and overflow-wrap change; DOM and reading order, labels and the Copy ship id button are unchanged.
- api: not applicable, no interface other code calls changed.
- project-rules: house rules over the added lines (no em dashes, English, domain terms), web-frontend placement in features/ship/ui: none.

```result
decision: approve
blocking: []
```
