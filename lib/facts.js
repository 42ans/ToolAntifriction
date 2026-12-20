/**
 * Model-facing text this bundle contributes.
 *
 * Three surfaces, each with its own stability requirement:
 *
 * - The runtime identity changes when the probed backend changes, so it is a
 *   context that a later snapshot supersedes.
 * - The encoding contract of the filesystem tools is stable for a composition,
 *   so it is a system-prompt section.
 * - The rule about long calls is stable too; only the parameter names it may
 *   quote depend on which tools are mounted, so those are read per assembly.
 *
 * The tool inventory is read from the assembly context, not from the plugin's
 * own context: tools are registered into agent scope, and a prompt section
 * evaluated with the agent's scope sees them while a global read does not.
 */

import { hotEntriesForFamily } from '../data/handbook.js'
import { lacksFeature } from './probe.js'

/** Filesystem tools this bundle knows how to describe, in display order. */
const FILE_TOOLS = ['read', 'write', 'edit', 'apply_patch', 'read_image', 'glob', 'grep']

/** Human label for the PowerShell generation a version belongs to. */
function powershellLabel(version) {
  const major = Number((String(version).match(/\d+/) ?? ['0'])[0])
  return major >= 6 ? 'PowerShell' : 'Windows PowerShell'
}

/**
 * The tool definitions visible to one assembly.
 * @param ctx - the plugin context, used only for the scoped fallback read.
 * @param context - the assembly context carrying the step's admission and scope.
 * @returns a name-to-definition map, empty when the scope exposes nothing.
 */
export function visibleTools(ctx, context) {
  const set = context?.toolSet
  const scope = context?.scope
  if (set !== undefined && typeof set.view === 'function') {
    try {
      const view = set.view(scope)
      if (view instanceof Map && view.size > 0) return view
    } catch {
      // A disposed admission contributes the fallback read below.
    }
  }
  try {
    return new Map(ctx.tools.definitions(scope).map(definition => [definition.name, definition]))
  } catch {
    return new Map()
  }
}

/** One line naming a probed runtime and how its tool runs commands. */
function describeShell(shell) {
  const mode = shell.persistent
    ? 'one persistent session whose state carries across calls'
    : 'one fresh process per call'
  if (shell.family === 'powershell') {
    const label = powershellLabel(shell.version)
    const edition = shell.edition === undefined || shell.edition === '' ? '' : ` (${shell.edition} edition)`
    return `\`${shell.tool}\` runs ${label} ${shell.version}${edition}, ${mode}.`
  }
  return `\`${shell.tool}\` runs bash ${shell.version}, ${mode}.`
}

