import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULT_CONFIG } from '../lib/config.js'
import { describeCancellation } from '../lib/cancel.js'
import { encodingSectionText, homeGuardSectionText, longCallSectionText, runtimeFactsText } from '../lib/facts.js'

/** A tool registry stand-in exposing the given tool names and parameters. */
function fakeCtx(tools) {
  const registry = new Map(Object.entries(tools))
  const definition = name => {
    const parameters = registry.get(name)
    if (parameters === undefined) return undefined
    return {
      name,
      parameters: {
        type: 'object',
        properties: Object.fromEntries(parameters.map(key => [key, { type: 'string' }])),
      },
    }
  }
  return {
    tools: {
      get(name) {
        return definition(name)
      },
      getAll() {
        return [...registry.keys()].map(definition)
      },
    },
  }
}

/** One probed runtime record. */
function shellRecord(overrides) {
  return {
    tool: 'pwsh',
    family: 'powershell',
    parameters: ['command', 'timeout', 'run_in_background'],
    persistent: false,
    canBackground: true,
    probed: true,
    edition: 'Desktop',
    version: '5.1.19041.1',
    ...overrides,
  }
}

test('the facts name the runtime, its process model, and its gaps', () => {
  const text = runtimeFactsText({ at: 0, shells: [shellRecord()] }, DEFAULT_CONFIG)
  assert.match(text, /Windows PowerShell 5\.1\.19041\.1 \(Desktop edition\), one fresh process per call/)
  assert.match(text, /`&&` and `\|\|` pipeline chain operators/)
  assert.match(text, /`\$IsWindows`/)
  assert.match(text, /ANSI code page/)
  assert.match(text, /UTF-16LE/)
})

test('a PowerShell 7 runtime reports no gaps', () => {
  const text = runtimeFactsText(
    { at: 0, shells: [shellRecord({ edition: 'Core', version: '7.4.1' })] },
    DEFAULT_CONFIG,
  )
  assert.match(text, /PowerShell 7\.4\.1 \(Core edition\)/)
  assert.doesNotMatch(text, /Not available on 7\.4\.1/)
})

test('a persistent tool is described as one session, not one process per call', () => {
  const text = runtimeFactsText(
    { at: 0, shells: [shellRecord({ persistent: true, parameters: ['command'] })] },
    DEFAULT_CONFIG,
  )
  assert.match(text, /one persistent session whose state carries across calls/)
})

test('an unprobed composition says so instead of inventing a version', () => {
  assert.equal(runtimeFactsText({ at: 0, shells: [], error: undefined }, DEFAULT_CONFIG), '')
  const named = runtimeFactsText(
    { at: 0, shells: [shellRecord({ probed: false })], error: 'the probe printed no marker' },
    DEFAULT_CONFIG,
  )
  assert.match(named, /could not be probed/)
  assert.match(named, /the probe printed no marker/)
})

test('no snapshot contributes nothing', () => {
  assert.equal(runtimeFactsText(undefined, DEFAULT_CONFIG), '')
})

test('the switch removes the facts', () => {
  const config = { ...DEFAULT_CONFIG, versionFactsInPrompt: false }
  assert.equal(runtimeFactsText({ at: 0, shells: [shellRecord()] }, config), '')
})

test('the facts stay inside the configured character budget', () => {
  const config = { ...DEFAULT_CONFIG, maxFactChars: 200 }
  const text = runtimeFactsText({ at: 0, shells: [shellRecord()] }, config)
  assert.ok(text.length <= 200, `got ${text.length} characters`)
  assert.ok(text.endsWith('…'))
})

test('the encoding section names only the tools that are mounted', () => {
  const text = encodingSectionText(fakeCtx({ read: [], write: [], edit: [], grep: [] }), undefined)
  assert.match(text, /`read`, `write`, and `edit` use UTF-8 only/)
  assert.match(text, /`grep` and `glob` are ripgrep/)
  assert.doesNotMatch(text, /apply_patch/)

  const withoutEdit = encodingSectionText(fakeCtx({ read: [], write: [] }), undefined)
  assert.doesNotMatch(withoutEdit, /old_string/)
})

