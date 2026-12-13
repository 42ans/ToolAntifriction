import assert from 'node:assert/strict'
import test from 'node:test'

import { attachVersionDiagnosis, familyOfTool, isFailure } from '../lib/diagnose.js'

/** The text Windows PowerShell 5.1 puts in a failed call for a `&&` chain. */
const PS_5_1_CHAIN = "+ $true && $true\n+        ~~\n"
  + "The token '&&' is not a valid statement separator in this version.\n"
  + '    + CategoryInfo          : ParserError: (:) [], ParentContainsErrorRecordException\n'
  + '    + FullyQualifiedErrorId : UnexpectedToken'

/** A tool result as the shell tools report a command that ran and exited non-zero. */
function ranAndFailed(text) {
  return { isError: false, content: [{ type: 'text', text }], value: { exitCode: 1 } }
}

/** A tool result as the shell tools report a command that succeeded. */
function ranClean(text) {
  return { isError: false, content: [{ type: 'text', text }], value: { exitCode: 0 } }
}

/** A prober stand-in holding one settled snapshot. */
function proberWith(version) {
  const calls = { refresh: 0 }
  return {
    calls,
    current: version === undefined
      ? undefined
      : { shells: [{ family: 'powershell', version, probed: true }] },
    async refresh() {
      calls.refresh += 1
    },
  }
}

/** A context stand-in capturing the one listener the diagnosis installs. */
function hookCtx() {
  const listeners = []
  return {
    listeners,
    ctx: {
      on(name, listener) {
        listeners.push({ name, listener })
        return () => {}
      },
    },
  }
}

/** Run the installed listener once and return its decision. */
async function run(listener, exec, result) {
  return listener(exec, result, async () => ({ kind: 'accept' }))
}

test('a tool failure is recognised from the error position', () => {
  assert.equal(isFailure({ isError: true, content: [] }), true)
})

test('a tool failure is recognised from a non-zero exit in the value', () => {
  assert.equal(isFailure(ranAndFailed('nothing to say')), true)
})

test('a successful run is not a failure', () => {
  assert.equal(isFailure(ranClean('reached')), false)
})

test('a failure is recognised from the exit marker when no value is published', () => {
  assert.equal(isFailure({ isError: false, content: [{ type: 'text', text: 'boom\n[exit code: 1]' }] }), true)
})

test('a zero exit marker is not a failure', () => {
  assert.equal(isFailure({ isError: false, content: [{ type: 'text', text: 'ok\n[exit code: 0]' }] }), false)
})

test('a timeout and an outside kill are both failures', () => {
  assert.equal(isFailure({ isError: false, content: [{ type: 'text', text: '[timed out after 120000ms]' }] }), true)
  assert.equal(isFailure({ isError: false, content: [{ type: 'text', text: '[killed by signal: SIGKILL]' }] }), true)
})

test('stderr prose alone is not a failure', () => {
  assert.equal(isFailure({ isError: false, content: [{ type: 'text', text: '[stderr]\nwarning: deprecated flag' }] }), false)
})

test('a pwsh call belongs to the powershell family', () => {
  assert.equal(familyOfTool('pwsh'), 'powershell')
  assert.equal(familyOfTool('bash'), 'bash')
  assert.equal(familyOfTool('grep'), 'ripgrep')
  assert.equal(familyOfTool('read'), undefined)
})

test('a parse failure on an old runtime gets one diagnosis with the rewrite', async () => {
  const { ctx, listeners } = hookCtx()
  attachVersionDiagnosis(ctx, () => ({ versionDiagnosis: true }), proberWith('5.1.19041.1'))
  assert.equal(listeners.length, 1)
  assert.equal(listeners[0].name, 'tools/post-execute')

  const decision = await run(listeners[0].listener, { name: 'pwsh', agent: { id: 'a' } }, ranAndFailed(PS_5_1_CHAIN))
  assert.equal(decision.kind, 'accept')
  assert.equal(decision.additionalContexts.length, 1)
  const text = decision.additionalContexts[0].content[0].text
  assert.match(text, /Version diagnosis/)
  assert.match(text, /this session runs 5\.1\.19041\.1/i)
  assert.match(text, /Rewrite:/)
})

test('the same entry is explained once per session', async () => {
  const { ctx, listeners } = hookCtx()
  attachVersionDiagnosis(ctx, () => ({ versionDiagnosis: true }), proberWith('5.1.19041.1'))
  const listener = listeners[0].listener
  const exec = { name: 'pwsh', agent: { id: 'a' } }

  const first = await run(listener, exec, ranAndFailed(PS_5_1_CHAIN))
  assert.equal(first.additionalContexts.length, 1)
  const second = await run(listener, exec, ranAndFailed(PS_5_1_CHAIN))
  assert.equal(second.additionalContexts, undefined)

  const otherSession = await run(listener, { name: 'pwsh', agent: { id: 'b' } }, ranAndFailed(PS_5_1_CHAIN))
  assert.equal(otherSession.additionalContexts.length, 1)
})

test('a failure the handbook cannot place stays untouched', async () => {
  const { ctx, listeners } = hookCtx()
  attachVersionDiagnosis(ctx, () => ({ versionDiagnosis: true }), proberWith('5.1.19041.1'))
  const decision = await run(listeners[0].listener, { name: 'pwsh', agent: { id: 'a' } }, ranAndFailed('CommandNotFoundException plus anything'))
  assert.equal(decision.additionalContexts, undefined)
})

test('an unprobed runtime is asked for a version instead of being blamed', async () => {
  const { ctx, listeners } = hookCtx()
  const prober = proberWith(undefined)
  attachVersionDiagnosis(ctx, () => ({ versionDiagnosis: true }), prober)
  const decision = await run(listeners[0].listener, { name: 'pwsh', agent: { id: 'a' } }, ranAndFailed(PS_5_1_CHAIN))
  assert.equal(decision.additionalContexts, undefined)
  assert.equal(prober.calls.refresh, 1)
})

test('the switch off leaves a failure untouched', async () => {
  const { ctx, listeners } = hookCtx()
  attachVersionDiagnosis(ctx, () => ({ versionDiagnosis: false }), proberWith('5.1.19041.1'))
  const decision = await run(listeners[0].listener, { name: 'pwsh', agent: { id: 'a' } }, ranAndFailed(PS_5_1_CHAIN))
  assert.equal(decision.additionalContexts, undefined)
})
