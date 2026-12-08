## 🧐 Reviewer (round 2)

**Verdict:** approve
**Commit:** b7aa4bb1df1c328043755d1bc3c306d1c2f35dfb

**Acceptance criteria**
- [x] AC1: In the Rule sets stories, the meta declares `desktop1440` and `desktop1920` under `parameters.viewport.options`, next to the spread `MINIMAL_VIEWPORTS` (`rule-sets-panel.stories.tsx:31-40`). Desktop1440 and Desktop1920 select them with `globals.viewport.value` and assert `window.innerWidth` of 1440 and 1920 (`:229-244`). Test: those two stories in `console:stories`, red at 1200 px in `a1670fa25` and green at `b7aa4bb1d` (run below).
- [x] AC2: The MCP page stories do the same: options at `mcp-page.stories.tsx:176-184`, and globals and width assertions at `:325-341`. Test: those two stories in `console:stories`, red in `a1670fa25` and green at `b7aa4bb1d`.
- [x] AC3: `expectContentBelowTabs` still runs in MCP Phone (`mcp-page.stories.tsx:319-323`, `mobile1`) and in Desktop1440 after its width check (`:331`). Both modules pass 55/55. With `MINIMAL_VIEWPORTS` restored, `mobile1` also resolves in the Storybook viewer (see B1 below).

**Blocking**
- None. B1 (round 1) is fixed in `053fe24ba`. Both metas now spread `MINIMAL_VIEWPORTS` from `storybook/viewport` ahead of the two desktop options (`rule-sets-panel.stories.tsx:35`, `mcp-page.stories.tsx:179`). In the manager, `resolveViewport` looks up `options[value]`, so `mobile1` now resolves to its own phone size instead of falling back to the first key. The viewer's menu lists the phone and tablet sizes again. Stories with no viewport global have no `value`, so they stay responsive as before.

**Suggestions**
- `follow-up` (carried over from round 1): `ship-page.stories.tsx` (#2151) has the same `mobile1`-without-defaults fault. It should be filed as its own issue.
- The two desktop options and the width guard now repeat across story modules. If more pages adopt them, a shared viewport constant and an `expectWindowWidth` helper would keep them in one place. This is not blocking: preview changes are out of scope.

**Looked at**
- correctness: the round-2 diff (`fb35b1868..b7aa4bb1d`: one import and one spread per meta). Read Storybook 10's manager `useViewport` (`options = MINIMAL_VIEWPORTS` only when the parameter is absent) and `resolveViewport` (`options[value] ?? options[keys[0]]`, and no resolution without a value). Phone now resolves to `mobile1`. The desktop keys don't collide with any `MINIMAL_VIEWPORTS` key, and stories without globals are unaffected.
- reuse-placement: `MINIMAL_VIEWPORTS` is Storybook's own export, reused rather than redefined. No other viewport constant exists in `packages/console` to reuse.
- tests: `npm run test:stories -- rule-sets-panel.stories.tsx mcp-page.stories.tsx` at `b7aa4bb1d`: 2 files, 55/55 passed. The width assertions would fail on revert (red commit `a1670fa25`). eslint on both files: clean. `tsc --noEmit` in packages/console: the same 2 errors as round 1, both in `app/api/*/route.ts` (missing Next-generated `RouteContext`), none in the changed files.
- accessibility: not applicable (story configuration only, no UI change).
- api: not applicable (no interface other code calls).
- project-rules: one pass per AGENTS.md convention over the round-2 added lines (`import { MINIMAL_VIEWPORTS } from 'storybook/viewport'` and `...MINIMAL_VIEWPORTS,` in each file): no em dashes, no `any`, no eslint-disable, import order consistent; none found. Web-frontend page widths: 375 (phone, now in the viewer too), 1440 and 1920 are covered. No knowledge files touched.

```json
{"decision":"approve","commit":"b7aa4bb1df1c328043755d1bc3c306d1c2f35dfb","blocking":[]}
```
