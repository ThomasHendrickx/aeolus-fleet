## 🛠 Implementor

**Summary**

At phone widths the Location cell and Ship id cell span both columns when a current report exists, leaving Crewed since and Commissioned side by side. The timeline sentence wraps long unbroken text within its row. At desktop widths the four-column layout and existing report variant are unchanged.

**Acceptance criteria**

- [x] AC1: ShipTimeline Long Report browser story exercises 390 and 1440 px, with every sentence text rect in its row and the viewport. The pre-fix 390 px rect reached 988 px against a 365 px row edge.
- [x] AC2: ShipHeader Long Report and Long Report Phone browser stories check full note text geometry at six widths including 390 px, with the note wider than half the header at 390 px. Pre-fix note width was 65.5 px against the 171 px minimum.
- [x] AC3: Header Long Report checks Working state, linked task, step, changed time, activity, model, adjoining meta headings and Copy ship id; timeline Long Report checks icon, time and nearby message button opens its message.
- [x] AC4: Header and timeline story tests passed at desktop and phone widths; the desktop grid remains four columns, and the timeline geometry, message interaction and no horizontal scroll are verified at 1440 px.

**How to verify**

- `npm exec --yes --package=node@26 -- npm run test:stories -- --project console:stories --maxWorkers=1 ship-header.stories.tsx ship-timeline.stories.tsx`: 72/72 passed.
- `npm exec --yes --package=node@26 -- npm run check:push`: green, including 7,593 passed unit tests, one skipped, and 323 passed database integration tests.
- Open a crewed ship with a working report containing a long synthetic path; at 390 px, inspect the current report and timeline.

**End-to-end scenarios affected**

- None intentionally altered. The proposed new ship page regression is for QA; the browser stories already cover the geometry and adjacent interactions.

**Notes for reviewer**

No data or API changes, no list-mode report changes, and no new end-to-end tests written or run. The two changed components share the existing MetaCell and Sentence patterns. The red commit reproduces the narrow report note and clipped timeline sentence.

```result
decision: done
```

