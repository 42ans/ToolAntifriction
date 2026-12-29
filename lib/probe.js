/**
 * Runtime probing.
 *
 * A tool name does not identify its runtime: `pwsh` may be PowerShell 7 or
 * Windows PowerShell 5.1, one process per call or a persistent PTY session,
 * and `bash` may be 3.2 or 5.x. The executor resolves that identity at start-up
 * and exposes no accessor for it, so the only reliable answer is to ask the
 * runtime for its own version string.
 *
 * The probe runs one short command through the composed shell executor. It does
 * not go through a tool call and writes nothing to disk. Which command applies is
 * decided by running the PowerShell form first and falling back to the bash form:
 * the executor that is mounted answers its own dialect and prints the marker,
 * while the other command fails to parse and prints nothing usable.
 *
 * A probed runtime reached through this seam is a one-shot executor. A
 * composition that mounts only a persistent PTY tool leaks its tool name into
 * the agent's scope and never mounts this service, so the probe reports the
 * identity as unknown rather than guessing.
 */

import { compareVersions } from '../data/handbook.js'

/** Prefix the probe prints; parsed by {@link parseProbeOutput}. */
const MARKER = 'DSH_ANTIFRICTION_PROBE='

/** PowerShell probe: edition plus version, valid on both 5.1 and 7.x. */
const POWERSHELL_PROBE_COMMAND =
  `[Console]::Out.WriteLine('${MARKER}' + $PSVersionTable.PSEdition + '|' + $PSVersionTable.PSVersion.ToString())`

/** Bash probe: version plus platform token. */
const BASH_PROBE_COMMAND =
  `printf '${MARKER}%s|%s\\n' "\${BASH_VERSION:-unknown}" "\${OSTYPE:-unknown}"`

/** Candidate dialects, most common first. */
const PROBES = [
  { tool: 'pwsh', family: 'powershell', command: POWERSHELL_PROBE_COMMAND },
  { tool: 'bash', family: 'bash', command: BASH_PROBE_COMMAND },
]

/** Parse the marker line out of a probe's stdout. */
function parseProbeOutput(text) {
  for (const line of text.split(/\r?\n/)) {
    const index = line.indexOf(MARKER)
    if (index === -1) continue
    const payload = line.slice(index + MARKER.length).trim()
    if (payload.length === 0) continue
    const separator = payload.indexOf('|')
    return {
      identity: separator === -1 ? payload : payload.slice(0, separator),
      extra: separator === -1 ? '' : payload.slice(separator + 1),
    }
  }
  return undefined
}

/** Run one probe command through the composed shell executor. */
async function runProbeCommand(shell, command, timeoutMs) {
  const spec = shell.resolve({ command, timeoutMs })
  const execution = await shell.execute(spec)
  const result = await execution.result()
  return {
    stdout: result?.stdout?.text ?? '',
    stderr: result?.stderr?.text ?? '',
  }
}

/**
 * Build the prober.
 *
 * The prober outlives one config value: the switch that enables it and the
 * lifetime of a result are both read on every use, so a Settings edit takes
 * effect without reloading the plugin.
 * @param ctx - the plugin context.
 * @param config - reads the current validated config.
 * @returns a controller exposing the current snapshot and a manual refresh.
 */
export function createProber(ctx, config) {
  /** @type {{at: number, shells: object[], error?: string} | undefined} */
  let snapshot
  let running
  let generation = 0
  let lastAttempt = 0

  /** The optional shell executor; absent compositions cannot be probed. */
  function shellService() {
    try {
      return ctx.get('shell')
    } catch {
      return undefined
    }
  }

  /** Run the dialect probes in order and publish one snapshot. */
  async function probeNow() {
    const started = Date.now()
    const startedGeneration = generation
    const timeoutMs = config().probeTimeoutMs
    const shell = shellService()
    if (shell === undefined) {
      // No executor means no shell tool this seam can speak for; the resident
      // context stays silent rather than claiming a runtime is unknown.
      return { at: started, shells: [], error: undefined }
    }
    let lastError
    for (const probe of PROBES) {
      try {
        const outcome = await runProbeCommand(shell, probe.command, timeoutMs)
        const parsed = parseProbeOutput(outcome.stdout)
        if (parsed === undefined) {
          lastError = outcome.stderr.trim().slice(0, 200) || 'the probe printed no marker'
          continue
        }
        // The PowerShell probe prints edition first; the bash probe prints version first.
        const powershell = probe.family === 'powershell'
        const record = {
          tool: probe.tool,
          family: probe.family,
          persistent: false,
          probed: true,
          edition: powershell ? parsed.identity : undefined,
          version: powershell ? parsed.extra : parsed.identity,
          detail: powershell ? '' : parsed.extra,
        }
        return startedGeneration === generation
          ? { at: started, shells: [record] }
          : snapshot
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
      }
    }
    return { at: started, shells: [], error: lastError ?? 'no probe produced a marker' }
  }

  /** Replace the snapshot, logging rather than throwing on a failed probe. */
  async function refresh() {
    if (config().probeRuntimes !== true) return
    if (running !== undefined) return running
    lastAttempt = Date.now()
    running = (async () => {
      try {
        const next = await probeNow()
        if (next !== undefined) snapshot = next
      } catch (error) {
        ctx.logger?.warn?.(`antifriction: runtime probe failed: ${error instanceof Error ? error.message : String(error)}`)
      } finally {
        running = undefined
      }
    })()
    return running
  }

  /** How often the timer looks at the switch and the age of the last result. */
  const TICK_MS = 15000

  /** Re-probe when the switch is on and the held result has expired. */
  function tick() {
    const settings = config()
    if (settings.probeRuntimes !== true) return
    if (lastAttempt !== 0 && (settings.probeRefreshMs === 0 || Date.now() - lastAttempt < settings.probeRefreshMs)) return
    void refresh()
  }

  return {
    /** The current snapshot, if any probe has settled. */
    get current() {
      return snapshot
    },
    /** Force a full re-probe; the next assembly reads the new snapshot. */
    refresh,
    /** Probe once when enabled, then keep the result current on a timer. */
    start() {
      tick()
      try {
        // DSH 0.4 moved the timer to `std:timer`; its helpers require that
        // injection. A child fiber keeps the timer optional and disposes the
        // interval with this plugin.
        if (typeof ctx.inject === 'function') {
          ctx.inject(['std:timer'], (timerCtx) => {
            timerCtx.interval(tick, TICK_MS)
          })
        }
      } catch {
        // A composition without `std:timer` keeps the single probe.
      }
    },
  }
}

/** The minimum version an entry demands, or undefined when it applies to any build. */
export function requiredVersion(entry) {
  return entry.requires === 'any' ? undefined : entry.requires
}

/** Whether a probed version is older than an entry's requirement. */
export function lacksFeature(version, entry) {
  const required = requiredVersion(entry)
  if (required === undefined || version === undefined) return true
  return compareVersions(version, required) < 0
}
