/**
 * Configuration for the antifriction bundle.
 *
 * Every capability has one switch and one default. Values are validated when
 * the plugin loads; a wrong type or an unknown key throws instead of falling
 * back silently, so a typo in a composition surfaces immediately.
 */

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
  /** Upper bound on the characters of resident runtime facts. */
  maxFactChars: 2400,
}

const BOOLEAN_KEYS = new Set([
  'encodingFacts',
  'probeRuntimes',
  'versionFactsInPrompt',
  'versionDiagnosis',
  'cancelPreserveResult',
  'cancelExplainCause',
  'backgroundLongTasks',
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
