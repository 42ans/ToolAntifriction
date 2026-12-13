/**
 * Host half of the antifriction bundle.
 *
 * Five capabilities, each behind its own switch:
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
 *
 * Nothing here registers a service. The contributions are two prompt sections,
 * one prompt context, one query tool, and decisions on `tools/execute` and
 * `tools/post-execute`.
 */

import { attachCancelPolicy } from './lib/cancel.js'
import { normalizeConfig } from './lib/config.js'
import { attachVersionDiagnosis } from './lib/diagnose.js'
import { encodingSectionText, longCallSectionText, runtimeFactsText } from './lib/facts.js'
import { createProber } from './lib/probe.js'
import { registerRuntimeFactsTool } from './lib/tool.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'antifriction'

/** Services this bundle reads; everything else is optional. */
export const inject = ['tools', 'systemPrompt']

/** A prober stand-in for a composition that disabled probing. */
const NO_PROBE = {
  current: undefined,
  async refresh() {},
}

/** Section order: after the tool guidance the shell and filesystem tools add. */
const ENCODING_ORDER = 1100

/** Section order: immediately after the encoding contract. */
const LONG_CALL_ORDER = 1110

/** Context order: after the delegation context, before the harness source. */
const RUNTIME_CONTEXT_ORDER = 130

/**
 * Install the bundle's contributions.
 * @param ctx - the plugin context; every registration is owned by it.
 * @param rawConfig - the row's config, merged over the documented defaults.
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)

  const prober = config.probeRuntimes === true ? createProber(ctx, config) : NO_PROBE
  if (config.probeRuntimes === true) {
    prober.start()
    registerRuntimeFactsTool(ctx, prober, config)
  }

  if (config.encodingFacts === true) {
    ctx.systemPrompt.section({
      name: 'antifriction:encoding',
      order: ENCODING_ORDER,
      // Evaluated per assembly with that assembly's tool admission.
      text: context => encodingSectionText(ctx, context),
      interpolate: false,
    })
  }

  if (config.backgroundLongTasks === true) {
    ctx.systemPrompt.section({
      name: 'antifriction:long-calls',
      order: LONG_CALL_ORDER,
      text: context => longCallSectionText(ctx, config, context),
      interpolate: false,
    })
  }

  if (config.versionFactsInPrompt === true) {
    ctx.systemPrompt.context({
      name: 'antifriction:runtime',
      order: RUNTIME_CONTEXT_ORDER,
      text: () => runtimeFactsText(prober.current, config),
      interpolate: false,
    })
  }

  attachVersionDiagnosis(ctx, config, prober)
  attachCancelPolicy(ctx, config)
}
