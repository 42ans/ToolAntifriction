/**
 * Configuration for the antifriction bundle.
 *
 * Every capability has one switch and one default. The schema is exported as
 * `Config`, so the loader validates a row's values before `apply` runs and the
 * Settings page can edit them. Every field is volatile: an edit replaces the
 * value in place, which `readConfig` picks up on the next use instead of
 * requiring a plugin reload.
 */

import z from '@deepseek-ai/schemastery'

/** Defaults for every field. A row's `config` overrides individual keys. */
export const DEFAULT_CONFIG = {
  /** Inject what each registered filesystem tool does with text encoding. */
  encodingFacts: true,
  /** Probe the runtime behind the shell tools and republish the facts. */
  probeRuntimes: true,
  /** Deadline for one probe command. */
  probeTimeoutMs: 15000,
  /** How long a probe result stays current. Zero probes once per load. */
  probeRefreshMs: 900000,
  /** Publish the probed runtime identity into the step context. */
  versionFactsInPrompt: true,
  /** Diagnose a failed call against the version handbook. */
  versionDiagnosis: true,
  /** Keep a completed call's output when a cancellation races the result. */
  cancelPreserveResult: true,
  /** Name the cancellation source and phase beside a cancelled call. */
  cancelExplainCause: true,
  /** Require long commands to run as background jobs. */
  backgroundLongTasks: true,
  /** A command expected to outlast this budget belongs in the background. */
  backgroundThresholdMs: 120000,
  /** Reject PowerShell commands that assign to $HOME or delete the user profile. */
  homeDirectoryGuard: true,
  /** Cache plugin inventory metadata and fill it without blocking the Host event loop. */
  pluginInventoryCache: true,
  /** Upper bound on the characters of resident runtime facts. */
  maxFactChars: 2400,
}

/**
 * The row schema. A description shown here is what a generated form displays
 * beside the field, so it states the effect rather than repeating the name.
 */
export const Config = z.object({
  encodingFacts: z.boolean().default(true)
    .description('States the file tools\' UTF-8 contract and the shell\'s default encoding.')
    .volatile(),
  probeRuntimes: z.boolean().default(true)
    .description('Reads the version behind the shell tools and answers runtime_facts.')
    .volatile(),
  probeTimeoutMs: z.natural().min(1000).default(15000)
    .description('Deadline in milliseconds for one probe command.')
    .volatile(),
  probeRefreshMs: z.natural().default(900000)
    .description('How long a probe result stays current, in milliseconds. Zero probes once per load.')
    .volatile(),
  versionFactsInPrompt: z.boolean().default(true)
    .description('Puts the probed runtime into the step context.')
    .volatile(),
  versionDiagnosis: z.boolean().default(true)
    .description('Explains a handbook match as a version gap with a working rewrite.')
    .volatile(),
  cancelPreserveResult: z.boolean().default(true)
    .description('Keeps the output of a call that completed before a cancellation arrived.')
    .volatile(),
  cancelExplainCause: z.boolean().default(true)
    .description('Names the cancellation source and phase beside a cancelled call.')
    .volatile(),
  backgroundLongTasks: z.boolean().default(true)
    .description('Requires long commands to run as background jobs.')
    .volatile(),
  backgroundThresholdMs: z.natural().min(1000).default(120000)
    .description('A command expected to outlast this budget belongs in the background.')
    .volatile(),
  homeDirectoryGuard: z.boolean().default(true)
    .description('Rejects PowerShell commands that assign to $HOME or delete the user profile before they run.')
    .volatile(),
  pluginInventoryCache: z.boolean().default(true)
    .description('Caches plugin inventory metadata and fills it in batches that yield to the event loop.')
    .volatile(),
  maxFactChars: z.natural().min(200).default(2400)
    .description('Upper bound on the characters of resident runtime facts.')
    .volatile(),
})

/** Whether one value is a live reference rather than a plain field. */
function isLive(value) {
  return typeof value === 'object' && value !== null && typeof value.get === 'function'
}

/**
 * Read the current value of every field.
 * @param config - the loader-supplied config, whose volatile fields update in place.
 * @returns a complete plain config, fresh on every call.
 */
export function readConfig(config) {
  const snapshot = { ...DEFAULT_CONFIG }
  if (config === undefined || config === null || typeof config !== 'object') return snapshot
  for (const key of Object.keys(config)) {
    if (!Object.hasOwn(DEFAULT_CONFIG, key)) throw new Error(`antifriction: unknown config key "${key}"`)
    const held = config[key]
    if (held === undefined) continue
    const value = isLive(held) ? held.get() : held
    if (value !== undefined) snapshot[key] = value
  }
  return snapshot
}


const BOOLEAN_KEYS = new Set([
  'encodingFacts',
  'probeRuntimes',
  'versionFactsInPrompt',
  'versionDiagnosis',
  'cancelPreserveResult',
  'cancelExplainCause',
  'backgroundLongTasks',
  'homeDirectoryGuard',
  'pluginInventoryCache',
])

const POSITIVE_KEYS = new Set([
  'probeTimeoutMs',
  'backgroundThresholdMs',
  'maxFactChars',
])

/** Minimum accepted value per numeric key, keyed by config name. */
const MINIMUM = {
  probeTimeoutMs: 1000,
  backgroundThresholdMs: 1000,
  maxFactChars: 200,
}

/** Whether one config value is a usable number for its key. */
function isUsableNumber(key, value) {
  return Number.isInteger(value) && value >= MINIMUM[key]
}

/**
 * Merge a row's raw config over the defaults.
 * @param raw - the loader-supplied row config, possibly absent.
 * @returns a complete, validated config.
 * @throws when a key is unknown or a value has the wrong type or range.
 */
export function normalizeConfig(raw) {
  const config = { ...DEFAULT_CONFIG }
  if (raw === undefined || raw === null) return config
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('antifriction: config must be an object')
  }
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(DEFAULT_CONFIG, key)) {
      throw new Error(`antifriction: unknown config key "${key}"`)
    }
    if (key === 'probeRefreshMs') {
      if (!Number.isInteger(value) || value < 0) {
        throw new Error(`antifriction: probeRefreshMs must be an integer >= 0, got ${String(value)}`)
      }
      config[key] = value
      continue
    }
    if (BOOLEAN_KEYS.has(key)) {
      if (typeof value !== 'boolean') {
        throw new Error(`antifriction: ${key} must be a boolean, got ${typeof value}`)
      }
      config[key] = value
      continue
    }
    if (POSITIVE_KEYS.has(key)) {
      if (!isUsableNumber(key, value)) {
        throw new Error(`antifriction: ${key} must be an integer >= ${MINIMUM[key]}, got ${String(value)}`)
      }
      config[key] = value
    }
  }
  return config
}
