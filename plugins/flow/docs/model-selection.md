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

## Resolution chain (all skills)

1. **Project config** — the runtime-specific YAML file in the project root
   (Copilot CLI: `.copilot/models.yaml`; Claude Code: `.claude/models.yaml`).
   Plain YAML, no markdown. Read the skill's keys directly; absent keys fall
   back to the baked-in default for that role without prompting.
2. **Session cache** — reuse models already confirmed earlier in the session
   without asking again.
3. **Baked-in defaults** — with no config file and no session cache, use the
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

## Effort guidance

Where the runtime supports a reasoning-effort setting (Claude Code agent
definitions support `model` and effort in frontmatter), apply it per role:

- **low** — scouts and other read-only discovery. Fewer, more consolidated
  tool calls; cheap and fast.
- **high** — implementers, planners, reviewers, synthesizers. The default for
  intelligence-sensitive work.
- Raise a planner or reviewer beyond `high` only for unusually hard,
  latency-insensitive work, and note the choice in the workflow artifact.

Where the runtime has no effort control, ignore this column.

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
