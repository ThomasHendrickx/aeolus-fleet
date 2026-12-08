## 🛠 Implementor

**Summary**

One content-type-aware first-line preview uses the existing Markdown AST text summary. Health, ship Not handled and squadron Kept messages use it. Non-Markdown remains literal, and Health retains its old trimming behavior. The Not handled list and story remain in the original shared components location. This avoids the size inflation from a relocation while retaining the behavior and its regression coverage.

**Acceptance criteria**

- [x] AC1: Health stuck-delivery rows display the readable first-line words of a text/markdown message, including headings, bold, inline code and link labels without their Markdown delimiters. health-view.test.ts: a stuck delivery preview shows the Markdown first-line words; useStuckMessages passes contentType to previewOf.
- [x] AC2: Needs attention list rows (desktop and phone, currently the ship's Not handled section) display the same readable first-line words for Markdown messages. needs-attention-list.test.ts: shows the Markdown words in both desktop and phone rows without changing controls.
- [x] AC3: Squadron Kept messages rows display the same readable first-line words for Markdown messages. kept-messages.test.ts: shows the Markdown words with the sender, content type and full-message link.
- [x] AC4: Plain text and JSON retain their literal characters and existing styling; previews remain one line with ellipsis when necessary, and adjacent metadata, controls and full-message opening continue to work. message-text.test.ts and both row tests preserve literal plain and JSON; unchanged truncate classes and full-message navigation; health-view.test.ts keeps existing plain-text trimming. The full unit suite passed.
- [x] AC5: Use one content-type-aware conversion rule shared by the three surfaces, reusing existing Markdown parsing rather than three independent delimiter-stripping rules. message-text.ts exports messagePreviewOf using the existing summaryOf AST text extraction; all three surfaces call it. Existing full-message and inbox tests pass.

**How to verify**

- `npm exec --yes --package=node@26 -- npm run check:push`: passed. 539 unit files, 7,610 tests passed, one skipped; 324 integration tests passed; typecheck, lint and query-plan check passed.
- Check the Health cause view, a ship's Not handled section at desktop and phone widths, and a squadron's kept messages as described in the PR Walk.

**End-to-end scenarios affected**

None deliberately changed. This stage did not run end-to-end tests.

**Knowledge updates**

None.

**Notes for reviewer**

The shared parser handles Markdown only, and takes the raw payload's first line before parsing. It does not change stored payloads or inbox full-document behavior. No core, API or schema changes. The red commit includes the failing preview tests and the green commit makes them pass. The PR description checks pass.

**Step 3 send-back**

The runner rejected the initial component relocation under its size and red-first checks. Restored the original shared placement in a new commit with no history rewrite. The final console diff has 137 changed lines including tests; the existing Health regression test is declared as replayable red-test evidence. It failed before implementation with the literal Markdown line and passed on the completed change. The full push gate and PR description checks passed again.

```yaml
decision: done
```

## Fix, step 5

**Summary**

- B1: moved the Not handled regression tests beside the shared component and included shared component tests in console:unit.
- B2: fall back to the trimmed original Markdown first line if its parsed summary is empty. An empty original line stays empty.

**Acceptance criteria**

- [x] AC1: Health retains readable Markdown words and a non-empty first line for wordless markup, including fences, rules and definitions.
- [x] AC2: both Not handled layouts preserve the readable previews and controls; the test sits beside the component.
- [x] AC3: Kept message previews and links are unchanged by the fix.
- [x] AC4: literal text and JSON, truncation, metadata and actions retain their previous behavior.
- [x] AC5: all three surfaces still share the same parser and fallback.

**How to verify**

- Four new fallback examples failed before the fix and all passed after it; 50 focused unit tests passed.
- Full check:push passed: 539 unit files, 7614 tests passed and one skipped; 324 gate integration tests passed, typecheck, lint and query plans passed.
- All three PR description checks passed.

**End-to-end scenarios affected**

None. No end-to-end specs were run.

**Notes for reviewer**

Both blocking findings are fixed. The fallback is restricted to empty Markdown summaries; plain text and JSON remain literal.

```yaml
decision: done
```
