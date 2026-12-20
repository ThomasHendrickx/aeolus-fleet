# Aeolus: guidelines for Claude Code

## Overview

### What Aeolus is

An agent fleet manager with two promises:
1. A fleet snapshot: which ships exist, what type they are, who crews them.
2. Guaranteed communication: no message is ever lost, and no send returns OK before the message is durably stored. The operator is not the fail-safe.

Aeolus is responsible for distribution, not execution. A ship acknowledges on receipt; what it does next is its own business.

### Source of truth

- docs/blueprint.md: product, language, behaviour.
- docs/architecture.md: stack, packages, code structure, tables.
- docs/build-plan.md: the slice order and what done means for each slice.
- docs/decisions/README.md: every decision in one line. Read it first; open a decision file only for its full rule. Keep decision files short: current rule, why, rejected. No history (git has it).
- docs/design/README.md: design system (parts, tokens, conventions). Look only; behaviour comes from the blueprint.

Every fact has one source of truth; everything else points to it, never copies it.

## Commands

- Scripts: `package.json` (`scripts`). The gate `npm run check:push` runs: `scripts/check-push.ts`; when it must pass: Quality.
- Package manager: House rules.

## Conventions

### House rules

- npm only (npm install, npm run, npm test). Never pnpm or yarn.
- English for all code, names, comments, commits, paths and database fields.
- No em dashes anywhere: code, docs, commits, PR text.
- Use the domain language from the blueprint (ship, type, crew, lease, commission, release, retire, delivery). Invent no synonyms or new terms: name the concrete parts, and split a block that covers two things.

### Architecture rules

- Packages: @aeolus-fleet/common (schemas, ids), @aeolus-fleet/ui (the UI parts every app shows), @aeolus-fleet/core and @aeolus-fleet/console, core's release train. Squadrons, the trierarch plugin, the trierarch with the Aeolus Fleet plugin, and the gateway are trains in their own repositories (decision 0049). Separate packages, decided.
- Ports and adapters. core/src/domain holds domain, use cases and ports, with no framework, Prisma, pg or tRPC imports. The lint rule enforces it.
- Contexts in core: registry, messaging, identity, shared. A context does not reach into another's internals.
- Prisma lives in src/adapters/prisma only. Locking and notify queries use typed raw SQL there.
- tRPC is the single API door. REST and MCP map onto the same ship procedures; they never hold logic of their own.
- Every fleet table has fleet_id (the installation's own tables: decision 0007). Every query is scoped by it.
- Ids are prefixed and time-ordered (flt_, shp_, msg_, dlv_, evt_, lse_, crd_, opr_, ses_, lbl_, lbv_, rfs_, req_, mtg_, sch_, dky_, cap_, med_), from common/src/ids.
- Every call is authorised for an actor (a ship, an account or the installation) by scopes and reach, read from the server, never from the request (0057); everything that sends or receives messages is a ship. The operator is the ship `argo` (decision 0012).
- Before 1.0.0 breaking changes are allowed (decision 0013). Keep designs minimal: no compatibility layers, no backward-compatibility work and no paid-product polish for zero customers. Flag such a request as overengineering.
- Every state change writes its event in the same transaction.
- Payloads are at most 256 KB. A message is the travelling ticket; the reference is where the content lives.
- Web follows the web-frontend skill: vertical by feature in its layout (features/<feature>/ with ui/, state/, hooks/, services/), shared props-only parts in components/, route layouts in app/. A feature still in the old layout (atoms/, molecules/, organisms/, lib/) moves when a change touches it; no migration PR. shadcn/ui on Base UI for atoms.

### Skills

Load the matching skills from `.claude/skills/` (Codex: `.agents/skills/`) before the work they name. They are mandatory, not suggestions:

- `software-development`: every code change.
- `screen-design`: any screen, page, mail or mockup change.
- `behaviour-driven-development` and `aeolus-fleet-testing`: every code change. Tests from approved scenarios and the guarantees, red, green, refactor per scenario (decision 0014).
- `domain-modelling` and `aeolus-fleet-core`: anything under `packages/core/src/domain` or `packages/core/src/adapters`.
- `typescript`: every `.ts` or `.tsx` change; with `aeolus-fleet-core` under `packages/core` or `packages/common`.
- `web-frontend` and `aeolus-fleet-console`: anything under `packages/console`.
- `web-frontend` and `aeolus-fleet-ui`: anything under `packages/ui`.
- `performance`: designing or building an API, a query, a list or a page that reads data.
- `code-review`: reviewing a branch, pull request or diff.
- `pull-request`: writing a pull request body.
- `writing-for-agents`: editing CLAUDE.md, a skill, or a doc agents read.

The `aeolus-fleet-*` skills live here. The others come from ThomasHendrickx/skills, pinned in `skills-lock.json`.

### Quality

- `npm run check:push` green before every commit, except a test-driven red commit that only adds the failing test and is labelled `(red)`. Zero lint errors.
- Every use case has unit tests with in-memory ports. Every adapter that touches Postgres has a Testcontainers test.
- Delivery guarantees are proven by tests: concurrency, rollback, restart. A guarantee without a test does not exist.
- Report a test as passing only after you saw it run by name.
- No any without a comment explaining why.

### Working

Do what the prompt and the docs ask, nothing more: done means the acceptance criteria are met, and earlier slices are not precedent.

- One slice per session, one PR per slice, kept thin. Commit per logical step, not one catch-up commit.
- A finding that does not block the criteria is not acted on: a real defect is filed as an issue, anything else goes in the PR.
- New core fleet functionality is built only from a design Thomas approved. A design goes purpose first, then the lessons to check against, then questions, with no detailed decisions before the purpose is agreed. A backbone design has a full flow diagram, happy and unhappy paths. Foundational work goes structure first, approved, then one part at a time.
- Repo text must serve the current commit. What git shows (what changed, the steps taken) lives in commits and the PR, never in files. Decisions go into the docs or an ADR as current state.
- New rules, checks, exceptions or process steps come only from Thomas: propose, never add.
- No self-review passes. The one review is a clean-room session after the PR.

## Architecture

- Component boundaries: docs/architecture.md (stack, packages, code structure, tables).
- Package and context boundaries, and the rules that hold them: Architecture rules.
- Architectural decisions: docs/decisions/README.md, one line each, pointing to its decision file.

## QA

- Platform: web.
- Suites: unit, integration (Postgres in Testcontainers), end-to-end (Playwright), stories (Storybook).
- How to run each suite: `package.json` (`test:*` scripts).
- How to prepare the host and run QA (Node, Docker, Playwright Chromium, end-to-end commands): `.aeolus/workflow.yml` (`qa`).

## Never

- Decide product behaviour the docs do not answer, or reopen a recorded decision: stop and raise it as a question.
- Disable the domain import lint rule (Architecture rules), or add an eslint-disable without a comment explaining why.
- Push a head that is not green.
- Edit the skills pinned in `skills-lock.json` here: change them in ThomasHendrickx/skills, tag a release, then `npx skills@1.7.2 add ThomasHendrickx/skills#<tag> --agent claude-code codex -y`.
