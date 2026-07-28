# Flow Opus 5 Alignment Plan — Runtime Capability Fixes

Tracking document for updating the `flow` plugin (v3.2.0 → v3.3.0) to current
Claude Code **and Copilot CLI** runtime mechanics, and to Opus 5 prompt
behavior.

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
   agents by name or ID, and T2.4 confirmed that Agent-tool subagents *are*
   background agents — they return an ID and an explicit continue-via-
   `SendMessage` affordance. The rules' *conclusions* (never two agents on one
   track) still hold on their own merits, but the stated reason is simply
   wrong, and a false premise stated to Opus 5 suppresses use of a mechanism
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

### Copilot CLI findings (constraint: Copilot must keep working)

Verified against Copilot CLI 1.0.69 (see §3):

9. **`.copilot/models.yaml` is a plugin invention, not a Copilot feature.**
   Copilot CLI has never heard of it — the only occurrences under
   `~/.copilot/` are the plugin's own cached skill files. Copilot's *native*
   per-role selection is `subagents.agents.<agent-name>` in config, carrying
   `model`, `effortLevel`, and `contextTier` (each accepting `"inherit"`),
   configured via the `/subagents` command. **Corrected 2026-07-28:** that
   mechanism covers Copilot's *own* subagent roster and does not surface
   plugin-provided role agents, so it cannot retune `flow:*` roles — see §3.
   `models.yaml` remains the per-role lever on Copilot.

10. **Role-agent naming is already runtime-neutral.** Copilot resolves the
    plugin's agents as `flow:implementer`, `flow:reviewer`, `flow:scout`,
    `flow:synthesizer` — the same plugin-qualified form as Claude Code. The
    "In Claude Code use the role agents… in Copilot CLI spawn generic per-role
    agents" split at `parallel-impl:52` and `pr-resolve:39` is therefore
    obsolete: both runtimes have the named agents, and the Copilot half
    understates what Copilot can do.

11. **Effort levels differ per runtime, and `contextTier` is unused.** Copilot
    accepts seven effort levels (`none | minimal | low | medium | high | xhigh
    | max`); Claude Code accepts five (`low`…`max`). `model-selection.md` names
    two. Separately, Copilot's per-subagent `contextTier`
    (`default | long_context`) is a real quality lever, but it is unreachable
    for plugin role agents (§3), so T3.2 was dropped and no skill documents it.

