# Flow Modernization Plan — Models, Subagents, and Prompt Currency

> **Historical record (v3.0.1 → v3.1.0 → v3.2.0).** Decisions here are
> preserved as written. Some have since been superseded — notably
> `max-parallel-tracks` (T4.2 kept it at 2; v3.3.0 raised it to 3 and added
> `max-parallel-reviews`) and the Claude Code rescue mechanics (T4.1's
> no-mid-turn-messaging premise no longer holds). See
> [`flow-opus5-alignment-plan.md`](./flow-opus5-alignment-plan.md) for the
> current contracts.

Tracking document for updating the `flow` plugin (v3.0.1 → v3.1.0) to current
Claude model best practices (Opus 4.8-era guidance: latest Opus / Sonnet /
Haiku tiers, Fable as premium opt-in) and to first-class Claude Code subagent
mechanics, while keeping Copilot CLI fully supported.

Status legend: `[ ]` not started · `[~]` in progress · `[x]` done · `[-]` dropped

---

## 1. Why (assessment summary)

The 2026-07 evaluation of the plugin found:

1. **Stale and invalid model defaults.** Skill tables and
   `docs/models-config-template.md` pin `claude-opus-4.7` / `claude-haiku-4.5`
   / `claude-sonnet-4.6` in dotted form. Dotted IDs are not valid API IDs
   (real IDs are dash-separated), and Claude Code's Agent tool does not accept
   model IDs at all — it accepts tier aliases (`haiku` / `sonnet` / `opus` /
   `fable`). Pinned versions also rot as new models ship.
2. **Table drift from duplication.** The Model Selection block is copy-pasted
   into 11 skills. Drift already exists: `map-codebase` lists
   Implementer/Reviewer roles it does not have; `swarm` lists a default model
   for the coordinator even though the coordinator is defined as the active
   session (whose model a skill cannot set); the key reference in
   `models-config-template.md` omits swarm's keys and most `scout` consumers.
3. **Subagent instructions don't use Claude Code's native mechanisms.** Skills
   say "spawn each role as a separate agent using the Agent tool" — generic
   agents shaped only by prompt. Claude Code supports custom agent definitions
   (frontmatter: description, tools, model, effort) that make role separation
   structural (e.g., a read-only reviewer), plus a built-in read-only
   `Explore` agent purpose-built for the scout role.
4. **Prompt patterns that now hurt.** Current-generation models follow
   severity filters literally: "report only substantive issues / skip nits"
   instructions depress reviewer recall — the model finds bugs and then
   declines to report them. Current guidance is coverage-first finding
   (report everything with confidence + severity) with filtering done at a
   downstream triage step. Flow already has the triage step; only the finding
   prompts need to change. Separately, heavy step-by-step prescription is
   documented to reduce output quality on the newest models.
5. **Stall/rescue machinery assumes capabilities Claude Code lacks.** The
   coordinator cannot send a "targeted status query" to a subagent mid-turn;
   Agent-tool subagents run to completion and return. Between-turn messaging
   (SendMessage) and background-task monitoring exist, but the protocol as
   written is partially unreachable in Claude Code.
6. **No effort guidance anywhere.** Effort is now a first-class quality/cost
   lever per role (scout low, implementer/reviewer high).

## 2. Locked decisions (maintainer, 2026-07-07)

| # | Decision |
|---|----------|
| D1 | **Fable is opt-in only**, never a default. Its home is complex planning/decomposition (plan escalation, swarm topology + synthesis). Requires explicit developer confirmation because of premium cost and always-on thinking. |
| D2 | **Both runtimes stay supported; Claude Code is the first-class target.** Ship Claude Code-native role agents; keep Copilot CLI behavior working. |
| D3 | **Runtime-split instructions are allowed** where capabilities genuinely differ (e.g., rescue/monitoring mechanics), as long as both paths are documented. |
| D4 | **No pinned model versions.** All defaults reference latest tiers (aliases on Claude Code: `haiku`/`sonnet`/`opus`/`fable`; "latest <tier>" wording for Copilot). `models.yaml` remains the escape hatch where a project may pin an exact model — Copilot CLI only, since Claude Code's Agent tool accepts aliases exclusively. |
| D5 | This document is the tracker; work lands as one coordinated v3.1.0 change set (Phase 5 may split into a follow-up). |

