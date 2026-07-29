import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ROOT_PACKAGE_NAME = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
).name;
/**
 * One prompt covers both skills and agents so each runtime check stays a
 * single model call per plugin.
 */
const LOADED_NAMES_PROMPT = 'List every skill name and every agent (subagent) '
  + 'name loaded from this plugin. Use the plugin-qualified form '
  + '(`<plugin>:<name>`) for every entry, one per line, and output nothing else.';
const PLUGIN_TARGETS = new Map([
  [
    'flow',
    {
      root: path.join(ROOT, 'plugins', 'flow'),
      copilotSkillDir: 'skills',
      claudeSkillDir: 'skills',
    },
  ],
  [
    'ccc',
    {
      root: path.join(ROOT, 'plugins', 'ccc'),
      copilotSkillDir: 'skills',
      claudeSkillDir: 'skills',
    },
  ],
  [
    'patterns',
    {
      root: path.join(ROOT, 'plugins', 'patterns'),
      copilotSkillDir: 'skills',
      claudeSkillDir: 'skills',
    },
  ],
]);

function executableNames(command) {
  if (process.platform !== 'win32' || /\.[^./\\]+$/.test(command)) {
    return [command];
  }

  const pathExt = (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM')
    .split(';')
    .filter(Boolean);

  return [command, ...pathExt.map((extension) => `${command}${extension}`)];
}

function hasCommand(command) {
  for (const directory of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    for (const candidate of executableNames(command)) {
      const executablePath = path.join(directory, candidate);

      try {
        fs.accessSync(executablePath, fs.constants.X_OK);
        return true;
      } catch {
        if (process.platform === 'win32' && fs.existsSync(executablePath)) {
          return true;
        }
      }
    }
  }

  return false;
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd ?? ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

/**
 * Copilot CLI reads its configuration from COPILOT_HOME. The `--config-dir`
 * flag that used to do this is deprecated, so isolation is expressed as an
 * environment override on the spawned process instead of an argument.
 */
function copilotEnv(copilotHome, options = {}) {
  return {
    ...options,
    env: { ...process.env, ...options.env, COPILOT_HOME: copilotHome },
  };
}

function withTempCopilotHome(callback) {
  const copilotHome = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-runtime-'));

  try {
    return callback(copilotHome);
  } finally {
    fs.rmSync(copilotHome, { recursive: true, force: true });
  }
}

function tryRun(command, args, options = {}) {
  try {
    return {
      ok: true,
      stdout: run(command, args, options),
      stderr: '',
    };
  } catch (error) {
    return {
      ok: false,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
      error,
    };
  }
}

/**
 * Match a name as a whole token, tolerating the decoration runtimes add to
 * list output — bullets, backticks, quotes, and trailing punctuation.
 *
 * Deliberately NOT a substring test: this plugin ships both `plan` and
 * `sdd-plan`, so `output.includes('plan')` is satisfied by a listing that
 * contains only `sdd-plan` and would pass while `plan` is genuinely missing.
 */
function outputIncludesToken(output, expectedToken) {
  const normalize = (token) => token
    .replace(/^[-\u2022\s]+/, '')
    .replace(/^[`'"(\[*]+|[`'"),.;:\]*]+$/g, '');

  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .some((line) => line
      .split(/\s+/)
      .map(normalize)
      .includes(expectedToken));
}

function outputIncludesQualifiedSkill(output, qualifiedSkillName) {
  const slashQualifiedSkillName = qualifiedSkillName.replace(':', '/');

  return (
    output.includes(qualifiedSkillName) ||
    output.includes(`/${qualifiedSkillName}`) ||
    output.includes(slashQualifiedSkillName) ||
    output.includes(`/${slashQualifiedSkillName}`) ||
    outputIncludesToken(output, qualifiedSkillName) ||
    outputIncludesToken(output, `/${qualifiedSkillName}`) ||
    outputIncludesToken(output, slashQualifiedSkillName) ||
    outputIncludesToken(output, `/${slashQualifiedSkillName}`)
  );
}

function readJson(root, relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
}

/**
 * An agent's resolved name is its frontmatter `name` when present, and its
 * filename stem otherwise — the plugin ships both forms (`implementer.md`
 * declares a name; `sdd-plan.md` does not).
 */
function listAgentNames(root) {
  const agentDir = path.join(root, 'agents');

  if (!fs.existsSync(agentDir)) {
    return [];
  }

  return fs.readdirSync(agentDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => {
      const text = fs.readFileSync(path.join(agentDir, entry.name), 'utf8');
      const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const declaredName = frontmatter?.[1]
        .match(/^name:\s*(.+)$/m)?.[1]
        .trim()
        .replace(/^['"]|['"]$/g, '');

      // `.agent.md` is a recognised suffix, so strip it too rather than
      // producing a stem like `ccc.agent` that no runtime ever emits.
      return declaredName || entry.name.replace(/(\.agent)?\.md$/, '');
    })
    .sort();
}

/**
 * Runtimes format these listings differently, and the same runtime can vary
 * between runs: qualified (`flow:scout`), unqualified (`scout`), or a mix.
 * What the check is actually for is "did the plugin load and expose this
 * thing", so an unqualified listing is accepted — but only as a whole-run
 * fallback, and it is reported rather than passing silently.
 */
function assertRuntimeResolvesNames(output, runtimeLabel, pluginName, names, kind) {
  if (names.length > 0 && !names.some((name) => outputIncludesQualifiedSkill(output, `${pluginName}:${name}`))) {
    for (const name of names) {
      assert.ok(
        outputIncludesToken(output, name),
        `Expected ${runtimeLabel} runtime output to include ${kind} ${name} `
        + `(qualified as ${pluginName}:${name}, or bare).\n${output}`,
      );
    }

    console.warn(
      `  note: ${runtimeLabel} listed ${kind}s unqualified for ${pluginName}; `
      + 'accepted by name. Loading is verified; the qualified-name form is not.',
    );
    return;
  }

  for (const name of names) {
    const qualifiedName = `${pluginName}:${name}`;
    assert.ok(
      outputIncludesQualifiedSkill(output, qualifiedName),
      `Expected ${runtimeLabel} runtime output to include ${kind} ${qualifiedName}.\n${output}`,
    );
  }
}

function listSkillNames(root, relativeSkillDir) {
  const skillDir = path.join(root, relativeSkillDir);

  return fs.readdirSync(skillDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((skillName) => fs.existsSync(path.join(skillDir, skillName, 'SKILL.md')))
    .sort();
}

/**
 * Content verification: does the plugin in the working tree actually load and
 * expose its skills? Uses session-only `--plugin-dir` loading, which installs
 * nothing and therefore verifies the working tree rather than a published
 * release.
 *
 * COPILOT_HOME isolation is required for the result to mean anything: without
 * it, a globally installed copy of the same plugin would satisfy the
 * assertions even if `--plugin-dir` loading were broken. The Claude Code check
 * below has NO equivalent isolation — see the note on `verifyClaudePlugin`.
 */
function verifyCopilotPluginLoading(pluginRoot, relativeSkillDir) {
  const pluginManifest = readJson(pluginRoot, 'plugin.json');
  const pluginName = pluginManifest.name;
  const skillNames = listSkillNames(pluginRoot, relativeSkillDir);
  const agentNames = listAgentNames(pluginRoot);

  console.log(`Verifying Copilot plugin loading in session-only mode for ${pluginName}...`);

  const loaded = withTempCopilotHome((copilotHome) => run(
    'copilot',
    [
      '-p',
      LOADED_NAMES_PROMPT,
      '--plugin-dir',
      pluginRoot,
      '--allow-all-tools',
      '--output-format',
      'text',
    ],
    copilotEnv(copilotHome, { cwd: pluginRoot }),
  ));

  assertRuntimeResolvesNames(loaded, 'Copilot', pluginName, skillNames, 'skill');
  assertRuntimeResolvesNames(loaded, 'Copilot', pluginName, agentNames, 'agent');
}

/**
 * Packaging verification: does the install/list/uninstall round-trip work?
 * Deliberately separate from content verification above, because this check
 * is on a deprecated path — Copilot has announced that only
 * `plugin@marketplace` installs will be supported in a future release.
 *
 * It is NOT replaceable by a marketplace install: that would resolve the
 * published repository instead of the working tree, turning a pre-merge gate
 * into a check of whatever is already on the default branch. When the
 * deprecation lands, this check moves to a published-version install or is
 * dropped — by then `verifyCopilotPluginLoading` already covers everything
 * that matters before merge.
 */
function verifyCopilotPackaging(pluginRoot) {
  const pluginManifest = readJson(pluginRoot, 'plugin.json');
  const pluginName = pluginManifest.name;

  console.log(`Verifying Copilot plugin install/list/uninstall for ${pluginName} in an isolated COPILOT_HOME...`);

  withTempCopilotHome((copilotHome) => {
    run('copilot', ['plugin', 'install', pluginRoot], copilotEnv(copilotHome));

    const installed = run('copilot', ['plugin', 'list'], copilotEnv(copilotHome));
    assert.ok(
      outputIncludesToken(installed, pluginName),
      `Expected Copilot plugin list to include ${pluginName}.\n${installed}`,
    );

    const uninstallResult = tryRun(
      'copilot',
      ['plugin', 'uninstall', pluginName],
      copilotEnv(copilotHome),
    );

    if (!uninstallResult.ok) {
      const knownAliases = [pluginName, `${pluginName}@${ROOT_PACKAGE_NAME}`];
      const uninstallMissingKnownAlias = knownAliases.some((alias) => (
        uninstallResult.stderr.includes(`Plugin "${alias}" is not installed`)
      ));

      if (!uninstallMissingKnownAlias) {
        throw uninstallResult.error;
      }

      console.warn(
        `Copilot uninstall skipped for ${pluginName}: CLI reported the plugin `
        + `not installed under the isolated COPILOT_HOME; removing that directory instead.`,
      );
    }
  });
}

function verifyCopilotRuntime(pluginRoot, relativeSkillDir) {
  if (!hasCommand('copilot')) {
    console.log('Skipping Copilot runtime verification: `copilot` is not installed.');
    return;
  }

  verifyCopilotPluginLoading(pluginRoot, relativeSkillDir);
  verifyCopilotPackaging(pluginRoot);
}

/**
 * Claude Code content verification.
 *
 * KNOWN LIMITATION — this check is not isolated, and cannot currently be made
 * so. `CLAUDE_CONFIG_DIR` would isolate settings but also relocates
 * credentials, so an isolated run is simply unauthenticated; `--settings` with
 * an empty `enabledPlugins` does not disable an already-installed plugin
 * either. Both were tested. Consequently, when the plugin under test is also
 * installed globally, these assertions can be satisfied by the installed copy
 * whether or not `--plugin-dir` works. Read this as "the plugin loads and
 * exposes its skills and agents", not as "--plugin-dir loaded it".
 */
function verifyClaudePlugin(pluginRoot, relativeSkillDir) {
  if (!hasCommand('claude')) {
    console.log('Skipping Claude plugin validation: `claude` is not installed.');
    return;
  }

  const pluginManifest = readJson(pluginRoot, '.claude-plugin/plugin.json');
  const pluginName = pluginManifest.name;
  const skillNames = listSkillNames(pluginRoot, relativeSkillDir);
  const agentNames = listAgentNames(pluginRoot);

  console.log(`Validating Claude plugin manifest and structure for ${pluginName}...`);
  run('claude', ['plugin', 'validate', pluginRoot], { stdio: 'inherit' });

  console.log(`Verifying Claude plugin loading in session-only mode for ${pluginName}...`);
  const loaded = run(
    'claude',
    [
      '-p',
      '--plugin-dir',
      pluginRoot,
      '--output-format',
      'text',
      LOADED_NAMES_PROMPT,
    ],
    { cwd: pluginRoot },
  );

  assertRuntimeResolvesNames(loaded, 'Claude', pluginName, skillNames, 'skill');
  assertRuntimeResolvesNames(loaded, 'Claude', pluginName, agentNames, 'agent');
}

// Exported for unit tests. The name-matching helpers decide whether a runtime
// listing counts as "this plugin loaded", so their edge cases are worth
// pinning without spawning a CLI.
export { outputIncludesToken, outputIncludesQualifiedSkill, listAgentNames };

function main() {
  const requestedPlugins = process.argv.slice(2);
  const targetNames = requestedPlugins.length === 0
    ? [...PLUGIN_TARGETS.keys()]
    : requestedPlugins;

  for (const targetName of targetNames) {
    const target = PLUGIN_TARGETS.get(targetName);

    assert.ok(target, `Unknown plugin target: ${targetName}`);
    verifyCopilotRuntime(target.root, target.copilotSkillDir);
    verifyClaudePlugin(target.root, target.claudeSkillDir);
  }

  console.log('Runtime verification completed.');
}

// Only drive the CLIs when invoked directly, so importing this module for
// tests does not spawn `copilot` and `claude`.
//
// `import.meta.url` is realpath-resolved by Node, so `process.argv[1]` must be
// too. Comparing the raw argv path makes the script a silent no-op (exit 0,
// verifying nothing) whenever the repo is reached through a symlinked path.
if (isDirectInvocation()) {
  main();
}

function isDirectInvocation() {
  const entryPath = process.argv[1];

  if (!entryPath) {
    return false;
  }

  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(entryPath)).href;
  } catch {
    return import.meta.url === pathToFileURL(entryPath).href;
  }
}
