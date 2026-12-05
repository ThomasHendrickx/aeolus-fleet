## 🛠 Implementor

**Summary**

The timeline projects the trierarch name for each claim from the claim's own preceding starting-prompt event (or the claiming ship itself when it is a trierarch). The console prefers that name to the raw reported location. The recorded location is unchanged, and hand claims continue to use the reported description or kind.

**Acceptance criteria**

- [x] AC1 and AC2: `history.integration.test.ts` exercises a trierarch and its crewed agent with differing ship and location names; `timeline-sentence.test.ts` verifies the displayed words, icon and tone.
- [x] AC3: The existing sentence tests cover both reported location fallbacks. The integration test checks a later hand claim is not attributed to the older trierarch.
- [x] AC4: The integration test reads the older claim on a separate page after the agent was released and crewed by hand. Its original trierarch and reported description are retained.
- [x] AC5: Existing timeline ordering, paging and reach tests are unchanged. The public-evidence plan test exercises the claim projection at history scale and checks that the starting-prompt index is used.

**How to verify**

On a trierarch-crewed ship page, compare the Timeline claim row with Location and Delivery. Open the trierarch's own page and inspect its claim. Release the agent, crew it by hand, and read its earlier claim with Load more.

- `npm exec --yes --package=node@26 -- npx vitest run --project core:integration packages/core/test/history.integration.test.ts packages/core/test/public-evidence-plan.integration.test.ts --maxWorkers 1`
- `npm exec --yes --package=node@26 -- npm run check:push`

**End-to-end scenarios affected**

None of the existing scenarios deliberately change. The planned new end-to-end ship-page scenario is for QA; no end-to-end test was added or run.

**Knowledge updates**

None.

**Notes for reviewer**

The timeline read resolves only claim events in the requested page. The preceding prompt is selected in fleet and stream order, using the existing indexed starting-prompt history. No current assignment or lease is required, and no historical event payload is written or modified.

```yaml
decision: done
```
