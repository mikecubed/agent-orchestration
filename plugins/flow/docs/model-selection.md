# Model Selection — Canonical Role Matrix

This is the single source of truth for how `flow` skills resolve models and
reasoning effort for delegated roles. Per-skill Model Selection sections state
only the keys and tier defaults that apply to that skill and point here for
everything else.

## Tier policy: latest tiers, not pinned versions

Baked-in defaults name **model tiers**, never specific model versions. A tier
always resolves to the newest model of that tier available in the active
runtime, so defaults do not go stale when new models ship.

- **Claude Code** — pass the tier alias directly to the Agent tool `model`
  parameter: `haiku`, `sonnet`, `opus`, or `fable`. Do not pass full model IDs;
  the Agent tool accepts aliases only.
- **Copilot CLI** — select the newest model of the tier available in the
  runtime's model picker (for example, the latest Claude Sonnet release for an
  implementer role).
- **Pinning (Copilot CLI only)** — when a project needs a specific model
  version, set an exact model name in `.copilot/models.yaml` (see
  `docs/models-config-template.md`). Claude Code cannot pin: the Agent tool
  accepts tier aliases only, so `.claude/models.yaml` values are aliases and
  always resolve to the tier's latest model. Pinning is a per-project
  decision; plugin defaults never pin.

## Two layers: runtime-native config and `models.yaml`

The plugin's role agents carry `model` and `effort` in their own frontmatter,
so every role has a shipped default that needs no configuration. How far a
runtime lets you override that differs, and the difference matters:

- **Claude Code** — role-agent frontmatter is honoured, and the Agent tool's
  `model` parameter overrides it per call. Native config is the primary lever.
- **Copilot CLI** — `/subagents` configures `model`, `effortLevel`, and
  `contextTier`, but its picker does **not** surface plugin-provided role
  agents, so it cannot be used to retune `flow:*` roles interactively. The
  underlying `subagents.agents.<name>` config key is name-addressed and has
  not been tested against a plugin-qualified name; if you try it, treat the
  result as unverified. Copilot loads and resolves these agents by their
  plugin-qualified names, but whether it honours their frontmatter `model` /
  `effort` is likewise unverified — do not assume it does.

That asymmetry is why `models.yaml` is kept rather than deprecated. On Claude
Code it is the second layer, useful because it is **project-scoped**: native
settings live in a developer's own configuration, so a team wanting its model
policy committed alongside the code needs a file in the repository. On Copilot
CLI it is closer to the only lever a project has over `flow:*` role models,
since the `/subagents` picker does not reach them.

Use native config for how *you* want to run the roles where the runtime
supports it; use `models.yaml` when the *project* needs a policy every
contributor picks up, and on Copilot CLI when you need any per-role override
at all.

## Resolution chain (all skills)

1. **Runtime-native role config** — role-agent frontmatter, honoured by Claude
   Code and applied by the runtime; nothing for a skill to resolve. Not a
   reliable layer on Copilot CLI (see above).
2. **Project config** — the runtime-specific YAML file in the project root
   (Copilot CLI: `.copilot/models.yaml`; Claude Code: `.claude/models.yaml`).
   Plain YAML, no markdown. Read the skill's keys directly; absent keys fall
   back to the baked-in default for that role without prompting.
3. **Session cache** — reuse models already confirmed earlier in the session
   without asking again.
4. **Baked-in defaults** — with no config file and no session cache, use the
   tier defaults silently without prompting. Create a project config only when
   the developer wants persistent overrides.

## Role matrix

| Role | Work shape | Claude Code | Copilot CLI | Effort |
|------|-----------|-------------|-------------|--------|
| Scout | Read-only discovery, triage, pre-slicing | Built-in `Explore` agent when available; otherwise an agent on `haiku` | Latest Claude Haiku | low |
| Implementer (incl. debug investigator) | Scoped code changes under TDD | `sonnet` | Latest Claude Sonnet | high |
| Domain agent (swarm) | Bounded sub-problem, mixed work | `sonnet`; use `opus` for architecture- or security-shaped domains | Same rule, latest tier releases | high |
| Planner (incl. brainstorm ideator) | Plan synthesis, ideation, judgment | `opus` | Latest Claude Opus | high |
| Reviewer / structured check / final reviewer | Independent judgment on diffs and plans | `opus` | Latest GPT (cross-vendor review) or latest Claude Opus | high |
| Synthesizer (swarm) | Integration judgment | `opus` | Latest Claude Opus | high |
| Coordinator | The active session | Not configurable by skills — the coordinator runs on whatever model the session is using | Same | n/a |

Rationale for the implementer tier: the latest Sonnet delivers near-Opus
coding quality at roughly a third of the cost. Projects doing unusually hard
implementation work can raise the implementer to `opus` via `models.yaml`.

