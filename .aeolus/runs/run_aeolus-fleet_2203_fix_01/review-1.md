## 🧐 Reviewer (round 1)

**Verdict:** request-changes
**Commit:** fb35b186886a6cf8808e3c5b0ff088fb1da686d4

**Acceptance criteria**
- [x] AC1: Rule sets Desktop1440 and Desktop1920 declare `desktop1440` and `desktop1920` under meta `parameters.viewport.options` (`rule-sets-panel.stories.tsx:31-38`), select them with `globals.viewport.value` (`:228`, `:236`) and assert `window.innerWidth` 1440 and 1920 in their play callbacks (`:230-232`, `:238-240`). Test: those two stories in `console:stories`, red at 1200 px in `a1670fa25`, green now (run below).
- [x] AC2: MCP page Desktop1440 and Desktop1920 do the same (`mcp-page.stories.tsx:175-182`, `:324-338`). Test: those two stories in `console:stories`, red in `a1670fa25`, green now.
- [x] AC3: MCP Desktop1440 still runs `expectContentBelowTabs` after its width check (`mcp-page.stories.tsx:329`), and Phone still runs it at `mobile1` in the test runner, since `@storybook/addon-vitest` merges `MINIMAL_VIEWPORTS` with the story's options (`test-utils.js` `setViewport`). Both modules pass 55/55. The Storybook viewer is a different matter: see B1.

**Blocking**
- **B1** `packages/console/features/trierarchs/ui/organisms/rule-sets-panel.stories.tsx:31` and `packages/console/features/trierarchs/ui/organisms/mcp-page.stories.tsx:175`: the new meta `parameters.viewport.options` replaces Storybook's default viewport list in the viewer. The manager's `useViewport` does `options = MINIMAL_VIEWPORTS` only as a default when the parameter is missing, and `resolveViewport` falls back to the first option (`options[value] ?? options[keys[0]]`) for an unknown name. As a result, each module's `Phone` story (`globals: { viewport: { value: 'mobile1' } }`, `rule-sets-panel.stories.tsx:226`, `mcp-page.stories.tsx:317`) now opens in the Storybook viewer at Desktop 1440 instead of a phone width, and the viewer's viewport menu loses the phone and tablet sizes for both modules. The requirements name the Storybook viewer as a direct consumer (Reach), and the web-frontend skill asks for a 375 px page check. Only the test runner still sizes Phone right, because addon-vitest merges `MINIMAL_VIEWPORTS` itself. The change causes this regression; copying it from the ship page does not make it inherited. Fix, within the plan: in both metas, keep the defaults, for example `options: { ...MINIMAL_VIEWPORTS, desktop1440: …, desktop1920: … }` with `import { MINIMAL_VIEWPORTS } from 'storybook/viewport'`.

**Suggestions**
- `follow-up`: `packages/console/features/ship/ui/organisms/ship-page.stories.tsx` (from #2151) has the same fault: its `*Phone` stories use `mobile1` next to a meta-level `options` that has only the two desktop sizes. That is outside this ticket, so it should be filed as an issue.
- The same two desktop options and the same width guard now appear in three story modules. If more pages follow, a shared `desktopViewports` constant and an `expectWindowWidth` helper in a story support file would keep them in one place. This is not blocking, since the analyst ruled preview changes out of scope.

**Looked at**
- correctness: both metas and all four desktop stories; how Storybook 10 resolves `globals.viewport` against `parameters.viewport.options` in the manager (`useViewport` and `resolveViewport`) and in addon-vitest (`setViewport`), and what that does to the existing `Phone` stories (B1); the `__vitest_browser__` guard skips the width check in the viewer, as intended.
- reuse-placement: searched `packages/console` for `desktop1440`, `innerWidth` and viewport options. The only prior pattern is the ship page's (#2151, `21d2d345c`), which this change follows. There is no shared viewport constant or width helper to reuse (suggestion above).
- tests: `npm run test:stories -- rule-sets-panel.stories.tsx mcp-page.stories.tsx` at `fb35b1868` (code identical to `198725d58`): 2 files, 55/55 passed. The width assertions would fail on revert (red commit `a1670fa25`, 51/55 at 1200 px, per implementation notes and the analyse plan). eslint on both files: clean. `tsc --noEmit` in packages/console: 2 errors, both in `app/api/*/route.ts` (missing Next-generated `RouteContext` types), none in the changed files.
- accessibility: not applicable (story configuration and play assertions only, no UI change).
- api: not applicable (no interface other code calls).
- project-rules: AGENTS.md house and architecture rules, one pass each over the added lines of the two story files: no em dashes, English names, domain language unaffected, no `any`, no eslint-disable; web-frontend skill page widths (375, 1440, 1920): 1440 and 1920 now proven in the runner, 375 regressed in the viewer (B1). No knowledge files touched.

```json
{"decision":"changes","commit":"fb35b186886a6cf8808e3c5b0ff088fb1da686d4","blocking":[{"id":"B1","file":"packages/console/features/trierarchs/ui/organisms/rule-sets-panel.stories.tsx","finding":"Meta-level viewport options replace Storybook's default list in the viewer, so the Phone stories (mobile1) of Rule sets and MCP open at Desktop 1440; spread MINIMAL_VIEWPORTS into both metas' options."}]}
```