### Open questions — all resolved

- **OQ-1 — Implementer default tier.** **Resolved (maintainer, 2026-07-07):
  Sonnet.** Latest Sonnet is near-Opus on coding at ~1/3 the price; Opus
  remains a per-project `models.yaml` override for the hardest work.
- **OQ-2 — Copilot cross-vendor reviewer.** **Resolved: reworded to "latest
  GPT or latest Claude Opus"** in reviewer-role rows, keeping the cross-vendor
  review option without pinning a version (D4).
- **OQ-3 — Copilot agent-frontmatter tolerance.** **Resolved: verified
  empirically.** `npm run validate:runtime` passed Copilot CLI
  install/list/uninstall with the four role agents present (frontmatter keys
  `name`, `description`, `tools`, `model`, `effort`), and Claude Code
  session-only loading lists all seven `flow:*` agents. No fallback needed.

## 3. Target default model matrix

Single source of truth to be written into `plugins/flow/docs/model-selection.md`
(T1.1). Values are **tiers, not versions** (D4).

| Role | Work shape | Claude Code (Agent-tool alias / agent def) | Copilot CLI | Effort |
|------|-----------|---------------------------------------------|-------------|--------|
| scout | read-only discovery, triage, pre-slicing | built-in `Explore` agent when available; else `flow` scout agent (`haiku`) | latest Claude Haiku | low |
| implementer | scoped code changes (TDD) | `flow` implementer agent (`sonnet`, per OQ-1) | latest Claude Sonnet | high |
| domain (swarm) | bounded sub-problem, mixed | `sonnet` default; `opus` for architecture/security-shaped domains | same | high |
| planner | plan synthesis, judgment | `opus` | latest Claude Opus | high |
| reviewer / structured-check / final-reviewer | independent judgment on diffs/plans | `flow` reviewer agent (`opus`, read-only tools) | latest Claude Opus (or cross-vendor per OQ-2) | high |
| synthesizer (swarm) | integration judgment | `opus` | latest Claude Opus | high |
| coordinator | the active session | **not configurable by skills** — remove from all tables | same | n/a |
| complex-planning escalation | unusually hard decomposition/planning | `fable` — **opt-in only** (D1): offer it, state the cost, proceed only on explicit developer confirmation | n/a unless available | model-managed (always-on thinking) |

`models.yaml` keys stay as-is (`planner`, `implementer`, `reviewer`,
`structured-check`, `final-reviewer`, `scout`, plus swarm's `domain`,
`synthesizer`); values may be a tier alias or, where a runtime accepts one, an
exact model name (project-level pinning, D4).

## 4. Test-contract constraints (read before editing)

`plugins/flow/test/plugin-layout.test.js` pins exact text. Edits must preserve
these unless the task explicitly includes a test update:

- Every workflow skill: frontmatter `name`/`description`; sections `## Purpose`,
  `## When to Use It`, `## Project-Specific Inputs`, `## Workflow`,
  `## Required Gates`, `## Stop Conditions`, `## Example*`; phrases matching
  `factual (brief|context|facts)`, `rescue`, `durable …
  (artifact|report|summary)`, and the persistent team/squad/fleet
  out-of-scope sentence.
- 11 skills (plan, brainstorm, parallel-impl, pr-resolve, pr-ready,
  map-codebase, debug, swarm, e2e-tests, incident-rca, arch-review) must
  contain "Baked-in defaults" and "silently without prompting", and must NOT
  contain confirm-the-defaults prompt phrasings.
- `models-config-template.md` must contain "baked-in defaults silently" and
  "Create a config file only when you want persistent overrides".