### Per-task escalation

The matrix sets the default for a role, not a ceiling for every instance of
it. When the discovery brief flags one specific track or fix as high-ambiguity
or cross-cutting — an unstable contract, a change spanning several modules, a
component with no existing test coverage — the coordinator may raise **that
one** implementer to `opus` and record the reason in the track report.

This is a per-item exception, never a standing preference: it raises burn rate
for the item, so it needs a reason someone can read later. If most items in a
batch seem to warrant it, the default is wrong and belongs in `models.yaml`,
not in repeated ad-hoc escalations.

## Effort guidance

The runtimes expose different ranges:

- **Claude Code** — `low`, `medium`, `high`, `xhigh`, `max`.
- **Copilot CLI** — `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`.

Apply effort per role, using values available in both:

- **low** — scouts and other read-only discovery. Fewer, more consolidated
  tool calls; cheap and fast.
- **high** — implementers, planners, reviewers, synthesizers. The default for
  intelligence-sensitive work.
- **xhigh** — the `pr-ready` final whole-diff reviewer and the swarm
  synthesizer. Both make one judgment over a large surface where a miss is
  expensive and latency is not the constraint. The shipped role agents
  declare `effort: high`, and runtime-native frontmatter wins over anything a
  skill resolves, so raising these to `xhigh` is a deliberate act: set it on
  the agent definition or as a per-call override, and note the choice in the
  workflow artifact. Documenting `xhigh` here does not make it happen.
- **max** — never a default. Offer it only for work that has already resisted
  `xhigh`, state the cost, and proceed on explicit developer confirmation.

Copilot's `none` and `minimal` sit below this plugin's floor: no flow role
benefits from suppressing reasoning, so no role uses them.

Effort is a burn-rate lever as much as a quality one — raising a role's effort
raises its consumption of 5-hour and weekly limits. Treat an increase the same
way as raising a concurrency cap.

Where the runtime has no effort control, ignore this column.

## Delegation hazards

### Never fork the reviewer (Claude Code)

Claude Code's Agent tool accepts `subagent_type: "fork"`, which starts the
subagent with the coordinator's **full conversation context** rather than a
clean one. That is genuinely useful where the coordinator has already read the
material and re-reading would be waste — fanning out triage across many review
threads, for example.

It is disqualifying for any role whose value is independence: **reviewer**,
**structured check**, and **final reviewer**. Those roles exist to form a
verdict from the artifact alone. A fork inherits the coordinator's reasoning,
including whatever conclusions it has already reached, so a forked reviewer
tends to confirm the coordinator rather than check it — and it does so
invisibly, because the output looks like an ordinary review. Structural
separation (`flow:reviewer`'s read-only tools) does not help here; the leak is
context, not permissions.

Spawn reviewers as normal subagents with only the diff and the review
criteria. Copilot CLI has no fork mechanism, so this hazard is Claude
Code-specific.

## Premium tier (Fable) — opt-in only

The premium tier (Claude Code alias `fable`) is never a default. Its value is
in unusually complex planning and decomposition: multi-system plans,
high-ambiguity feature shaping, swarm topology decisions, and synthesis of
conflicting domain outputs.

Rules:

1. A skill may **offer** the premium tier for a planner or synthesizer role
   when the work is unusually complex; it must state the cost tradeoff when
   offering.
2. Proceed only on **explicit developer confirmation** in the current session,
   or an explicit `models.yaml` entry (for example `planner: fable`), which
   counts as standing consent for that project.
3. Never substitute the premium tier silently, and never use it for
   implementer or scout roles.

## `models.yaml` key registry

| Key | Consuming skills | Role resolved | Default tier |
|-----|------------------|---------------|--------------|
| `planner` | plan, brainstorm (ideator) | Planner / ideator | Opus |
| `implementer` | parallel-impl, pr-resolve, debug (investigator), incident-rca, e2e-tests | Implementer | Sonnet |
| `reviewer` | plan, brainstorm, parallel-impl, pr-resolve, debug, incident-rca, e2e-tests, arch-review, swarm | Reviewer | Opus |
| `structured-check` | pr-ready | Structured checker | Opus |
| `final-reviewer` | pr-ready | Final whole-diff reviewer | Opus |
| `scout` | plan, brainstorm, parallel-impl, pr-resolve, pr-ready, map-codebase, debug, swarm, e2e-tests, incident-rca, arch-review | Discovery scout | Haiku |
| `domain` | swarm | Domain agents | Sonnet |
| `synthesizer` | swarm | Synthesizer | Opus |

There is no `coordinator` key: the coordinator is the active session and its
model cannot be set by a skill.

Ready-to-copy config templates for both runtimes live in
`docs/models-config-template.md`.
