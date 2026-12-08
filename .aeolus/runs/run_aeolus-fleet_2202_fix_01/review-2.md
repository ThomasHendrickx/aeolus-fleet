## 🧐 Reviewer (round 2)

**Verdict:** approve
**Commit:** 952a18ecebc57fd6e301d6e6673e9b79b2289e46

**Acceptance criteria**
- [x] AC1: Health stuck-delivery rows show the readable first-line Markdown words. Code: `features/health/services/health-view.ts:227` (`previewOf` through `messagePreviewOf`), `features/health/hooks/use-stuck-messages.ts:19` passes `contentType`. Tests: `health-view.test.ts` "a stuck delivery preview"; `lib/message-text.test.ts` "keeps the first line when Markdown %s has no text" (code fence, `---`, `***`, link definition), so the `drilldown-open` link keeps its text and name. End to end: QA.
- [x] AC2: Needs attention (ship Not handled) rows, desktop and phone. Code: `components/organisms/needs-attention-list.tsx:71`. Test: `components/organisms/needs-attention-list.test.ts` (both layouts, controls kept), now beside the component and picked up by `console:unit`. End to end: QA.
- [x] AC3: Squadron Kept messages rows. Code: `features/squadrons/ui/organisms/kept-messages.tsx:57`. Test: `kept-messages.test.ts` (words, sender, content type, flagship link). End to end: QA.
- [x] AC4: Plain text and JSON stay literal; styling and controls kept. Code: `lib/message-text.ts:202` returns the raw first line for non-Markdown; the fallback applies only to Markdown. Tests: `message-text.test.ts` (plain, JSON, empty first line), both row tests (literal text, JSON mono class), `health-view.test.ts` (trimming kept).
- [x] AC5: One shared content-type-aware rule reusing the Markdown parser. Code: `lib/message-text.ts` `messagePreviewOf` over `essenceOf` and `summaryOf`; all three surfaces call it. Check criterion: confirmed by reading the callers; `message-text.test.ts` covers it.

**Blocking**
- None. B1 and B2 from round 1 are fixed in 9d9223b3d (red commit 67454615f first).

**Suggestions**
- None.

**Looked at**
- correctness: the round-2 change `summaryOf(firstLine, true) || firstLine.trim()` (`lib/message-text.ts:202`): a wordless Markdown first line now keeps its trimmed text; a blank or whitespace-only line stays empty; CRLF is trimmed; non-Markdown untouched. Health `previewOf` trims again, harmless. Rest of the change as reviewed in round 1, unchanged.
- reuse-placement: no new helpers; the moved test now sits beside `components/organisms/needs-attention-list.tsx`, and `vitest.config.ts` adds `components/**/*.test.ts` to `console:unit`, which picks up only that file today.
- tests: the new `it.each` cases fail on the round-1 code (empty summary) and pass now. Ran at 952a18ece (HEAD b341653d0 holds the same code): `vitest run --project console:unit` on message-text, needs-attention-list, health feature, kept-messages and inbox tests: 9 files, 77 tests passed. Console typecheck passed; eslint on the ten changed files: 0 problems. Full suite not run (CI runs it; the fix stage reports check:push green, 7614 passed, 1 skipped).
- accessibility: the Health drilldown link and select checkbox take their name from the preview, which can no longer be empty for a non-blank Markdown line; names, roles, truncation and focus otherwise unchanged.
- api: not applicable; no endpoint, schema or core change.
- project-rules: AGENTS.md house rules over the added lines (npm, English, no em dashes: none found, domain words) none; architecture and layering none (lint passes); tests alongside: holds after B1; red-then-fix commit order holds (67454615f then 9d9223b3d).

```yaml
decision: approve
commit: 952a18ecebc57fd6e301d6e6673e9b79b2289e46
blocking: []
```
