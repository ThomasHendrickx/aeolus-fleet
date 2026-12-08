## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** 1425d36a6a6fe3937e29ada95945fdfe0f387ccb

**Acceptance criteria**
- [ ] AC1: Health stuck-delivery rows display the readable first-line words of a text/markdown message. Code: `features/health/services/health-view.ts:227` (`previewOf` through `messagePreviewOf`), `features/health/hooks/use-stuck-messages.ts:19` passes `contentType` (required, so the typecheck holds it). Test: `health-view.test.ts` "a stuck delivery preview". Not met for a Markdown message whose first line holds no words (B2): the row's message link loses its text and accessible name. End to end: QA.
- [x] AC2: Needs attention (ship Not handled) rows, desktop and phone. Code: `components/organisms/needs-attention-list.tsx:71`. Test: `features/ship/ui/organisms/needs-attention-list.test.ts` (both layouts, controls kept); its placement is B1. End to end: QA.
- [x] AC3: Squadron Kept messages rows. Code: `features/squadrons/ui/organisms/kept-messages.tsx:57`. Test: `kept-messages.test.ts` (words, sender, content type, flagship link). End to end: QA.
- [x] AC4: Plain text and JSON literal, styling and controls kept. Code: `lib/message-text.ts:200-203` returns the raw first line for non-Markdown; `Preview` keeps its truncate and mono classes and `title`. Tests: `message-text.test.ts` (plain, JSON, empty first line), both row tests (literal plain and JSON in both layouts, JSON mono class), `health-view.test.ts` (plain-text trimming kept).
- [x] AC5: One shared content-type-aware rule reusing the Markdown parser. Code: `lib/message-text.ts` `messagePreviewOf` over the existing `essenceOf` and `summaryOf`; all three surfaces call it, the two local helpers are gone. Check criterion: confirmed by reading the callers; `message-text.test.ts` covers it.

**Blocking**
- **B1** `packages/console/features/ship/ui/organisms/needs-attention-list.test.ts:1`: the test of `NeedsAttentionList` is left in the ship feature's folder after commit de102e513 moved the component back to `components/organisms/`. Web tests sit alongside what they test (aeolus-fleet-testing: "web: tests alongside"), and the ship feature now holds a test of a shared component it does not own. Fix: move these two cases beside the component: as play/interaction cases in `components/organisms/needs-attention-list.stories.tsx` (the way shared components are tested there), or as `components/organisms/needs-attention-list.test.ts` with `components/**/*.test.ts` added to the `console:unit` include in `vitest.config.ts`.
- **B2** `packages/console/lib/message-text.ts:202`: for a text/markdown payload whose first line parses to no words, `messagePreviewOf` returns an empty string where the old rows showed the line. Probed at 1425d36a6: a first line opening a code fence (```` ```ts ````), a thematic break (`---`, `***`) or a link definition (`[a]: https://...`) all give `""`. In Health the `drilldown-open` link (`stuck-drilldown.tsx:177-178`) then has no text and no accessible name, and the select checkbox reads "Select delivery:  from builder"; Not handled and Kept messages show a blank line. Fix within the design: when the Markdown summary is empty but the first line is not blank, fall back to the first line as written (for example `summaryOf(firstLine, true) || firstLine.trim()`), with a `message-text.test.ts` case for a code-fence first line.

**Suggestions**
- None beyond the blocking items. The ship Messages tab preview (`features/ship/services/message-line.ts`) stays separate, as the analysis scoped it out with #2151.

**Looked at**
- correctness: `messagePreviewOf`, `previewOf`, the hook and the three render sites; probed Markdown first lines (code fence, thematic break, definition, HTML comment, task list, table row, quote heading, ordered list, image, indented code, CRLF, escaped `#`) in a scratch test: only the wordless first lines misbehave (B2). CRLF, parameters on the content type and the empty first line are fine. Stored payloads and full-message views are untouched.
- reuse-placement: searched `packages/console` for other first-line splitters and preview helpers; the two local helpers were removed and the shared one sits in the console's root `lib/` beside the parser it reuses. `components/organisms/needs-attention-list.tsx` stays a shared props-only part, which is allowed. The leftover test placement is B1.
- tests: each surface's test asserts the readable words and fails on revert (the red commit 6ec917029 holds them before the fix). Ran at 1425d36a6: `vitest --project console:unit` on message-text, health-view, needs-attention-list, kept-messages, inbox-entries and inbox-thread tests: 6 files, 66 tests passed. Console typecheck passed; eslint on the nine changed files: 0 problems. Full suite not run (CI runs it).
- accessibility: the Health link and checkbox take their name from the preview, which the change can empty (B2); otherwise names, roles, truncation and focus are unchanged.
- api: not applicable; no endpoint, schema or core change.
- project-rules: AGENTS.md conventions and the console, testing and web-frontend skills over the added lines: house rules (npm, English, no em dashes, domain words) none; architecture and layer imports none (lint passes); tests alongside: B1; red-then-fix commit order holds (6ec917029 then 70e0de35a).

```yaml
decision: changes
commit: 1425d36a6a6fe3937e29ada95945fdfe0f387ccb
blocking: [B1, B2]
```