12. **Both runtimes have subagent management, so the rescue runtime-split
    largely collapses.** Copilot has `/tasks` ("View and manage tasks
    (subagents and shell commands)") and `/fleet` ("Enable fleet mode for
    parallel subagent execution"). With Claude Code gaining `SendMessage` and
    `TaskStop` (findings 2–3), the nudge-and-terminate protocol is now
    expressible once, with per-runtime mechanism names rather than two
    different protocols.

13. **The verification harness itself is on deprecated Copilot paths.**
    `scripts/verify-runtime.mjs:149,151` uses direct local-path
    `copilot plugin install` and `--config-dir`. Copilot 1.0.69 warns that
    both are deprecated: "Only plugin@marketplace installs will be supported
    in a future release" and "Use the COPILOT_HOME environment variable
    instead." This is the one finding that will break CI on its own schedule
    regardless of anything else in this plan.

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

## 2. Decisions

| # | Decision | Status |
|---|----------|--------|
| D6 | **External worktrees stay the rule for named tracks.** The coordinator provisions with `git worktree add` (via `/flow:worktree`); the implementer works inside by **absolute path** (`git -C <worktree> …`, absolute reads/writes). `isolation: "worktree"` is reserved for disposable single-agent surfaces, as `skills/worktree/SKILL.md:12` already scopes it. **Revised after T2.4** — the original mechanism had the implementer call `EnterWorktree({path})`, which a subagent cannot do (see §3). | Accepted — follows from finding 1, corrected by T2.4 |
| D7 | **Runtime-split stays (D3), but the Claude Code path gets the real mechanisms.** Name `SendMessage` for the nudge and `TaskStop` for confirmed termination, rather than describing workarounds. | Accepted — follows from findings 2–3 |
| D8 | **Rescue invariants are unchanged.** Never two agents on one track; same-agent continuation first; nudge before rescue; one replacement attempt. Only the *reasons* and the *mechanics* change. | Accepted — unchanged contract |
| D9 | **No backwards compatibility.** Target the current release of both CLIs. Do not branch instructions on runtime version, do not keep fallback paragraphs for older builds, and do not preserve wording solely because an older runtime needed it. | **Locked (maintainer, 2026-07-28)** |
| D10 | **Trim only what finding 7 names.** No second general de-prescription pass in this release. | Accepted — scope control |
| D11 | **Copilot CLI remains a first-class runtime.** Every behavioral contract must be expressible on both CLIs. Where mechanisms differ, name both (D3); where they no longer differ, collapse the split rather than preserving it. | **Locked (maintainer, 2026-07-28)** |
| D12 | **Native runtime config is primary; `models.yaml` is demoted to an override layer.** Copilot honors `subagents.agents.<name>.{model,effortLevel,contextTier}`; Claude Code honors role-agent frontmatter (`model`, `effort`) plus the Agent tool `model` parameter. Both are applied by the runtime. `models.yaml` is applied only if the coordinator remembers to read it, so it stops being the headline mechanism — but it is **kept**, because it is the only *project-scoped* lever: native config is user-scoped (`~/.copilot/settings.json`), and a team wants model policy committed to the repo. | **Locked (maintainer, 2026-07-28)** — OQ-5 option (b) |
| D13 | **Role-agent references become runtime-neutral.** Per finding 10, skills name `flow:implementer` / `flow:reviewer` / `flow:scout` / `flow:synthesizer` once, without a per-runtime split. | Accepted — follows from finding 10 |
| D14 | **The concurrency cap exists to bound quota burn rate.** Not runtime capacity (the old, wrong reason), and not review throughput or merge-conflict surface (the reason proposed in this plan's first draft, also wrong). Concurrent agents burn 5-hour and weekly limits in parallel; the cap is what keeps an unattended batch from exhausting them. Every cap decision is evaluated against burn rate first. | **Locked (maintainer, 2026-07-28)** |

### Open questions — all resolved (maintainer, 2026-07-28)

- **OQ-1 — `max-parallel-tracks` default.** **Resolved: raise to 3, and bound
  concurrent top-tier reviewers.** The maintainer corrected the rationale
  itself: the cap has never been about runtime capacity, and it is not about
  review throughput either — *"it's about how fast it burns through 5-hour /
  weekly limits when not bounded."* See D14. A modest raise is acceptable
  "as long as we don't make it eat limits too fast," which makes 3 the
  landing point and forces the read-only exemption question below.
- **OQ-2 — `debug` forced restart.** **Resolved: make it optional.** The
  SESSION.md write and the DO-NOT-RETRY failed-hypothesis list stay mandatory;
  the fresh session becomes an escalation the developer may decline. T3.6 is
  ungated.
- **OQ-3 — Supported runtime floor.** **Resolved: current release only, both
  CLIs.** See D9. Tasks may delete legacy wording outright instead of
  guarding it.
- **OQ-4 — `Workflow` tool exposure.** **Resolved: include it.** One paragraph
  in the existing escalation section, flagged Claude-Code-only and
  opt-in-required. Phase 6 is no longer optional.
- **OQ-5 — How far to demote `models.yaml`.** **Resolved: option (b),
  demote but keep.** See D12. Native config leads; `models.yaml` is documented
  beneath it as the project-scoped override. The pinned template phrases in §4
  survive.

### Consequence of D14 — the read-only fan-out exemption needs a bound

`parallel-impl:123-127` exempts read-only fan-out from the cap entirely:
scouts, reviewers, and discovery passes "may run concurrently without
consuming implementer slots." That exemption was written under the *runtime
capacity* rationale, where read-only agents genuinely cost nothing to
parallelize.

Under D14 it does not survive intact. The reviewer role runs on the **top
tier at high effort** (`agents/reviewer.md`) — per-agent, it is the most
expensive thing the workflow spawns, more than the `sonnet` implementers the
cap governs. Exempting reviewers from a quota-burn cap while capping
implementers bounds the cheaper half of the system and leaves the more
expensive half unbounded, which is backwards. Raising implementers 2 → 3
makes it worse, because each extra track eventually produces another
concurrent review.

**Decision (follows from D14; maintainer may override):** split the exemption
by cost tier rather than by write access.

- **Scouts stay exempt.** Cheap tier, low effort, short-lived; serializing
  them buys nothing.
- **Concurrent top-tier reviewers get their own cap**, defaulting to the same
  value as `max-parallel-tracks` (3). A review that has to wait for a slot is
  a queued review, not a skipped one — the coverage contract is untouched.
- **Write-bearing implementers**: 3, per OQ-1.

This adds one key to the defaults contract (`concurrency.max-parallel-reviews`)
and is the only way the 2 → 3 raise does not silently increase burn rate.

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

### T2.4 smoke-run results (executed 2026-07-28) — one claim refuted

Two `flow:implementer` tracks were run against this repository with worktrees at
`../agent-orchestration-wt-smoke-{a,b}`, then merged and validated.

**Refuted: `EnterWorktree({path})` is not available to an implementer.** Both
tracks independently reported that `EnterWorktree` refused the switch; the same
path was then entered successfully **from the main session**, so the restriction
is subagent-specific. The tool contract states it directly: switching by `path`
works "from agents whose working directory was pinned at launch (subagent
isolation or explicit cwd)" but "**the target must be a worktree under
`.claude/worktrees/` of the same repository**." An external worktree is not, so
a spawned implementer can never enter one. The first draft of D6 read the
main-session clause and missed the pinned-agent clause.

**Confirmed: absolute-path discipline is sufficient**, and was what both agents
fell back to unprompted. Verified after the run: each track's files existed only
in its own worktree, the main working tree stayed clean throughout, each track
committed on its own branch, TDD order was followed (test first, observed
failing, then implementation), and declared scope held. Merging both track
branches into an integration branch produced no conflicts and 8/8 passing tests.

**Confirmed: the `SendMessage` continuation nudge works as findings 2–3 claim.**
The nudge resumed a completed agent from its transcript and it answered using
**zero tool calls**, restating its validation command, exact pass/fail counts,
and implemented function name from memory — i.e. context genuinely survived the
resume, which is the property the rescue protocol depends on.

**New: Agent-tool subagents run as background agents.** Both tracks returned an
agent ID with an explicit affordance to continue them via `SendMessage`, and
`TaskStop` accepts named background agents. Finding 2's hedge that "foreground
Agent-tool calls are uninterruptible by construction" does not describe current
Claude Code — T2.1 should drop the hedge rather than preserve it.

### T5.4 result — Copilot needs a path grant the plan had not anticipated

Copilot CLI verifies file paths against an allowed list, and an external
worktree is by definition outside the project directory. Probed directly: a
Copilot agent asked to write into `../agent-orchestration-wt-copilot-probe`
was refused on **every** operation, including a plain `ls`, with "Permission
denied and could not request permission from user". Re-running the identical
prompt with `--add-dir <worktree>` succeeded and the file landed.

So D6 does need one Copilot-specific step after all: the coordinator must
allow each track worktree (`--add-dir` at launch, `/add-dir` in session)
before launching that track's implementer. This does not degrade gracefully —
without it the track fails on its first file operation — so it belongs in the
pre-flight gate, not in prose. Recorded in `parallel-impl` Core Rule 6 and the
Step 3 gate, in the `worktree` skill as part of provisioning, and in the
implementer contract as a blocker the agent must report rather than try to
resolve (it cannot grant itself path access).

### Copilot CLI (v1.0.69, verified 2026-07-28)

| Claim | Evidence |
|-------|----------|
| `.copilot/models.yaml` is not a Copilot feature | `grep -rl models.yaml ~/.copilot/` matches only the plugin's own cached skills and one log line; absent from `copilot help config` |
| Native per-subagent selection exists | `copilot help config`: "`subagents.agents.<agent-name>`: per-subagent model, effortLevel, and contextTier selection… Each field can be set to `\"inherit\"`… Configure interactively with the /subagents command" |
| Seven effort levels | `--effort, --reasoning-effort <level>` choices: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` |
| Per-subagent context tier | `contextTier` config key; `--context <tier>` choices `default`, `long_context` |
| Plugin agents load and are plugin-qualified | Isolated-config install of `./plugins/flow`, then `copilot -p "List every agent (subagent) name available from the loaded flow plugin…"` returned `flow:implementer`, `flow:reviewer`, `flow:scout`, `flow:synthesizer`, `flow:sdd-{plan,specify,tasks}` |
| Subagent and parallel-execution management | `copilot help commands`: `/tasks` — "View and manage tasks (subagents and shell commands)"; `/fleet` — "Enable fleet mode for parallel subagent execution" |
| Harness uses deprecated install paths | Install run emitted: "Direct plugin installs (repos, URLs, local paths) are deprecated. Only plugin@marketplace installs will be supported in a future release." and "`--config-dir` is deprecated. Use the COPILOT_HOME environment variable instead." |

**Caveat on the agent-name check — resolved.** T5.1 now pins the qualified
names with harness assertions on both runtimes, so this no longer rests on a
one-off model response.

**The `subagents.agents.<agent-name>` question is closed, in the negative
(maintainer, 2026-07-28).** `/subagents` does **not** list the plugin's role
agents at all, so there is no key spelling to get right — Copilot's native
per-subagent config covers its own subagent roster and cannot retune `flow:*`
roles. Consequences:

1. **T3.2 is dropped, not deferred.** `contextTier` is a real Copilot lever
   but it is unreachable for plugin role agents, so documenting it as a
   per-role tuning knob would send developers to a screen that does not list
   the roles.
2. **D12's justification changes.** `models.yaml` was kept for being
   project-scoped. On Copilot it turns out to be more than that: it is
   effectively the *only* per-role lever a project has over `flow:*` models,
   which retires any lingering case for OQ-5 option (c).
3. **Finding 9 was half right.** `subagents.agents.<name>` is genuinely
   Copilot's native mechanism and `models.yaml` is genuinely a plugin
   invention — but the native mechanism does not reach the objects this
   plugin ships, so it cannot replace the invention.
4. Whether Copilot honours role-agent frontmatter `model` / `effort` remains
   unverified. Docs say so explicitly rather than implying it works.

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

**At risk from the D12 / OQ-5 demotion** — check before editing
`docs/models-config-template.md`:

- `baked-in defaults silently`
- `Create a config file only when you want persistent overrides`
- the "Baked-in defaults" / "silently without prompting" phrases asserted
  across all 11 model-selection skills

Demoting `models.yaml` under option (b) should leave all of these intact, since
the resolution chain keeps its shape and only reorders which mechanism leads.
Option (c) would not.

**Also in scope for test edits:** new positive assertions for the mechanisms
this plan introduces (T1.4, T2.3, T5.1). Everything else in
`docs/flow-modernization-plan.md` §4 still applies — in particular the
per-skill section contract, the "Baked-in defaults" / "silently without
prompting" phrases in all 11 model-selection skills, and the
README / `workflow-usage-guide.md` mirroring rule.

---

## 5. Phases and tasks

### Phase 1 — Worktree contradiction (blocking; ship first)

- [x] **T1.1** `skills/parallel-impl/SKILL.md:234` — replace the
  `isolation: "worktree"` + external-path instruction with the D6 mechanism:
  `/flow:worktree` provisions `../{repo}-wt-{track}` via `git worktree add`;
  the implementer packet instructs the agent to call
  `EnterWorktree({path: "../{repo}-wt-{track}"})` as its **first action**.
  Also update `:158` so `isolation: "worktree"` is described as the
  disposable-surface option, not the per-track option.
- [x] **T1.2** `skills/parallel-impl/SKILL.md:413` — reword the checklist item
  to verify the implementer confirmed entry into its assigned external
  worktree path (evidenced in the track report), not that the coordinator
  chose the path. Update `plugin-layout.test.js:500` in the same commit.
- [x] **T1.3** `skills/parallel-impl/SKILL.md:244` and the Step 4 implementer
  packet (`:246`) — add the worktree-entry instruction to the packet field
  list so the implementer receives it, and add the entry confirmation to the
  required track report fields (`:247`).
- [x] **T1.4** `agents/implementer.md` — add a contract line: when the packet
  names a worktree path, enter it before any file operation and report the
  path entered. Add a layout assertion for it.
- [x] **T1.5** `skills/worktree/SKILL.md` — reconcile with D6: state that
  `EnterWorktree`/`ExitWorktree` are the Claude Code session-level mechanisms,
  that `EnterWorktree({path})` accepts worktrees this skill creates, and that
  the runtime's own `.claude/worktrees/` location applies to
  `isolation: "worktree"` and `EnterWorktree({name})` only.

**Acceptance:** a Claude Code coordinator following `parallel-impl` end-to-end
can satisfy every batch-checklist item; no instruction references an Agent-tool
parameter that does not exist; flow tests green.

### Phase 2 — Runtime capability claims

- [x] **T2.1** `parallel-impl:129-155` and `pr-resolve:95-121` (Core Rule 5 /
  Core Rule 3) — replace the "cannot reliably kill" premise. New framing per
  the T2.4 result: Agent-tool subagents run as background agents, so the
  coordinator stops one with `TaskStop` and confirms termination before
  replacing it. Do **not** carry over this plan's earlier hedge about
  uninterruptible foreground calls — T2.4 showed it does not describe current
  Claude Code. The
  three termination-confirmation conditions and the never-two-agents
  invariant (D8) are unchanged.
- [x] **T2.2** `parallel-impl:261-271` (the runtime note) and `swarm:241` —
  replace the "cannot query mid-turn" claim. Claude Code path: deliver the
  continuation nudge via `SendMessage` to the agent's name, which resumes it
  from its transcript; progress observation still applies to worktree state,
  track-branch commits, and background-task output. Keep the Copilot CLI path
  (D3).
- [x] **T2.3** `parallel-impl:273-290` — collapse the eight-state budget
  machine to four states (working → stall suspected → nudge → rescue or stop),
  preserving all four test-pinned phrases verbatim (§4) and every invariant in
  D8. Add assertions for the `SendMessage` nudge mechanism.
- [x] **T2.4** Smoke-validate on a sandbox repo: one two-track `parallel-impl`
  run exercising `/flow:worktree` → `EnterWorktree({path})` → implementer →
  reviewer → merge, and one nudge delivered via `SendMessage`. Records the
  end-to-end evidence the §3 caveat calls for. **Blocks Phase 1 and 2 merge.**
- [x] **T2.5** `parallel-impl:103-118` — replace the concurrency-cap rationale
  with D14: the cap bounds **quota burn rate** against 5-hour and weekly
  limits. Delete "do not launch all tracks at once and hope the runtime can
  handle it" — the runtime is not the constraint and never was. Raise
  `max-parallel-tracks` default 2 → 3 per OQ-1.
- [x] **T2.6** `parallel-impl:123-127` — rewrite the read-only fan-out
  exemption per the D14 consequence: scouts stay exempt; concurrent top-tier
  reviewers get their own cap (`concurrency.max-parallel-reviews`, default 3);
  the exemption is stated in terms of cost tier, not write access. Keep the
  "launch independent read-only agents together in a single message" guidance
  for scouts.
- [x] **T2.7** `docs/workflow-defaults-contract.md` — document the new
  `concurrency.max-parallel-reviews` key and the changed
  `concurrency.max-parallel-tracks` default, both with the D14 rationale.
  Audit every other skill that reads a concurrency default (`pr-resolve:122-132`,
  `swarm`) so the two keys mean the same thing everywhere. **Audit result:**
  `pr-resolve` updated; `swarm` does not read these keys — it bounds cost with
  its own per-mode token budget and developer confirmation for `standard` /
  `deep`, which is already burn-rate-aware and consistent with D14.

**Acceptance:** no skill states a runtime limitation that the current runtime
does not have; no skill justifies the cap by runtime capacity; total concurrent
top-tier agents is bounded, not just implementers; every rescue invariant from
D8 intact; test-pinned phrases preserved; smoke run recorded in this document.

### Phase 3 — Model, effort, and delegation hazards (both runtimes)

- [x] **T3.0** Per OQ-5/D12, restructure the resolution chain in
  `docs/model-selection.md` and `docs/models-config-template.md` to lead with
  each runtime's **native** mechanism — Copilot:
  `subagents.agents.<name>.{model,effortLevel,contextTier}` via `/subagents`;
  Claude Code: role-agent frontmatter (`model`, `effort`) plus the Agent tool
  `model` parameter — and demote `models.yaml` to the override layer beneath
  them, keeping it as the project-scoped lever (D12). State plainly why both
  exist: native config is applied by the runtime but user-scoped;
  `models.yaml` is committed to the repo but only applied if the coordinator
  reads it. Preserve the two test-pinned phrases in the template (§4).
- [x] **T3.1** `docs/model-selection.md:60-67` — replace the two-level effort
  guidance with the real per-runtime ranges (Claude Code `low`…`max`; Copilot
  `none`…`max`) and one shared policy: `high` default for implementer /
  planner / reviewer / synthesizer; `low` for scouts; `xhigh` for the
  `pr-ready` final whole-diff reviewer and the swarm synthesizer; `max` never a
  default, developer-confirmed only. Note that Copilot's extra `none` /
  `minimal` levels are below the plugin's floor and are not used by any role.
- [-] **T3.2** *Dropped.* `contextTier` is a Copilot per-subagent lever, but
  `/subagents` does not list plugin-provided role agents, so it cannot tune
  `flow:*` roles. Documenting it would point developers at a screen that does
  not contain the roles. See §3.
- [x] **T3.3** `docs/model-selection.md` — add per-task escalation: the
  coordinator may raise a single track's or fix's implementer to `opus` when
  the scout brief flags it high-ambiguity or cross-cutting, recording the
  reason in the track report. Does not change the default tier (the
  *predecessor plan's* OQ-1, implementer = `sonnet`, stands). Note the D14
  cost: escalating a track to the top tier raises burn rate, so it is a
  per-track exception with a recorded reason, never a standing preference.
- [x] **T3.4** `docs/model-selection.md` — add a delegation-hazards section:
  `subagent_type: "fork"` inherits coordinator context; useful for triage
  fan-out where the coordinator has already read the surface; **never** for
  the reviewer, structured-check, or final-reviewer roles, because it destroys
  the independence those roles exist to provide. Claude-Code-specific; state
  it as such so a Copilot reader is not hunting for a `fork` it does not have.
- [x] **T3.5** `pr-resolve` Step 2 — note `fork` as an option for triage
  fan-out across many threads, with a pointer to T3.4's prohibition.
- [x] **T3.6** `skills/debug/SKILL.md:115-129` — per OQ-2, make the fresh
  session an escalation the developer may decline; keep the SESSION.md write
  and the DO-NOT-RETRY list mandatory. The announcement at `:122` changes from
  a statement ("Starting fresh session…") to an offer; the "must never be
  retried" rule at `:110-113` is untouched.

**Acceptance:** effort and context-tier values are nameable from the doc alone
for both runtimes; native config leads and `models.yaml` reads as an override;
the fork hazard is stated once in the canonical reference and referenced
elsewhere; no per-skill duplication of the effort table (predecessor T3.3).

### Phase 4 — Targeted de-prescription (finding 7 only)

- [x] **T4.1** `pr-resolve:248-263`, `:431-478` — collapse the three
  restatements of the SESSION.md / gate field list to one authoritative copy
  plus references, matching the v3.2 method. Preserve the GitHub/Azure DevOps
  API detail at `:149-200` untouched — it is factual prescription that earns
  its length.
- [x] **T4.2** Record before/after line counts per skill, as v3.2 did.

  | Skill | v3.2 (`6d96fda`) | after v3.3 | delta |
  |---|---|---|---|
  | pr-resolve | 495 | 492 | −3 |
  | parallel-impl | 445 | 518 | **+73** |
  | worktree | 235 | 237 | +2 |
  | swarm / plan / map-codebase | unchanged | unchanged | 0 |

  **Honest read: v3.3 grows the highest-traffic skill rather than shrinking
  it.** T4.1's dedup saved ~12 lines in `pr-resolve`, offset to −3 by the
  Phase 2 rescue and concurrency rewording. `parallel-impl` grew 16% because
  Phases 1, 2, and 5 added genuinely new, empirically verified operational
  content — the worktree entry mechanism, the Copilot `--add-dir` carve-out,
  the quota-burn rationale, and the reviewer cap — and the four-state collapse
  only partially offset it. It is now the longest skill in the plugin (518),
  ahead of `pr-resolve` (492) and `idea-to-done` (454).

  This is not a T4.1 failure: D10 scoped this phase to what finding 7 named,
  and that work landed. But it means the de-prescription trend from v3.2 has
  reversed for this one skill, and the added lines are the *least* trimmable
  kind — each one encodes a verified runtime behaviour that fails hard when
  omitted. A future pass wanting `parallel-impl` shorter should target its
  choreography (Steps 6–10 restate gate content), not the runtime carve-outs.

**Acceptance:** no gate or stop-condition semantics changed; reduction
recorded (including where it went the other way); tests green.

### Phase 5 — Copilot CLI parity and harness currency (D11)

- [x] **T5.1** Extend `scripts/verify-runtime.mjs` to assert the **role
  agents** load and resolve under their plugin-qualified names on both
  runtimes, not just the 21 skills. Pins finding 10 and closes the §3 caveat.
  Note the asymmetry this exposes: the session-only `--plugin-dir` loading
  check currently exists **only on the Claude side** (`:221`). Copilot's sole
  working-tree verification today is the install path being deprecated, which
  is why T5.2 is load-bearing rather than cosmetic. `CLAUDE.md` describes
  session-only loading checks as covering "both plugin bundles in Copilot CLI
  and Claude Code" — that becomes true only after T5.2, and should be
  re-checked in T7.3.
- [x] **T5.2** Migrate the harness off Copilot's deprecated paths (finding
  13). Two separate migrations, not one:
  - **`--config-dir` → `COPILOT_HOME`** at `verify-runtime.mjs:149,151,162,181`.
    Mechanical: set the env var on the spawned process instead of passing a
    flag. **Verified working** (isolated config, no warning, exit 0).
  - **Direct local-path install → session-only `--plugin-dir`** for content
    verification. *Correction to this plan's first draft, which proposed a
    `plugin@marketplace` install instead — that is the wrong fix.* A
    marketplace install resolves from the published GitHub repo, so the
    harness would verify `main` rather than the working tree, inverting the
    purpose of a pre-merge gate. Copilot's `--plugin-dir` is a separate,
    non-deprecated code path that loads the working tree directly, exactly as
    the Claude side of this same script already does at `:221`.
    **Verified working**: `copilot --plugin-dir ./plugins/flow -p "…"`
    resolved all 21 skills plugin-qualified with no deprecation warnings.
  - Keep the install/list/uninstall round-trip as a **packaging** check on
    `COPILOT_HOME`, separate from content verification. It still uses a
    local-path install and will break when marketplace-only lands; at that
    point it either moves to a published-version marketplace install or is
    dropped, because by then `--plugin-dir` covers everything that matters
    pre-merge.

  Independent of every other task here — it can land first.
- [x] **T5.3** Collapse the obsolete runtime split at `parallel-impl:52` and
  `pr-resolve:39` per D13: name the role agents once, then state only the
  genuinely per-runtime mechanics (Claude Code: Agent tool + `SendMessage` +
  `TaskStop`; Copilot: subagent spawn + `/tasks` + `/fleet`). Audit the other
  seven skills that carry the same paragraph (predecessor T2.5 list).
- [x] **T5.4** Verify the D6 worktree mechanism on the Copilot path.
  **Result: a carve-out *is* required** — Copilot refuses every operation
  against an external worktree until the path is allowed with `--add-dir` /
  `/add-dir`. See §3. Added to Core Rule 6, the Step 3 pre-flight gate, the
  worktree skill, and the implementer contract.
- [x] **T5.5** Re-run the finding-10 agent-listing check on Copilot after all
  skill edits, since skill text is what the coordinator reads to decide how to
  delegate.

**Acceptance:** both runtimes resolve all seven role agents by qualified name;
`validate:runtime` emits no deprecation warnings; no skill tells a Copilot
coordinator to spawn a "generic per-role agent" when a named role agent exists.

### Phase 6 — `Workflow` escalation rung

- [x] **T6.1** Per OQ-4, add one paragraph to `parallel-impl:54-58` naming the
  `Workflow` tool as a third escalation rung above Fleet / agent-team mode,
  with the constraint that it requires explicit developer opt-in, cannot be
  auto-invoked, and is Claude-Code-only (Copilot's analogue is `/fleet`,
  already named). State the D14 cost explicitly: `Workflow`'s own concurrency
  cap is `min(16, cores-2)`, far above this plugin's caps, so a workflow-mode
  batch must carry the plugin's cap in the script rather than inheriting the
  runtime's.

### Phase 7 — Validation, docs, release

- [x] **T7.1** Full validation: `npm test`, all four layout test files,
  `npm run validate:runtime` (both runtimes, post-T5.2), and the
  `claude -p --plugin-dir ./plugins/flow` skill/agent listing check.
- [x] **T7.2** Version bump 3.2.0 → 3.3.0 across
  `plugins/flow/{package.json,plugin.json,.claude-plugin/plugin.json}`, both
  marketplace manifests, and the lockfile (CLAUDE.md identity-alignment rule).
- [x] **T7.3** Update `plugins/flow/README.md` and
  `docs/workflow-usage-guide.md` for the worktree-entry mechanism, the nudge
  mechanism, and the native-config-first model guidance. Check every mirrored
  phrase in §4 before editing.
- [x] **T7.4** Root `CHANGELOG.md` entry under `[3.3.0]` — Fixed: unexecutable
  worktree instruction and the gate deadlock it caused, false runtime
  capability claims in parallel-impl / pr-resolve / swarm, deprecated Copilot
  install paths in the harness; Changed: nudge and termination mechanics,
  concurrency-cap rationale (now quota burn rate) and default (2 → 3), effort
  guidance, native runtime config promoted over `models.yaml`, runtime-neutral
  role-agent references, `debug` context-hygiene restart now optional; Added:
  `concurrency.max-parallel-reviews`, per-task model escalation, Copilot
  `contextTier` guidance, `Workflow` escalation rung, fork delegation hazard.
  Call out the two behavioral changes a user could be surprised by: the track
  cap default and the `debug` restart.
- [ ] **T7.5** Open PR referencing this document.

---

## 6. Risks

| Risk | Mitigation |
|------|------------|
| ~~`EnterWorktree({path})` does not behave as its contract states under subagent isolation~~ | **Materialized and resolved.** T2.4 refuted the mechanism: a pinned subagent may only enter worktrees under `.claude/worktrees/`. The named fallback — absolute-path discipline in the packet — was adopted, and the run verified it end to end (correct isolation, clean main tree, clean merge). |
| Collapsing the budget machine (T2.3) loses a real invariant | D8 enumerates the invariants; all four test-pinned phrases are preserved verbatim and asserted. Rewrite is subtractive on choreography only. |
| Runtime capabilities shift again before release | §3 records the exact evidence and date, so the next evaluation can diff against it rather than re-deriving. D9 accepts current-runtime targeting. |
| Copilot CLI path degrades while the Claude Code path improves | D11 makes both first-class; Phase 5 is Copilot-specific work, not an afterthought; `validate:runtime` covers both in T7.1 and gains role-agent assertions in T5.1. |
| ~~`subagents.agents.<name>` key spelling is wrong in shipped docs~~ | **Resolved by dropping the mechanism.** `/subagents` does not list plugin-provided role agents at all, so there is no key to spell. T3.2 dropped; docs now say `models.yaml` is the per-role lever on Copilot. |
| Demoting `models.yaml` (D12) breaks projects that already use it | OQ-5 resolved to option (b): demote, don't remove. Existing files keep working as the project-scoped override layer. |
| Raising the track cap 2 → 3 increases quota burn faster than intended | T2.6 bounds concurrent top-tier reviewers in the same change, so the raise does not compound. If burn is still too fast in practice, `max-parallel-tracks` is a defaults-contract key — lowering it is a one-line project override, not a plugin change. |
| The new `max-parallel-reviews` cap starves review throughput on wide batches | A queued review is delayed, not skipped; the coverage-first contract is untouched. Default matches the track cap, so a batch can always review as fast as it implements. |
| Copilot deprecations land before the harness migrates | T5.2 is independent of every other task and can merge first. |
| README / guide mirrored phrases drift out of sync | §4 lists them; T7.3 requires checking before editing, as in v3.1. |

---

## 7. Out of scope

- Revisiting predecessor decisions D1–D5 (Fable opt-in, dual-runtime support,
  runtime splits, no pinned versions, single change set).
- A general de-prescription pass beyond finding 7 (D10).
- New skills, new role agents, or changes to the SDD orchestration path.
- Removing `models.yaml` outright (OQ-5 option (c)) — decided against; it is
  the only project-scoped model lever.
- Quota accounting beyond the concurrency caps. D14 bounds *how many* agents
  run at once; it does not add token budgeting, spend estimates, or
  burn-rate telemetry. If bounded concurrency proves insufficient, that is a
  separate piece of work.
- Copilot-side equivalents of Claude Code features that have none
  (`Workflow`, `subagent_type: "fork"`). These are named as runtime-specific
  and left asymmetric rather than emulated.
