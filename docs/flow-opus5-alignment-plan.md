# Flow Opus 5 Alignment Plan — Runtime Capability Fixes

Tracking document for updating the `flow` plugin (v3.2.0 → v3.3.0) to current
Claude Code runtime mechanics and Opus 5 prompt behavior.

Predecessor: [`docs/flow-modernization-plan.md`](./flow-modernization-plan.md)
(v3.0.1 → v3.1.0 → v3.2.0). That document was written against Opus 4.8-era
guidance. Its locked decisions (D1–D5) still hold; this plan does not revisit
them. What changed is the **runtime**: three capability claims the skills
depend on are no longer true, and one of them makes `parallel-impl`
self-contradictory.

Status legend: `[ ]` not started · `[~]` in progress · `[x]` done · `[-]` dropped

---

## 1. Why (assessment summary)

The 2026-07-28 evaluation of `parallel-impl`, `pr-resolve`, and the other
workflow skills against Opus 5 + current Claude Code found:

1. **`parallel-impl`'s worktree instruction is unexecutable, and its own gate
   rejects it.** `skills/parallel-impl/SKILL.md:234` tells the Claude Code
   coordinator to use "Agent tool with `isolation: \"worktree\"` **and an
   external worktree path**". The Agent tool has no path parameter — it
   provisions a worktree the runtime chooses, inside the repository. A
   coordinator that follows this instruction then fails the skill's own
   verification item at `:413` ("Track work ran in a dedicated external
   worktree path outside the project directory — PASS / FAIL") and, per the
   skill's rules, must not declare the batch complete. Opus 5 treats PASS/FAIL
   checklists as binding, so this deadlock will actually fire.

2. **"The coordinator cannot reliably kill or stop a running agent" is now
   false.** Stated as a hard premise at `parallel-impl:133` and
   `pr-resolve:99`. `TaskStop` stops agent-team teammates and named background
   agents by name or ID. The rules' *conclusions* remain correct for
   foreground Agent-tool calls (the coordinator is not executing during a
   blocking call, so it genuinely cannot intervene), but the stated reason is
   wrong — and a false premise stated to Opus 5 suppresses use of a mechanism
   that does work.

3. **"The coordinator cannot query a running agent mid-turn" is now false, and
   it is the load-bearing assumption under the entire rescue protocol.**
   Stated at `parallel-impl:262-268` and `swarm:241`. `SendMessage` resumes a
   previously-spawned agent **from its transcript, with context intact**, by
   name. The "continuation nudge" that Step 5's budget machine is built to
   route around is now a first-class Claude Code mechanism — the cheapest
   recovery path in the skill. Phase 4 of the predecessor plan (T4.1)
   correctly documented the limitation as it stood; it no longer stands.

4. **Effort guidance is incomplete.** `docs/model-selection.md:60-67` names
   only `low` and `high`, and says "raise a planner or reviewer beyond `high`"
   without naming a value. The runtime now exposes five levels
   (`low | medium | high | xhigh | max`), so the instruction leaves Opus 5
   guessing at a setting it could apply.

5. **No per-task model escalation.** The role matrix is static per project via
   `models.yaml`. Implementer = `sonnet` remains the right default cost point
   (OQ-1 of the predecessor plan), but an Opus 5 coordinator is capable of
   judging *which single track* warrants more, and has no sanctioned way to
   act on that judgment.

6. **`subagent_type: "fork"` is an unmarked hazard.** Forked subagents inherit
   the coordinator's full context. That is useful for `pr-resolve` triage
   fan-out, and **disqualifying** for the reviewer role — it destroys the
   independence that `agents/reviewer.md` and `pr-resolve:41` are built on.
   No skill mentions it in either direction.

7. **Residual prior-model scaffolding in the highest-traffic path.** v3.2
   de-prescribed the four longest skills and was the right call. What remains
   is concentrated: `parallel-impl` Step 5's eight-state budget machine
   (`:273-290`) exists largely to route around finding 3, and `pr-resolve`
   states the same field list three times (`:248-263`, `:431-478`).

8. **`debug`'s context-hygiene pause is sized for a smaller context window.**
   `skills/debug/SKILL.md:115-129` mandates a full session restart at
   `max-failed-attempts`. The harness now auto-summarizes and Opus 5 runs at
   1M context. The valuable half — writing `## Failed Hypotheses` with
   DO-NOT-RETRY before continuing — should stay mandatory; the forced restart
   should not.

### Explicitly still correct — do not "fix"

- **Coverage-first review contracts** (`parallel-impl:298-306`,
  `pr-resolve:282`, `agents/reviewer.md`). Opus 5 still follows severity
  filters literally. "Report everything with severity + confidence, triage
  downstream" is exactly right and must survive every trim.
- **Tier aliases over pinned versions (D4).** Verified: the Agent tool `model`
  enum is exactly `sonnet | opus | haiku | fable`.
- **Structural role separation.** The read-only `flow:reviewer` tool policy is
  worth more under Opus 5, not less.
- **Factual API prescription.** `pr-resolve:149-200` (`PRRT_*` vs `PRRC_*`,
  reply-does-not-resolve, the 30-per-page REST default) is prescription that
  pays for itself. Distinguish it from procedural choreography when trimming.

---

## 2. Proposed decisions

| # | Decision | Status |
|---|----------|--------|
| D6 | **External worktrees stay the rule for named tracks.** The mechanism becomes `git worktree add` (via `/flow:worktree`) + the implementer calling `EnterWorktree({path})` as its first action. `isolation: "worktree"` is reserved for disposable single-agent surfaces, as `skills/worktree/SKILL.md:12` already scopes it. | Proposed |
| D7 | **Runtime-split stays (D3), but the Claude Code path gets the real mechanisms.** Name `SendMessage` for the nudge and `TaskStop` for confirmed termination, rather than describing workarounds. | Proposed |
| D8 | **Rescue invariants are unchanged.** Never two agents on one track; same-agent continuation first; nudge before rescue; one replacement attempt. Only the *reasons* and the *mechanics* change. | Proposed |
| D9 | **No capability-version guard.** Target current Claude Code; do not branch instructions on runtime version. Revisit only if a supported-floor requirement appears. | Proposed — see OQ-3 |
| D10 | **Trim only what finding 7 names.** No second general de-prescription pass in this release. | Proposed |

### Open questions

- **OQ-1 — `max-parallel-tracks` default.** The cap's stated rationale
  (`parallel-impl:112-113`, "do not launch all tracks at once and hope the
  runtime can handle it") is now the wrong reason: the runtime does handle it.
  The real constraints are review throughput and merge-conflict surface.
  *Proposed:* keep the default at **2**, reframe the rationale. Raising to 3
  is a maintainer call and is not assumed by any task below.
- **OQ-2 — `debug` forced restart.** Making the session restart an escalation
  the developer can decline is a behavioral contract change, not a wording
  change. *Proposed:* make it optional, keep the DO-NOT-RETRY write mandatory.
  Needs confirmation before T3.1 lands.
- **OQ-3 — Supported Claude Code floor.** D9 assumes current-runtime-only. If
  the plugin must support older builds, T2.1/T2.2 need a fallback paragraph
  rather than a replacement.
- **OQ-4 — `Workflow` tool exposure.** Whether to name it as a third
  escalation rung in `parallel-impl` at all. It matches the skill's shape
  closely (pipeline over tracks, native concurrency cap, schema-validated
  returns, resume) but requires explicit developer opt-in and cannot be
  auto-invoked. *Proposed:* one short paragraph in the existing escalation
  section, Phase 5, droppable without affecting anything else.

---

## 3. Basis for the runtime claims

The capability findings were verified against the **live tool schemas in the
evaluating session** (Claude Code, 2026-07-28), not from documentation:

| Claim | Evidence |
|-------|----------|
| Agent tool has no worktree-path parameter | Schema properties: `description`, `isolation`, `model`, `prompt`, `subagent_type` |
| `isolation: "worktree"` picks its own location | Tool description: "gives the agent its own git worktree (auto-cleaned if unchanged)" — no path input |
| `EnterWorktree` can enter an externally-created worktree | "Pass `path` instead of `name` to switch the session into a worktree that already exists… the path must appear in `git worktree list` for the repository that owns it" |
| `SendMessage` resumes a completed/running agent with context | "names keep working after an agent completes (a send resumes it from its transcript)"; Agent tool: "continue a previously spawned agent with its context intact" |
| `TaskStop` can stop agents | "To stop an agent-team teammate, pass its agent ID… To stop a background agent spawned with a name, pass that name as `task_id`" |
| Effort has five levels | Workflow `agent()` opts: `'low' \| 'medium' \| 'high' \| 'xhigh' \| 'max'` |
| `model` accepts tier aliases only | Agent tool enum: `sonnet`, `opus`, `haiku`, `fable` |
| `fork` inherits coordinator context | "`\"fork\"` forks yourself (the fork inherits your full conversation context…)" |

**Unverified end-to-end:** the `EnterWorktree({path})` bridge under D6 is sound
by the tool's stated contract but has not been executed in a real parallel-track
run. T2.4 exists to prove it before the wording ships.

---

## 4. Test-contract constraints (read before editing)

`plugins/flow/test/plugin-layout.test.js` pins exact text. Checked against this
plan's edits:

**Survives unchanged** (the phrase stays literally true under D6/D7 — do not
reword):

- `own git worktree outside the project\s+directory`
- `Do not run parallel implementers in\s+the main project working tree`
- `soft-budget expiry is \*\*not\*\* by itself a rescue trigger`
- `prefer same-agent continuation in the same worktree and scope first`
- `do \*\*not\*\* spawn a second rescue agent or duplicate the track by default`
- `do \*\*not\*\* treat elapsed time alone as stall evidence`
- swarm: `soft budget → stall evidence → same-agent rescue/escalation → hard budget → stopped`
- swarm: `prefer same-agent continuation in the same domain and context first`
- templates: `Worktree path: <external path outside project root>`
- README: `isolated track branches and external worktrees`, `same-agent continuation and\s+escalation over duplicate rescue tracks`
- guide: `isolated external worktrees`, `same-agent continuation preferred over duplicate rescue tracks`

**Requires a coordinated test update** (exactly one assertion):

- `plugin-layout.test.js:500` — `Track work ran in a dedicated external
  worktree path outside the project directory`. T1.2 rewords this gate to
  check that the implementer confirmed entry into its assigned worktree, which
  is what the track report can actually evidence. Update the assertion in the
  same commit.

**Also in scope for test edits:** new positive assertions for the mechanisms
this plan introduces (T1.4, T2.3). Everything else in
`docs/flow-modernization-plan.md` §4 still applies — in particular the
per-skill section contract, the "Baked-in defaults" / "silently without
prompting" phrases in all 11 model-selection skills, and the
README / `workflow-usage-guide.md` mirroring rule.

---

## 5. Phases and tasks

### Phase 1 — Worktree contradiction (blocking; ship first)

- [ ] **T1.1** `skills/parallel-impl/SKILL.md:234` — replace the
  `isolation: "worktree"` + external-path instruction with the D6 mechanism:
  `/flow:worktree` provisions `../{repo}-wt-{track}` via `git worktree add`;
  the implementer packet instructs the agent to call
  `EnterWorktree({path: "../{repo}-wt-{track}"})` as its **first action**.
  Also update `:158` so `isolation: "worktree"` is described as the
  disposable-surface option, not the per-track option.
- [ ] **T1.2** `skills/parallel-impl/SKILL.md:413` — reword the checklist item
  to verify the implementer confirmed entry into its assigned external
  worktree path (evidenced in the track report), not that the coordinator
  chose the path. Update `plugin-layout.test.js:500` in the same commit.
- [ ] **T1.3** `skills/parallel-impl/SKILL.md:244` and the Step 4 implementer
  packet (`:246`) — add the worktree-entry instruction to the packet field
  list so the implementer receives it, and add the entry confirmation to the
  required track report fields (`:247`).
- [ ] **T1.4** `agents/implementer.md` — add a contract line: when the packet
  names a worktree path, enter it before any file operation and report the
  path entered. Add a layout assertion for it.
- [ ] **T1.5** `skills/worktree/SKILL.md` — reconcile with D6: state that
  `EnterWorktree`/`ExitWorktree` are the Claude Code session-level mechanisms,
  that `EnterWorktree({path})` accepts worktrees this skill creates, and that
  the runtime's own `.claude/worktrees/` location applies to
  `isolation: "worktree"` and `EnterWorktree({name})` only.

**Acceptance:** a Claude Code coordinator following `parallel-impl` end-to-end
can satisfy every batch-checklist item; no instruction references an Agent-tool
parameter that does not exist; flow tests green.

### Phase 2 — Runtime capability claims

- [ ] **T2.1** `parallel-impl:129-155` and `pr-resolve:95-121` (Core Rule 5 /
  Core Rule 3) — replace the "cannot reliably kill" premise. New framing:
  foreground Agent-tool calls are uninterruptible *by construction* (the
  coordinator is not executing); for background or named agents, stop the
  original with `TaskStop` and confirm termination before replacing it. The
  three termination-confirmation conditions and the never-two-agents
  invariant (D8) are unchanged.
- [ ] **T2.2** `parallel-impl:261-271` (the runtime note) and `swarm:241` —
  replace the "cannot query mid-turn" claim. Claude Code path: deliver the
  continuation nudge via `SendMessage` to the agent's name, which resumes it
  from its transcript; progress observation still applies to worktree state,
  track-branch commits, and background-task output. Keep the Copilot CLI path
  (D3).
- [ ] **T2.3** `parallel-impl:273-290` — collapse the eight-state budget
  machine to four states (working → stall suspected → nudge → rescue or stop),
  preserving all four test-pinned phrases verbatim (§4) and every invariant in
  D8. Add assertions for the `SendMessage` nudge mechanism.
- [ ] **T2.4** Smoke-validate on a sandbox repo: one two-track `parallel-impl`
  run exercising `/flow:worktree` → `EnterWorktree({path})` → implementer →
  reviewer → merge, and one nudge delivered via `SendMessage`. Records the
  end-to-end evidence the §3 caveat calls for. **Blocks Phase 1 and 2 merge.**
- [ ] **T2.5** `parallel-impl:103-118` — reframe the concurrency-cap rationale
  per OQ-1 (review throughput and merge-conflict surface, not runtime
  capacity). Default stays 2 unless OQ-1 resolves otherwise. The read-only
  fan-out exemption at `:123-127` is unchanged and still correct.

**Acceptance:** no skill states a runtime limitation that the current runtime
does not have; every rescue invariant from D8 intact; test-pinned phrases
preserved; smoke run recorded in this document.

### Phase 3 — Model, effort, and delegation hazards

- [ ] **T3.1** `docs/model-selection.md:60-67` — name all five effort levels.
  Policy: `high` default for implementer / planner / reviewer / synthesizer;
  `low` for scouts; `xhigh` for the `pr-ready` final whole-diff reviewer and
  the swarm synthesizer; `max` never a default, developer-confirmed only.
- [ ] **T3.2** `docs/model-selection.md` — add per-task escalation: the
  coordinator may raise a single track's or fix's implementer to `opus` when
  the scout brief flags it high-ambiguity or cross-cutting, recording the
  reason in the track report. Does not change the `models.yaml` default
  (predecessor OQ-1 stands).
- [ ] **T3.3** `docs/model-selection.md` — add a delegation-hazards section:
  `subagent_type: "fork"` inherits coordinator context; useful for triage
  fan-out where the coordinator has already read the surface; **never** for
  the reviewer, structured-check, or final-reviewer roles, because it destroys
  the independence those roles exist to provide.
- [ ] **T3.4** `pr-resolve` Step 2 — note `fork` as an option for triage
  fan-out across many threads, with a pointer to T3.3's prohibition.
- [ ] **T3.5** `skills/debug/SKILL.md:115-129` — per OQ-2, make the fresh
  session an escalation the developer may decline; keep the SESSION.md write
  and DO-NOT-RETRY list mandatory. **Gated on OQ-2.**

**Acceptance:** effort values are nameable from the doc alone; the fork hazard
is stated once in the canonical reference and referenced elsewhere; no
per-skill duplication of the effort table (T3.3 of the predecessor plan).

### Phase 4 — Targeted de-prescription (finding 7 only)

- [ ] **T4.1** `pr-resolve:248-263`, `:431-478` — collapse the three
  restatements of the SESSION.md / gate field list to one authoritative copy
  plus references, matching the v3.2 method. Preserve the GitHub/Azure DevOps
  API detail at `:149-200` untouched — it is factual prescription that earns
  its length.
- [ ] **T4.2** Record before/after line counts per skill, as v3.2 did.

**Acceptance:** no gate or stop-condition semantics changed; reduction
recorded; tests green.

### Phase 5 — Optional: `Workflow` escalation rung

- [ ] **T5.1** Per OQ-4, add one paragraph to `parallel-impl:54-58` naming the
  `Workflow` tool as a third escalation rung above Fleet / agent-team mode,
  with the constraint that it requires explicit developer opt-in and cannot be
  auto-invoked. Droppable.

### Phase 6 — Validation, docs, release

- [ ] **T6.1** Full validation: `npm test`, all four layout test files,
  `npm run validate:runtime` (both runtimes), and the
  `claude -p --plugin-dir ./plugins/flow` skill/agent listing check.
- [ ] **T6.2** Version bump 3.2.0 → 3.3.0 across
  `plugins/flow/{package.json,plugin.json,.claude-plugin/plugin.json}`, both
  marketplace manifests, and the lockfile (CLAUDE.md identity-alignment rule).
- [ ] **T6.3** Update `plugins/flow/README.md` and
  `docs/workflow-usage-guide.md` for the worktree-entry mechanism and the
  nudge mechanism. Check every mirrored phrase in §4 before editing.
- [ ] **T6.4** Root `CHANGELOG.md` entry under `[3.3.0]` — Fixed: unexecutable
  worktree instruction and the gate deadlock it caused, false runtime
  capability claims in parallel-impl / pr-resolve / swarm; Changed: nudge and
  termination mechanics, concurrency-cap rationale, effort guidance; Added:
  per-task model escalation, fork delegation hazard.
- [ ] **T6.5** Open PR referencing this document.

---

## 6. Risks

| Risk | Mitigation |
|------|------------|
| `EnterWorktree({path})` does not behave as its contract states under subagent isolation | T2.4 smoke run is a merge blocker for Phases 1–2; fallback is prompt-level discipline (absolute paths in the packet) with the `:413` gate reworded accordingly. |
| Collapsing the budget machine (T2.3) loses a real invariant | D8 enumerates the invariants; all four test-pinned phrases are preserved verbatim and asserted. Rewrite is subtractive on choreography only. |
| Runtime capabilities shift again before release | §3 records the exact evidence and date, so the next evaluation can diff against it rather than re-deriving. D9 accepts current-runtime targeting. |
| Copilot CLI path degrades while the Claude Code path improves | D3/D7 keep the runtime split explicit; `validate:runtime` covers both in T6.1. |
| README / guide mirrored phrases drift out of sync | §4 lists them; T6.3 requires checking before editing, as in v3.1. |

---

## 7. Out of scope

- Revisiting predecessor decisions D1–D5 (Fable opt-in, dual-runtime support,
  runtime splits, no pinned versions, single change set).
- A general de-prescription pass beyond finding 7 (D10).
- Raising `max-parallel-tracks` (OQ-1 proposes keeping 2).
- New skills, new role agents, or changes to the SDD orchestration path.
