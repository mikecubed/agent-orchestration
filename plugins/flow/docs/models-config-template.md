# Model Preferences — Config Templates

The `flow` plugin looks for a **plain YAML file** (not markdown)
under your project root to override the default model tiers used for each
role. The full role matrix, tier policy, and effort guidance live in
`docs/model-selection.md`.

Create the file for your runtime (or both). The directories (`.copilot/` and
`.claude/`) may need to be created first if they do not already exist. Set only
the keys you want to override — any absent key falls back to the baked-in
default tier for that role without prompting.

These files are optional. If no project model config exists, the workflows use
their baked-in defaults silently rather than prompting on first use. Create a
config file only when you want persistent overrides for the project.

**On Claude Code, check whether runtime-native config fits better first.**
Role agents carry `model` and `effort` in their own frontmatter and Claude
Code honours it, with the Agent tool's `model` parameter overriding per call.
That is the better place for *your own* preferences.

**On Copilot CLI this file matters more.** `/subagents` tunes Copilot's own
subagent roster and does not surface plugin-provided role agents, so it cannot
retune `flow:*` roles — `models.yaml` is effectively the project's per-role
lever there.

Either way, `models.yaml` earns its place when the **project** needs the
policy rather than the person: it lives in the repository, so every
contributor picks it up and it travels with the code. The trade-off is that it
applies only when the coordinator reads it. See `docs/model-selection.md` for
the full explanation.

**Defaults are tiers, not versions.** The baked-in defaults always resolve to
the latest model of each tier in the active runtime, so an absent key never
goes stale. Put a value in this file for one of two reasons:

1. **Change a role's tier** — e.g., raise the implementer from Sonnet to Opus.
   Works in both runtimes.
2. **Pin an exact model version (Copilot CLI only)** — e.g., hold a reviewer
   on a specific release while you validate a new one. Claude Code cannot
   pin: its Agent tool accepts tier aliases only, so `.claude/models.yaml`
   values are always aliases. Pinned entries in `.copilot/models.yaml` are
   the only place version-specific model names should appear; review them
   when new models ship.

---

## Claude Code

Claude Code's Agent tool accepts **tier aliases**, not full model IDs. Valid
values here are `haiku`, `sonnet`, `opus`, and `fable`.

Create `.claude/models.yaml` with:

```yaml
# flow model overrides — Claude Code
# Values are Agent-tool tier aliases: haiku | sonnet | opus | fable

# plan (planner also covers the brainstorm ideator)
planner: opus
reviewer: opus

# parallel-impl, pr-resolve, debug, incident-rca, e2e-tests
implementer: sonnet

# pr-ready
structured-check: opus
final-reviewer: opus

# swarm
domain: sonnet
synthesizer: opus

# bounded discovery/triage (all skills)
scout: haiku
```

Setting `planner: fable` (or `synthesizer: fable`) is the standing opt-in for
the premium tier on complex planning work — see the opt-in policy in
`docs/model-selection.md`.

---

## Copilot CLI

Copilot CLI selects models by the names in its model picker. Use the newest
release of the tier you want for each role, and update pinned names when new
tier releases ship.

Create `.copilot/models.yaml` with:

```yaml
# flow model overrides — Copilot CLI
# Use the newest model of each tier available in your model picker;
# the names below are examples of tier choices, not required versions.

# plan (planner also covers the brainstorm ideator)
planner: <latest Claude Opus>
reviewer: <latest GPT>

# parallel-impl, pr-resolve, debug, incident-rca, e2e-tests
implementer: <latest Claude Sonnet>

# pr-ready
structured-check: <latest GPT>
final-reviewer: <latest GPT>

# swarm
domain: <latest Claude Sonnet>
synthesizer: <latest Claude Opus>

# bounded discovery/triage (all skills)
scout: <latest Claude Haiku>
```

---

## Key reference

| Key                | Used by skill(s)                                                                                              | Role                                                      | Default tier |
|--------------------|---------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------|--------------|
| `planner`          | plan, brainstorm (ideator)                                                                                     | Produces and revises planning or ideation artifacts        | Opus         |
| `implementer`      | parallel-impl, pr-resolve, debug (investigator), incident-rca, e2e-tests                                       | Makes code changes                                         | Sonnet       |
| `reviewer`         | plan, brainstorm, parallel-impl, pr-resolve, debug, incident-rca, e2e-tests, arch-review, swarm                | Reviews plans, diffs, or synthesized results               | Opus         |
| `structured-check` | pr-ready                                                                                                       | Runs structured code checks                                | Opus         |
| `final-reviewer`   | pr-ready                                                                                                       | Whole-diff final review                                    | Opus         |
| `scout`            | plan, brainstorm, parallel-impl, pr-resolve, pr-ready, map-codebase, debug, swarm, e2e-tests, incident-rca, arch-review | Bounded discovery/triage before expensive delegation | Haiku        |
| `domain`           | swarm                                                                                                          | Domain agents owning bounded sub-problems                  | Sonnet       |
| `synthesizer`      | swarm                                                                                                          | Integrates domain agent outputs                            | Opus         |

There is no `coordinator` key — the coordinator is the active session, whose
model a skill cannot set.
