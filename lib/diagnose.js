/**
 * Version-difference diagnosis.
 *
 * A failure whose text matches a handbook entry, on a runtime the probe placed
 * below the version that entry requires, is a version gap rather than a bad
 * command. Saying so turns a retry loop into one rewrite. Every other failure is
 * left untouched: a wrong guess would teach the model to blame the runtime for
 * its own mistakes.
 */

import { classifyFailure } from '../data/handbook.js'
import { boundSummary, contextMessage } from './messages.js'

/** Tools whose runtime family the handbook knows, beyond the shell tools. */
const EXTRA_FAMILIES = new Map([
  ['grep', 'ripgrep'],
  ['glob', 'ripgrep'],
])

/** The handbook family a tool name belongs to. */
export function familyOfTool(name) {
  if (name === 'pwsh') return 'powershell'
  if (name === 'bash') return 'bash'
  return EXTRA_FAMILIES.get(name)
}

/** Every text a failure put in front of the model. */
function failureText(result) {
  const parts = []
  if (Array.isArray(result?.content)) {
    for (const block of result.content) {
      if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    }
  }
  if (typeof result?.error?.message === 'string') parts.push(result.error.message)
  return parts.join('\n')
}

/** The probed version of the runtime behind one family, when the probe settled. */
function probedVersionOf(snapshot, family) {
  if (snapshot === undefined) return undefined
  for (const shell of snapshot.shells) {
    if (shell.family === family && shell.probed === true) return shell.version
  }
  return undefined
}

/**
 * Install the diagnosis listener.
 * @param ctx - the plugin context.
 * @param config - validated config.
 * @param prober - the runtime prober, read for the current version.
 */
export function attachVersionDiagnosis(ctx, config, prober) {
  if (config.versionDiagnosis !== true) return
  /** Entries already explained, so a repeated failure is not re-explained. */
  const explained = new Map()
  let reprobeRequested = false

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (result.isError !== true) return downstream
    const family = familyOfTool(exec.name)
    if (family === undefined) return downstream
    const verdict = classifyFailure(family, failureText(result), probedVersionOf(prober.current, family))
    if (verdict === undefined || verdict.lacks !== true) return downstream

    if (probedVersionOf(prober.current, family) === undefined && !reprobeRequested) {
      reprobeRequested = true
      void prober.refresh()
    }

    const sessionKey = exec.agent?.id ?? 'no-agent'
    let forSession = explained.get(sessionKey)
    if (forSession === undefined) {
      forSession = new Set()
      explained.set(sessionKey, forSession)
    }
    if (forSession.has(verdict.entry.id)) return downstream
    forSession.add(verdict.entry.id)

    const probed = probedVersionOf(prober.current, family)
    const versionClause = probed === undefined
      ? 'the version of this runtime is not known yet'
      : `this session runs ${probed}`
    const text = [
      `Version diagnosis for the failed \`${exec.name}\` call.`,
      `${verdict.entry.feature} needs ${verdict.entry.requires}; ${versionClause}.`,
      `Rewrite: ${verdict.entry.fix}`,
      'The same command will fail the same way, so change the command instead of retrying it.',
    ].join('\n')
    return {
      ...downstream,
      additionalContexts: [
        contextMessage(text, boundSummary(`${verdict.entry.feature} needs ${verdict.entry.requires}`)),
        ...downstream.additionalContexts ?? [],
      ],
    }
  })
}