/** Join items as an English list. */
function joinList(items) {
  if (items.length <= 1) return items.join('')
  if (items.length === 2) return items.join(' and ')
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

/**
 * Build the resident runtime facts.
 * @param snapshot - the latest probe snapshot, or undefined.
 * @param config - validated config.
 * @returns the context text, or an empty string when nothing is known.
 */
export function runtimeFactsText(snapshot, config) {
  if (snapshot === undefined || config.versionFactsInPrompt !== true) return ''
  const lines = []
  const shells = snapshot.shells.filter(shell => shell.probed === true)
  if (shells.length === 0) {
    if (snapshot.error === undefined) return ''
    lines.push(
      `Runtime identity could not be probed: ${snapshot.error}.`,
      'Treat the version as unknown and confirm a version-sensitive construct with `runtime_facts` before relying on it.',
    )
    return lines.join('\n')
  }
  lines.push('Runtime identity, read from the tool that runs the commands.')
  for (const shell of shells) lines.push(`- ${describeShell(shell)}`)
  for (const shell of shells) {
    const gaps = hotEntriesForFamily(shell.family, 'gap').filter(entry => lacksFeature(shell.version, entry))
    if (gaps.length === 0) continue
    lines.push(`Not available on ${shell.version}: ${joinList(gaps.map(entry => entry.feature))}.`)
    for (const entry of gaps) lines.push(`- ${entry.feature}: ${entry.fix}`)
    const defaults = hotEntriesForFamily(shell.family, 'default').filter(entry => lacksFeature(shell.version, entry))
    if (defaults.length === 0) continue
    lines.push(`Encoding behavior of this version: ${joinList(defaults.map(entry => entry.feature))}.`)
    for (const entry of defaults) lines.push(`- ${entry.fix}`)
  }
  const text = lines.join('\n')
  return text.length <= config.maxFactChars ? text : `${text.slice(0, config.maxFactChars - 1)}…`
}

/**
 * Build the filesystem encoding section.
 * @param ctx - the plugin context.
 * @param context - the assembly context.
 * @returns the section text, or an empty string when no filesystem tool is visible.
 */
export function encodingSectionText(ctx, context) {
  const visible = visibleTools(ctx, context)
  const tools = FILE_TOOLS.filter(name => visible.has(name))
  if (tools.length === 0) return ''
  const textTools = tools.filter(name => name !== 'glob' && name !== 'grep' && name !== 'read_image')
  const lines = ['File text encoding.']
  if (textTools.length > 0) {
    lines.push(
      `- ${joinList(textTools.map(name => `\`${name}\``))} use UTF-8 only.`
      + ' Bytes that are not valid UTF-8 fail the read instead of decoding lossily;'
      + ' every write produces UTF-8 without a byte-order mark.',
    )
  }
  if (tools.includes('edit')) {
    lines.push('- `edit` matches `old_string` after normalizing CRLF to LF, then restores the line endings the file already used.')
  }
  if (tools.includes('grep') || tools.includes('glob')) {
    lines.push('- `grep` and `glob` are ripgrep. `grep` prints the matched lines as UTF-8 text.')
  }
  lines.push(
    '- A command\'s stdout and stderr are decoded as UTF-8 by the harness.'
    + ' A file the command itself reads or writes follows that shell\'s defaults, which the runtime facts state.',
  )
  return lines.join('\n')
}

/** Render a millisecond budget as minutes or seconds, whichever reads naturally. */
function describeBudget(milliseconds) {
  if (milliseconds % 60000 === 0) {
    const minutes = milliseconds / 60000
    return `${minutes} minute${minutes === 1 ? '' : 's'}`
  }
  const seconds = Math.round(milliseconds / 1000)
  return `${seconds} second${seconds === 1 ? '' : 's'}`
}

/** Whether one visible tool exposes a named parameter. */
function hasParameter(visible, name, parameter) {
  const definition = visible.get(name)
  if (definition === undefined) return false
  const properties = definition.parameters?.properties
  return properties !== null && typeof properties === 'object' && Object.hasOwn(properties, parameter)
}

/**
 * Build the long-call section.
 *
 * Every clause is gated on the parameter or tool it names, so the section never
 * describes a composition that is not mounted.
 * @param ctx - the plugin context.
 * @param config - validated config.
 * @param context - the assembly context.
 * @returns the section text, or an empty string when nothing applies.
 */
export function longCallSectionText(ctx, config, context) {
  const visible = visibleTools(ctx, context)
  const budget = describeBudget(config.backgroundThresholdMs)
  const lines = []
  if (hasParameter(visible, 'pwsh', 'run_in_background') || hasParameter(visible, 'bash', 'run_in_background')) {
    lines.push(`- A command expected to take longer than ${budget} belongs in the background: call it with \`run_in_background: true\`, then collect the result with \`job_output\`.`)
    lines.push('- A foreground call holds the whole turn open and raises the chance that the turn is cancelled before it returns.')
  }
  if (hasParameter(visible, 'job_output', 'wait')) {
    lines.push('- `job_output` without `wait` reads what a job has produced so far. Leave `wait` unset unless the job is almost certainly finished; a waiting read blocks the turn.')
  }
  if (hasParameter(visible, 'wait_agent', 'timeout_ms')) {
    lines.push('- `wait_agent` blocks for up to its timeout. A subagent\'s completion notice arrives on its own, so waiting is not how its result is collected.')
    lines.push('- End the turn once the remaining work is delegated; the next turn starts when a worker reports.')
  }
  if (
    hasParameter(visible, 'subagent', 'run_in_background')
    || hasParameter(visible, 'workflow', 'run_in_background')
    || hasParameter(visible, 'subagent_fork', 'run_in_background')
  ) {
    lines.push(`- Delegated work that may outlast ${budget} runs in the background; the delegating call returns a job id immediately.`)
  }
  if (lines.length === 0) return ''
  return ['Long calls.', ...lines].join('\n')
}

/**
 * Build the PowerShell home-directory section from a real incident.
 *
 * An assignment to `$HOME` used to redirect cleanup at a temporary directory.
 * The assignment failed as a non-terminating error, the variable kept naming
 * the user profile, and the recursive removal that followed still ran. The
 * rule is resident whenever the PowerShell tool is mounted, so the hazard is
 * known before a command is written as well as enforced by the pre-execute gate.
 * @param ctx - the plugin context.
 * @param context - the assembly context.
 * @returns the section text, or an empty string when pwsh is not visible.
 */
export function homeGuardSectionText(ctx, context) {
  const visible = visibleTools(ctx, context)
  if (!visible.has('pwsh')) return ''
  return [
    'PowerShell `$HOME` and destructive cleanup.',
    '- `$HOME` is a read-only automatic variable naming the user profile. Variable names are case-insensitive, so `$home` is the same variable.',
    '- An assignment to `$HOME` fails as a non-terminating error, leaves the variable naming the user profile, and does not stop the remaining statements from running.',
    '- A temporary directory is held in a separately named variable such as `$tempDir`. It is never assigned to `$HOME`, and no recursive delete targets `$HOME`, `~`, `$env:USERPROFILE`, or the user profile itself.',
    '- Before a recursive delete, resolve the target and confirm it is the temporary directory created for the task and stays below the temporary root.',
    '- A direct assignment to `$HOME`, a recursive delete of the user profile or its contents, and enumeration of the profile into a removal are rejected before execution.',
  ].join('\n')
}