- parallel-impl exact phrases: "soft-budget expiry is **not** by itself a
  rescue trigger", "prefer same-agent continuation in the same worktree and
  scope first", "do **not** spawn a second rescue agent or duplicate the track
  by default", "do **not** treat elapsed time alone as stall evidence",
  worktree isolation sentences, TDD/DRY/SOLID/complexity phrases,
  `ccc:conductor`, `/flow:worktree`, `/flow:pr-publish` references.
- swarm exact phrases: "soft budget → stall evidence → same-agent
  rescue/escalation → hard budget → stopped", same-agent-first and
  bounded-reconciliation sentences.
- README.md and `docs/workflow-usage-guide.md` carry mirrored phrases for
  deliver, idea-to-done, parallel-impl, pr-resolve, pr-ready, swarm,
  knowledge-refresh — any wording change in those skills must be checked
  against the README/guide assertions.
- Packaging test: `npm pack` must include manifests, docs, all skills, and
  `agents/sdd-*.md` (the `files` array already includes `agents/`, so new
  agent files ship automatically — add assertions anyway, T2.7).
- Umbrella tests + marketplace manifests + lockfile track the version string
  (see 3.0.1 changelog entry): a version bump touches
  `plugins/flow/package.json`, `plugins/flow/plugin.json`,
  `plugins/flow/.claude-plugin/plugin.json`, both marketplace manifests, and
  `package-lock.json` as applicable.

---

## 5. Phases and tasks

### Phase 1 — Model reference overhaul (low risk, no behavior change)

- [x] **T1.1** Create `plugins/flow/docs/model-selection.md` — the canonical
  model/effort reference: the matrix from §3, the alias policy (D4), the
  Fable opt-in policy (D1), per-role effort guidance, the resolution chain
  (models.yaml → session cache → baked-in defaults, silent), and the complete
  `models.yaml` key registry (all keys × consuming skills, including swarm).
- [x] **T1.2** Rewrite `docs/models-config-template.md`: remove dotted IDs;
  alias-based examples (`opus`, `sonnet`, `haiku`); note that exact model
  names are allowed as project-level pins; complete the key-reference table
  (add swarm's `domain`/`synthesizer`; list every scout consumer: plan,
  brainstorm, parallel-impl, pr-resolve, pr-ready, map-codebase, debug, swarm,
  e2e-tests, incident-rca, arch-review). Preserve the two test-pinned
  phrases (§4).
- [x] **T1.3** Update the Model Selection section in all 11 skills: keep the
  resolution-chain summary and the test-pinned phrases, replace the per-skill
  default tables with tier aliases + effort column + a pointer to
  `docs/model-selection.md`. Claude Code rows use Agent-tool aliases; Copilot
  rows use "latest <tier>" wording (OQ-2 for reviewer rows).
- [x] **T1.4** Fix drift: `map-codebase` table → scout + coordinator roles
  only; `swarm` → remove the coordinator model row and add a note that the
  coordinator is the active session; reconcile every skill's listed keys with
  its actual roles.
- [x] **T1.5** Run `node --test plugins/flow/test/plugin-layout.test.js`;
  adjust only assertions that referenced removed table text (expected: none —
  the pinned phrases are all being preserved).

**Acceptance:** no dotted model IDs anywhere in the plugin; no pinned model
versions outside models.yaml examples marked as "pinning"; all role tables
match each skill's actual roles; flow tests green.

### Phase 2 — Claude Code role agents (first-class target, D2)

- [x] **T2.1** Add `plugins/flow/agents/scout.md`: read-only tool policy
  (Read, Glob, Grep, read-only Bash), model `haiku`, effort low. System
  prompt: facts only, no recommendations, discovery-brief output shape, and a
  prescriptive description stating *when* to invoke it (trigger conditions in
  the description measurably improve delegation on current models).
