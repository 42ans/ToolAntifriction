/**
 * Host half of the antifriction bundle.
 *
 * Seven capabilities, each behind its own switch:
 *
 * 1. The file-tool encoding contract is stated once, so a model stops guessing
 *    which encoder a `read` or `edit` used.
 * 2. The runtime behind the shell tools is probed and republished, so a tool
 *    name is never mistaken for a version.
 * 3. A failure that matches the version handbook is explained as a version gap
 *    with the rewrite that works on the running release.
 * 4. A cancellation that races a completed call keeps that call's output and
 *    names where the cancellation came from.
 * 5. Long calls are required to run in the background, and waiting on a job or
 *    a subagent is discouraged, because a blocked turn is the turn that gets
 *    cancelled.
 * 6. A PowerShell command that assigns to `$HOME` or removes the user profile
 *    is rejected before it runs, and the reason is resident for every pwsh
 *    command, because the assignment fails without stopping the command.
 * 7. Plugin inventory metadata is cached and filled in batches that yield to
 *    the event loop, so opening the Web interface does not block every request
 *    behind a synchronous locale and icon scan.
 *
 * Every switch is volatile, so the Settings page can change one while the
 * session runs: the contributions stay registered and read the current value
 * when they render, instead of deciding once in `apply`.
 *
 * Nothing here registers a service. The contributions are three prompt
 * sections, one prompt context, one query tool, and decisions on
 * `tools/pre-execute`, `tools/execute`, and `tools/post-execute`.
 */

import { attachCancelPolicy } from './lib/cancel.js'
import { Config, normalizeConfig, readConfig } from './lib/config.js'
import { attachVersionDiagnosis } from './lib/diagnose.js'
import { encodingSectionText, homeGuardSectionText, longCallSectionText, runtimeFactsText } from './lib/facts.js'
import { attachHomeGuard } from './lib/home-guard.js'
import { attachInventoryCache } from './lib/inventory.js'
import { createProber } from './lib/probe.js'
import { registerRuntimeFactsTool } from './lib/tool.js'

export { Config }

/** Cordis plugin name used by loader diagnostics. */
export const name = 'antifriction'

/** Services this bundle reads; everything else is optional. */
export const inject = ['tools', 'systemPrompt']

/** Section order: after the tool guidance the shell and filesystem tools add. */
const ENCODING_ORDER = 1100

/** Section order: immediately after the encoding contract. */
const LONG_CALL_ORDER = 1110

/** Section order: immediately after the long-call rule. */
const HOME_GUARD_ORDER = 1120

/** Context order: after the delegation context, before the harness source. */
const RUNTIME_CONTEXT_ORDER = 130

/**
 * Install the bundle's contributions.
 * @param ctx - the plugin context; every registration is owned by it.
 * @param rawConfig - the row's config, whose volatile fields update in place.
 */
export function apply(ctx, rawConfig) {
  /** The current config, read fresh so a Settings edit applies to the next render. */
  const current = () => normalizeConfig(readConfig(rawConfig))
  // Validate once here so a misspelled row key fails at activation rather than
  // at the first prompt assembly.
  current()

  const prober = createProber(ctx, current)
  prober.start()
  registerRuntimeFactsTool(ctx, prober, current)

  ctx.systemPrompt.section({
    name: 'antifriction:encoding',
    order: ENCODING_ORDER,
    // Evaluated per assembly with that assembly's tool admission.
    text: context => (current().encodingFacts === true ? encodingSectionText(ctx, context) : ''),
    interpolate: false,
  })

  ctx.systemPrompt.section({
    name: 'antifriction:long-calls',
    order: LONG_CALL_ORDER,
    text: context => (current().backgroundLongTasks === true ? longCallSectionText(ctx, current(), context) : ''),
    interpolate: false,
  })

  ctx.systemPrompt.section({
    name: 'antifriction:home-guard',
    order: HOME_GUARD_ORDER,
    text: context => (current().homeDirectoryGuard === true ? homeGuardSectionText(ctx, context) : ''),
    interpolate: false,
  })

  ctx.systemPrompt.context({
    name: 'antifriction:runtime',
    order: RUNTIME_CONTEXT_ORDER,
    text: () => runtimeFactsText(prober.current, current()),
    interpolate: false,
  })

  attachVersionDiagnosis(ctx, current, prober)
  attachCancelPolicy(ctx, current)
  attachHomeGuard(ctx, current)
  attachInventoryCache(ctx, current)
}
