## 🔍 Analyst

**Problem statement**
Console developers and QA rely on desktop stories to verify responsive layouts. The Rule sets and MCP pages each label two stories as desktop 1440 and 1920, but use undefined legacy viewport names and no actual width assertions, leaving their desktop coverage unproven.

**Acceptance criteria**
- [ ] AC1: The Rule sets Desktop1440 and Desktop1920 stories declare the desktop viewport options, select the matching viewport via globals, and assert actual browser widths of 1440 and 1920 px respectively. _(ticket)_
- [ ] AC2: The MCP page Desktop1440 and Desktop1920 stories declare the desktop viewport options, select the matching viewport via globals, and assert actual browser widths of 1440 and 1920 px respectively. _(ticket)_
- [ ] AC3: The MCP Desktop1440 and Phone stories retain the existing 16 px relationship between the tabs and content; the existing story behaviour remains green. _(added, must)_

**Out of scope**
- Production UI, styles, routing, API and domain changes: this is a story configuration and test coverage fix.
- Other story viewport settings, including the ship-page redesign and unrelated legacy viewport settings. No shared preview changes are necessary.

**Relevant code**
- `packages/console/features/trierarchs/ui/organisms/rule-sets-panel.stories.tsx`: the two desktop stories currently use legacy defaultViewport with names absent from preview; existing catalogue fixtures exercise the ready state.
- `packages/console/features/trierarchs/ui/organisms/mcp-page.stories.tsx`: same defect; preserve its existing Desktop1440 and Phone play checks.
- `packages/console/.storybook/preview.tsx`: no named desktop viewport options; global theme and decorators should remain untouched.
- `vitest.config.ts`: console:stories is a Storybook addon-vitest browser project using headless Chromium.
- Historical commit `21d2d345c` (#2151) demonstrates the exact local metadata options, globals and Vitest-window assertion pattern in ship-page.stories.tsx; it is available in Git history, not the current checkout. Follow it without importing or editing the ship page.
- `.agents/skills/web-frontend/SKILL.md`: page stories or visual checks at 375, 1440 and 1920 px.

**Reach**
- None: only local metadata and play callbacks in the two story modules change. Their direct consumers are the Storybook viewer and console:stories Vitest project. The rendered RuleSetsPanel and McpPageStory, their fixtures, and unrelated stories remain unchanged. Regression is the complete two story modules, including the MCP Phone/Desktop1440 tab-spacing assertion.

**How to reach it**
Storybook: Trierarchs / Rule sets and Pages / Trierarchs / MCP servers, Desktop1440 and Desktop1920 each. The automated browser test is `npm exec --yes --package=node@26 -- npm run test:stories -- rule-sets-panel.stories.tsx mcp-page.stories.tsx` or the corresponding `vitest run --project console:stories` file filters.

**Test data needed**
- Rule sets ready catalogue and MCP ready configuration from the respective story args: existing. No live account or plugin required.
- Chromium browser for console:stories: existing QA environment prerequisite; install as configured if missing.

**Designs**
- None; this is correction of existing viewport coverage, not a visual redesign.

**Changes**
- `packages/console/features/trierarchs/ui/organisms/rule-sets-panel.stories.tsx`: declare desktop1440 (1440 x 900) and desktop1920 (1920 x 1080) in meta parameters.viewport.options; replace the two defaultViewport settings with globals.viewport.value and add exact browser window width assertions in each play callback.
- `packages/console/features/trierarchs/ui/organisms/mcp-page.stories.tsx`: same options and globals; add the exact width checks. Compose the existing 1440 tab-spacing assertion with its width check. Leave phone, ready and other semantic stories intact. Use the established Vitest browser check if needed to avoid an interactive Storybook preview assertion; do not skip width assertions in the automated browser runner.

**Test plan**
- For AC1/AC2, add the four browser-width assertions first and run the four targeted stories with the original metadata to obtain red evidence (the default width cannot satisfy both widths). Apply the metadata changes and rerun, verifying each by its named story and exact window width.
- For AC3, run both complete story modules under console:stories, retaining the existing MCP 16 px tab-spacing tests. No product unit/integration or end-to-end change is warranted because the runtime code is untouched.
- QA: automated console:stories browser project; no manual-only criteria.
- Looks: none; no design change.

**Decision:** analyzed

```yaml
decision: analyzed
size: small
```