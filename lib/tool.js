/**
 * The `runtime_facts` tool.
 *
 * Resident facts cover the common case cheaply. This tool is the deliberate
 * lookup: a model about to write a version-sensitive command can ask what the
 * runtime is instead of inferring it from a failure, and a user can verify what
 * the probe found without reading a prompt.
 */

import { entriesForFamily } from '../data/handbook.js'
import { runtimeFactsText } from './facts.js'
import { lacksFeature } from './probe.js'

/** The output contract: one rendered text plus the structured facts behind it. */
const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    text: { type: 'string' },
    probed: { type: 'boolean' },
  },
  required: ['text', 'probed'],
  additionalProperties: false,
}

/**
 * Describe the probed runtimes, optionally naming one feature.
 * @param prober - the runtime prober.
 * @param config - the current validated config.
 * @param feature - an optional feature name to answer for directly.
 * @returns the rendered text.
 */
export function runtimeFactsReport(prober, config, feature) {
  const snapshot = prober.current
  const facts = runtimeFactsText(snapshot, { ...config, versionFactsInPrompt: true })
  if (facts.length === 0) {
    return 'No runtime identity is known yet. The probe has not settled, or this composition mounts no shell tool with an executor.'
  }
  if (typeof feature !== 'string' || feature.length === 0) return facts
  const needle = feature.toLowerCase()
  const shells = snapshot?.shells?.filter(shell => shell.probed === true) ?? []
  for (const shell of shells) {
    for (const entry of entriesForFamily(shell.family)) {
      if (!entry.feature.toLowerCase().includes(needle) && !entry.id.includes(needle)) continue
      const verdict = lacksFeature(shell.version, entry)
      return [
        `${entry.feature} needs ${entry.requires}; this session runs ${shell.version}.`,
        verdict ? `Not available here. ${entry.fix}` : 'Available here.',
      ].join(' ')
    }
  }
  return `${facts}\n\nNo handbook entry matches "${feature}".`
}

/**
 * Register the lookup tool.
 * @param ctx - the plugin context.
 * @param prober - the runtime prober.
 * @param config - reads the current validated config.
 */
export function registerRuntimeFactsTool(ctx, prober, config) {
  ctx.tools.register({
    name: 'runtime_facts',
    description:
      'Report the runtime behind this session\'s command tools: the shell, its exact version, whether a call runs in a fresh process or a persistent session, and which language features that version lacks. Give `feature` to ask about one construct before using it.',
    parameters: {
      type: 'object',
      properties: {
        feature: {
          type: 'string',
          description: 'A construct to answer for, such as "&&" or "utf8BOM". Omit to list the whole runtime facts.',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      if (config().probeRuntimes !== true) {
        return {
          text: 'Runtime probing is switched off for this session, so no runtime identity is recorded. The Settings page turns it back on.',
          probed: false,
        }
      }
      // A lookup is the moment the caller cares about freshness.
      await prober.refresh()
      const text = runtimeFactsReport(prober, config(), args?.feature)
      return { text, probed: prober.current !== undefined }
    },
  })
}