- [x] **T2.2** Add `plugins/flow/agents/implementer.md`: full edit tools,
  model `sonnet` (OQ-1), effort high. System prompt: TDD-first, stay in
  scope, quality expectations (DRY, single-purpose units, low-complexity
  control flow), report files/tests/validation/blockers, commit at reviewable
  checkpoints.
- [x] **T2.3** Add `plugins/flow/agents/reviewer.md`: **read-only tools**
  (structural implementation/review separation), model `opus`, effort high.
  System prompt bakes in the coverage-first contract (see T3.1): report every
  finding with confidence + severity; never self-filter; the coordinator
  triages.
- [x] **T2.4** Add `plugins/flow/agents/synthesizer.md`: edit tools, model
  `opus`, effort high. System prompt: integrate without new scope, resolve
  interface conflicts, list residual ambiguities, run validation.
- [x] **T2.5** Update the "In Claude Code, spawn each role…" paragraphs in
  parallel-impl, pr-resolve, plan, map-codebase, swarm, pr-ready, debug,
  incident-rca, e2e-tests: point to the plugin role agents by qualified name;
  prefer built-in `Explore` for pure discovery fan-out; keep the existing
  generic-agent wording as the Copilot CLI path (D3).
- [x] **T2.6** Verify Copilot CLI tolerates the new agent files
  (`npm run validate:runtime`). If Copilot errors on Claude-specific
  frontmatter keys, fallback: keep frontmatter minimal (`description` only)
  and move tools/model/effort guidance into the body + skills, or split
  Claude-only agents into a directory Copilot does not load. **Outcome:
  Copilot CLI tolerated the frontmatter — install/list/uninstall verification
  passed with all four role agents in `agents/`; no fallback required.**
- [x] **T2.7** Extend `plugin-layout.test.js`: packaging assertions for the
  four new agent files; a layout test asserting each role agent's required
  frontmatter and its core contract line (e.g., reviewer read-only +
  coverage-first sentence).

**Acceptance:** `claude --plugin-dir ./plugins/flow` exposes the four role
agents; reviewer agent has no write tools; both runtimes pass
`validate:runtime`; tests cover the new files.

### Phase 3 — Prompt modernization (recall, effort, Fable opt-in)

