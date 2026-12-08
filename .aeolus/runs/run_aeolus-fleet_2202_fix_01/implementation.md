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