test('the step declarations are read before the scoped lookup', () => {
  const agent = {}
  const declarations = [
    { name: 'read', parameters: { type: 'object', properties: {} } },
  ]
  const context = { scope: agent, toolStep: { agent, declarations } }
  const text = encodingSectionText(fakeCtx({ edit: [] }), context)
  assert.match(text, /`read` use UTF-8 only/)
  assert.doesNotMatch(text, /`edit` matches/)
})

test('the scoped lookup is used when no step declarations exist', () => {
  const scope = {}
  const ctx = fakeCtx({ read: [], edit: [] })
  const original = ctx.tools.getAll
  const seen = []
  ctx.tools.getAll = given => {
    seen.push(given)
    return original(given)
  }
  const text = encodingSectionText(ctx, { scope })
  assert.match(text, /`edit` matches/)
  assert.deepEqual(seen, [scope])
})

test('a step declared for another agent does not stand in for the scope', () => {
  const agent = {}
  const other = {}
  const context = {
    scope: agent,
    toolStep: {
      agent: other,
      declarations: [{ name: 'read', parameters: { type: 'object', properties: {} } }],
    },
  }
  const text = encodingSectionText(fakeCtx({ edit: [] }), context)
  assert.doesNotMatch(text, /`read` use UTF-8 only/)
  assert.match(text, /`edit` matches/)
})

test('the encoding section is empty when no filesystem tool exists', () => {
  assert.equal(encodingSectionText(fakeCtx({}), undefined), '')
})

test('the long-call section quotes only mounted parameters', () => {
  const full = longCallSectionText(fakeCtx({
    pwsh: ['command', 'timeout', 'run_in_background'],
    job_output: ['job_id', 'wait'],
    wait_agent: ['timeout_ms'],
    subagent: ['prompt', 'run_in_background'],
  }), DEFAULT_CONFIG, undefined)
  assert.match(full, /run_in_background: true/)
  assert.match(full, /2 minutes/)
  assert.match(full, /`job_output` without `wait`/)
  assert.match(full, /`wait_agent` blocks/)

  const minimal = longCallSectionText(fakeCtx({ read: [] }), DEFAULT_CONFIG, undefined)
  assert.equal(minimal, '')
})

test('every cancellation source is named', () => {
  assert.equal(describeCancellation({ reason: { kind: 'user' } }).kind, 'user')
  assert.match(describeCancellation({ reason: { kind: 'user' } }).text, /user stopped the turn/)
  assert.match(describeCancellation({ reason: { kind: 'parent' } }).text, /owning agent/)
  assert.match(describeCancellation({ reason: { kind: 'disposed' } }).text, /unloaded/)
  assert.match(describeCancellation({ reason: { kind: 'hook', reason: 'policy' } }).text, /policy/)
  assert.match(describeCancellation({ reason: new Error('boom') }).text, /boom/)
  assert.equal(describeCancellation(undefined).kind, 'unknown')
})

test('the home-directory section appears only when pwsh is visible', () => {
  const text = homeGuardSectionText(fakeCtx({ pwsh: ['command', 'timeout', 'run_in_background'] }), undefined)
  assert.match(text, /\$HOME` is a read-only automatic variable/)
  assert.match(text, /\$home` is the same variable/)
  assert.match(text, /non-terminating error/)
  assert.match(text, /\$tempDir/)
  assert.match(text, /rejected before execution/)
  assert.doesNotMatch(text, /\byou\b|\byour\b/i)
  assert.doesNotMatch(text, /[()]/)

  assert.equal(homeGuardSectionText(fakeCtx({ bash: ['command'] }), undefined), '')
  assert.equal(homeGuardSectionText(fakeCtx({}), undefined), '')
})

test('the home-directory section reads the step declarations like the other sections', () => {
  const agent = {}
  const declarations = [
    { name: 'pwsh', parameters: { type: 'object', properties: {} } },
  ]
  const context = { scope: agent, toolStep: { agent, declarations } }
  assert.match(homeGuardSectionText(fakeCtx({}), context), /read-only automatic variable/)
})