- [x] **T3.1** Coverage-first reviewer contract. In parallel-impl §6 (and
  §7's re-review), plan §4, swarm §8, pr-ready §3/§5, pr-resolve's reviewer
  instructions, debug/incident-rca/e2e-tests reviewer roles, and diff-review
  where it frames review asks: replace "ask for only substantive issues /
  do not spend review budget on style-only nits" with: reviewer reports
  **every** finding with confidence + severity and does not self-filter;
  the **coordinator triage step** filters (blocker / fix-now / follow-up /
  not-applicable) and is where style-only nits get dropped. Check README and
  workflow-usage-guide mirrored phrases (§4) and update them plus their test
  assertions together.
- [x] **T3.2** pr-ready verification pass: after triage, run a bounded
  refute-style check on **blocker** findings only (one cheap read-only agent
  per blocker, or one batch pass): "attempt to refute this finding against
  the actual code; confirmed / refuted with evidence." Refuted blockers are
  downgraded with a note. Record in the readiness report (`verification:
  run|skipped`).
- [x] **T3.3** Effort guidance: per-role effort in `model-selection.md`
  (T1.1) and in the role-agent frontmatter (Phase 2). Skills mention effort
  only via the pointer — no per-skill duplication.
- [x] **T3.4** Fable opt-in escalation (D1): add to plan (planning-mode
  choice) and swarm (topology/decomposition + synthesizer choice) a short
  escalation clause: when the work is unusually complex (multi-system
  decomposition, high-ambiguity planning), the coordinator MAY offer the
  premium tier (`fable` alias) for the planner/synthesizer role, stating the
  cost tradeoff, and proceeds only on explicit developer confirmation. Never
  a default; never silent. Also document `planner: fable` as a valid
  models.yaml override in T1.1/T1.2.

**Acceptance:** no reviewer-facing severity self-filtering remains at the
finding stage in any skill; triage semantics unchanged; pr-ready report gains
the verification field; Fable appears only behind explicit confirmation
language; README/guide/tests stay in sync.

### Phase 4 — Runtime-fit orchestration mechanics (D3)

- [x] **T4.1** Runtime-split the monitoring/rescue mechanics in parallel-impl
  §5 (Core Rule 5 stays) and swarm §4/§5. Claude Code path: subagents run to
  completion and return — a running agent **is working** (this strengthens
  the existing "not stalled — it is still working" rule); progress
  observation applies to background tasks (task output monitoring) and
  worktree state; the "continuation nudge" is a follow-up message to an
  agent between turns, never mid-turn; replacement rules unchanged. Copilot
  path: keep the current protocol. Preserve every test-pinned rescue phrase
  (§4); simplify only choreography that no phrase pins, or update assertions
  in the same commit.
- [x] **T4.2** Concurrency: keep `max-parallel-tracks` default 2 for
  write-bearing implementer tracks; add an explicit exemption stating the cap
  does **not** apply to read-only fan-out (scouts, reviewers, map-codebase
  dimensions) — in Claude Code, launch independent read-only agents together
  in a single message. Update the defaults-contract doc if it describes the
  cap's scope.
- [x] **T4.3** Align worktree text: parallel-impl and the worktree skill name
  Claude Code's `isolation: "worktree"` as the first-class per-track path
  (auto-cleaned when unchanged), with `git worktree add` as the
  runtime-neutral path.

**Acceptance:** no instruction requires messaging a running Claude Code
subagent mid-turn; hard invariants intact; flow tests green (with any
coordinated assertion updates).

### Phase 5 — De-prescription pass (highest risk — may split to v3.2)

- [x] **T5.1** Audit the four longest skills (pr-resolve 636, parallel-impl
  603, idea-to-done 555, deliver 550 lines) for prior-model scaffolding:
  procedural narration that restates what gates already enforce, duplicated
  template bodies (point to `docs/workflow-artifact-templates.md` instead),
  and defensive repetition. Keep: gates, stop conditions, invariants, every
  test-pinned phrase. Target: meaningful reduction in always-loaded tokens
  without changing behavior contracts.
- [x] **T5.2** Smoke-validate before/after on Claude Code: run one
  representative invocation of parallel-impl (2 tracks) and pr-resolve
  against a sandbox repo; compare gate compliance and artifact output.
- [x] **T5.3** Decide: land with v3.1.0 or defer to a follow-up release.
  **Decision (2026-07-07): deferred to v3.2.** The v3.1.0 change set is
  already substantial (model overhaul, role agents, prompt modernization,
  runtime-split mechanics); de-prescription carries the highest behavioral
  risk and deserves its own smoke-validated pass. T5.1/T5.2 marked deferred,
  not dropped.

**Acceptance:** all tests green; no gate/stop-condition semantics changed;
line-count reduction recorded per skill.

### Phase 6 — Validation, docs, release

- [x] **T6.1** Full validation: `npm test` (umbrella), flow/ccc/patterns
  layout tests, `npm run validate:runtime` (both runtimes),
  `claude -p --plugin-dir ./plugins/flow` skill/agent listing check.
- [x] **T6.2** Version bump 3.0.1 → 3.1.0 across
  `plugins/flow/{package.json,plugin.json,.claude-plugin/plugin.json}`,
  marketplace manifests, and lockfile; keep identity metadata aligned
  (CLAUDE.md rule).
- [x] **T6.3** Update `plugins/flow/README.md` and
  `docs/workflow-usage-guide.md` for: role agents, model tiers/aliases,
  coverage-first review, Fable opt-in, read-only fan-out exemption.
- [x] **T6.4** Root `CHANGELOG.md` entry under `[3.1.0]` (Added: role agents,
  model-selection doc, pr-ready verification pass; Changed: tier-alias
  defaults, coverage-first review prompts, runtime-split rescue mechanics;
  Fixed: invalid dotted model IDs, model-table drift).
- [ ] **T6.5** Open PR referencing this document; include the assessment
  summary and per-phase diff notes.

---

## 6. Risks

| Risk | Mitigation |
|------|------------|
| Copilot CLI rejects Claude-style agent frontmatter (OQ-3) | T2.6 fallback: minimal frontmatter or Claude-only agent split; verified by `validate:runtime` before merge. |
| Coverage-first prompts increase review noise | Filtering moves to the existing coordinator triage step — net signal to the developer is unchanged; pr-ready's blocker verification (T3.2) guards against false blockers. |
| Test assertions coupled to old wording break mid-refactor | §4 inventory; every phrase-changing task updates skill + README + guide + test in the same commit. |
| De-prescription regresses behavior on older/other models | Phase 5 is last, smoke-validated, and may defer to v3.2 (T5.3). |
| Tier aliases mean behavior shifts when runtimes re-point "latest" | That is the intent (D4); models.yaml pinning remains the per-project stability valve and is documented as such. |

## 7. Progress log

| Date | Update |
|------|--------|
| 2026-07-07 | Assessment completed; decisions D1–D5 locked; plan created. |
| 2026-07-07 | OQ-1 resolved: Sonnet implementer (maintainer confirmed). |
| 2026-07-07 | Phase 1 complete: `docs/model-selection.md` created; `models-config-template.md` rewritten on tier aliases; all 11 skill Model Selection sections converted to tier tables with effort column; drift fixed (map-codebase roles, arch-review keys, brainstorm ideator→`planner` key, swarm coordinator row removed, key registry completed). |
| 2026-07-07 | Phase 2 complete: role agents `scout`/`implementer`/`reviewer`/`synthesizer` shipped (reviewer + scout read-only); skills point at them and at built-in `Explore`; layout + packaging tests added; OQ-3 verified — both runtimes load the agents. |
| 2026-07-07 | Phase 3 complete: coverage-first reviewer prompts in plan, parallel-impl, pr-resolve, pr-ready, swarm with coordinator triage; pr-ready blocker verification pass + report field + template update; Fable opt-in clauses in plan and swarm. |
| 2026-07-07 | Phase 4 complete: runtime-split monitoring notes in parallel-impl and swarm (hard invariants untouched); read-only fan-out exemption in parallel-impl + defaults contract; worktree skill documents Agent-tool `isolation: "worktree"` alternative. |
| 2026-07-07 | Phase 5 deferred to v3.2 (T5.3 decision). |
| 2026-07-07 | Phase 6: version 3.1.0 across all manifests, marketplace metadata, and lockfile; README layout updated; CHANGELOG entry added. All suites green (umbrella 5, flow 42, ccc 4, patterns 23); `validate:runtime` passed both runtimes; live check confirms all seven `flow:*` agents load in Claude Code. T6.5 (PR) pending maintainer go-ahead. |
| 2026-07-07 | v3.1.0 PR #46 opened; two review rounds resolved (18 threads: 13 pinning-wording partially-valid fixes, 1 field-name fix, 4 tool-policy threads — implementer/synthesizer now document their deliberate full-toolset policy, locked by tests); merge conflict with the ccc 4.0/4.1 train resolved; squash-merged to main as 8775fc0. |
| 2026-07-08 | Phase 5 (T5.1/T5.2) executed on `feat/flow-3.2-deprescription`: four implementer agents (cap 2 concurrent, per the plugin's own discipline) trimmed pr-resolve 629→495, parallel-impl 617→444, idea-to-done 555→453, deliver 550→395 (~24% combined). Independent hunk-by-hunk contract review: no blocker/major findings; 5 minor/nit fixes applied (Example direction, restored `merge target` field, auto-mode example annotation, stall-counter clause, example field), 2 nits declined. Full suite + `validate:runtime` green; all 21 skills load in Claude Code. Version 3.2.0 across manifests/marketplace/lockfile. |
