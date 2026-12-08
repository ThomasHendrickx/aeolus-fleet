## 🔍 Analyst

**Problem statement**
Fleet operators scanning Health, Needs attention rows and squadron Kept messages see the literal Markdown syntax rather than the message's words. These lists have separate first-line extraction implementations and bypass the existing Markdown text conversion. The old overview Needs attention link now redirects to Health; its list component still renders the Not handled section on individual ship pages.

**Acceptance criteria**
- [ ] Health stuck-delivery rows display the readable first-line words of a text/markdown message, including headings, bold, inline code and link labels without their Markdown delimiters. _(ticket)_
- [ ] Needs attention list rows (desktop and phone, currently the ship's Not handled section) display the same readable first-line words for Markdown messages. _(ticket)_
- [ ] Squadron Kept messages rows display the same readable first-line words for Markdown messages. _(ticket)_
- [ ] Plain text and JSON retain their literal characters and existing styling; previews remain one line with ellipsis when necessary, and adjacent metadata, controls and full-message opening continue to work. _(added, must)_
- [ ] Use one content-type-aware conversion rule shared by the three surfaces, reusing existing Markdown parsing rather than three independent delimiter-stripping rules. _(added, check)_

**Out of scope**
- The ship Messages tab mid-word truncation defect from #2151; its domain preview in core is a different path. Opening the full message from the affected rows remains in scope as regression coverage.
- Changing the payload, message storage, delivery states, APIs, or full-message presentation.
- A new design or arbitrary changes to how a first line is selected for non-Markdown content.

**Relevant code**
- `packages/console/features/health/services/health-view.ts` and `hooks/use-stuck-messages.ts` (under the same feature): previewOf is payload-only; the hook already receives contentType from fleet.message. `ui/organisms/stuck-drilldown.tsx` renders the preview as truncated text, including the selection label and message link.
- `packages/console/components/organisms/needs-attention-list.tsx`: Preview is called by both DesktopTable and PhoneCards; preserves JSON typography, row actions and full-message opening. Follow the repository's feature placement rule when touching this old-layout component.
- `packages/console/features/squadrons/ui/organisms/kept-messages.tsx`: local preview splits the payload; the message already contains content type; retains sender, time, content-type label and flagship message link.
- `packages/console/lib/message-text.ts`: existing mdast/GFM parser, textOf, firstLeafOf and summaryOf flatten Markdown text; messageTextOf handles complete documents and currently only strips heading marks from the headline. Reuse the parsing rule for a lightweight first-line preview, not full document construction; preserve current full-document behaviour. Content-type essence is already recognised here. `lib/message-text.test.ts` covers existing headline and summary behaviour.
- `packages/core/src/domain/shared/read-ship-messages.ts`: separate ship Messages tab preview, not the source of these three rows.
- No applicable P1 pitfall: PR-body guardrail edits are unrelated to this UI defect.

**Reach**
- Health preview: previewOf ← useStuckMessages ← DrilldownContainer ← fleet-health/[cause]/cause-page.tsx; StuckDrilldown displays it in the selection accessible name and message link. Tests: health-view.test.ts, stuck-drilldown.stories.tsx, e2e/fleet-health.e2e.test.ts.
- NeedsAttentionList/Preview ← DesktopTable and PhoneCards ← NotHandled ← ShipPage (/ships/[shipId]); old /needs-attention redirects to /fleet-health and has its own regression scenario. Tests: needs-attention-list.stories.tsx and e2e/fleet-health.e2e.test.ts (not handled delivery live on ship page).
- KeptMessages ← squadron detail page (/squadrons/[squadronId]); links to flagship's Messages tab. Tests: kept-messages.stories.tsx; add a running-product case using the fake squadrons service supported by e2e/support/web.ts.
- Shared Markdown parser: messageTextOf ← lib/inbox-entries.ts (entries and replies), lib/inbox-thread.ts (conversation thread), lib/fixtures/inbox.fixtures.ts. Keep their existing rendering behaviour and run lib/message-text.test.ts plus inbox entry/thread regression tests. Do not change the unrelated core preview contract.

**How to reach it**
Sign in to the console. Open Health and a cause with stuck deliveries (local-path/undeliverable); open a ship with a Not handled delivery (/ships/[shipId]) and exercise both desktop and narrow layouts; open the detail of a squadron with kept messages (/squadrons/[squadronId]). In each, compare the row to its full message. The issue's legacy Needs attention path redirects to Health as the current code and e2e test confirm.

**Test data needed**
- Signed-in operator and test fleet: existing e2e fixture pattern.
- Markdown message whose first line is e.g. `# **Check** \`report\` [details](https://example.com)` and next line is unrelated; expected visible preview `Check report details`: created. Use existing health undeliverable and not-handled e2e fixture helpers, with Markdown content type supplied.
- Kept message with the same Markdown and non-Markdown controls: created via the fake squadrons endpoint fixture (web harness supports a fake service).
- Plain text containing literal Markdown-like characters, JSON, and long Markdown headlines: created, to verify literal content and truncation/adjacent controls. No production data or credentials needed.

**Designs**
- none; retain existing row layout, responsive behaviour, accessibility names and truncation.

**Decision:** analyzed

```yaml
decision: analyzed
size: standard
```
