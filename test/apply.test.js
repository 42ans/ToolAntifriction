import assert from 'node:assert/strict'
import test from 'node:test'

import { apply } from '../index.js'

/** A tool registry stand-in exposing the given tool names and parameters. */
function tools(map, registered) {
  return {
    get(name) {
      const parameters = map[name]
      if (parameters === undefined) return undefined
      return {
        name,
        parameters: {
          type: 'object',
          properties: Object.fromEntries(parameters.map(key => [key, { type: 'string' }])),
        },
      }
    },
    register(definition) {
      registered.push(definition)
      return () => {}
    },
    getAll() {
      return Object.keys(map).map(name => this.get(name))
    },
  }
}

/**
 * A plugin context stand-in that records every contribution and gives the
 * probe no shell executor, so activation stays synchronous.
 */
function pluginCtx(map) {
  const sections = []
  const contexts = []
  const listeners = []
  const registered = []
  const injections = []
  return {
    sections,
    contexts,
    listeners,
    registered,
    injections,
    ctx: {
      tools: tools(map, registered),
      systemPrompt: {
        section(definition) {
          sections.push(definition)
          return () => {}
        },
        context(definition) {
          contexts.push(definition)
          return () => {}
        },
      },
      on(name, listener) {
        listeners.push({ name, listener })
        return () => {}
      },
      get() {
        return undefined
      },
      inject(deps, callback) {
        injections.push(deps)
        if (deps.includes('std:timer')) callback(this)
        return Promise.resolve()
      },
      interval() {
        return () => {}
      },
      logger: { warn() {} },
    },
  }
}

const FILESYSTEM = {
  read: ['path', 'offset', 'limit'],
  write: ['file_path', 'content'],
  edit: ['file_path', 'old_string', 'new_string'],
  glob: ['pattern'],
  grep: ['pattern'],
}

const SHELL = {
  pwsh: ['command', 'timeout', 'run_in_background'],
  job_output: ['job_id', 'wait'],
  job_kill: ['job_id'],
  job_list: [],
}

test('the default config contributes three sections, one context, and four listeners', () => {
  const { ctx, sections, contexts, listeners } = pluginCtx({ ...FILESYSTEM, ...SHELL })
  apply(ctx, undefined)
  assert.deepEqual(sections.map(section => section.name), ['antifriction:encoding', 'antifriction:long-calls', 'antifriction:home-guard'])
  assert.deepEqual(contexts.map(context => context.name), ['antifriction:runtime'])
  assert.deepEqual(listeners.map(entry => entry.name), ['tools/post-execute', 'tools/execute', 'tools/post-execute', 'tools/pre-execute'])
})

test('the sections are evaluated lazily and carry text', () => {
  const { ctx, sections } = pluginCtx({ ...FILESYSTEM, ...SHELL })
  apply(ctx, undefined)
  for (const section of sections) {
    assert.equal(typeof section.text, 'function')
    assert.equal(section.interpolate, false)
    assert.ok(section.text().length > 0)
    assert.ok(Number.isFinite(section.order))
  }
})

test('the runtime context is empty until a probe settles', () => {
  const { ctx, contexts } = pluginCtx({ ...FILESYSTEM, ...SHELL })
  apply(ctx, undefined)
  assert.equal(contexts[0].text(), '')
})

test('the probe injects std:timer instead of reading the timer from the old root key', () => {
  const { ctx, injections } = pluginCtx({ ...FILESYSTEM, ...SHELL })
  apply(ctx, undefined)
  assert.deepEqual(injections, [['std:timer'], ['pluginInventory', 'pluginPackages']])
})

test('every switch off leaves the contributions registered but silent', async () => {
  const { ctx, sections, contexts, registered } = pluginCtx({ ...FILESYSTEM, ...SHELL })
  apply(ctx, {
    encodingFacts: false,
    backgroundLongTasks: false,
    versionFactsInPrompt: false,
    versionDiagnosis: false,
    cancelExplainCause: false,
    cancelPreserveResult: false,
    probeRuntimes: false,
    homeDirectoryGuard: false,
  })
  assert.equal(sections.length, 3)
  for (const section of sections) assert.equal(section.text(), '')
  assert.equal(contexts.length, 1)
  assert.equal(contexts[0].text(), '')
  assert.deepEqual(registered.map(definition => definition.name), ['runtime_facts'])
  const value = await registered[0].execute({})
  assert.equal(value.probed, false)
  assert.match(value.text, /switched off/)
})

test('the lookup tool is registered and works while probing is on', async () => {
  const { ctx, registered } = pluginCtx({ ...FILESYSTEM, ...SHELL })
  apply(ctx, undefined)
  assert.deepEqual(registered.map(definition => definition.name), ['runtime_facts'])
  const definition = registered[0]
  assert.equal(typeof definition.execute, 'function')
  assert.equal(typeof definition.output.render, 'function')
  assert.deepEqual(definition.output.render({}, { text: 'ok', probed: true }), [{ type: 'text', text: 'ok' }])
})

test('an unknown key fails at activation, not silently', () => {
  const { ctx } = pluginCtx(FILESYSTEM)
  assert.throws(() => apply(ctx, { encodingFact: true }), /unknown config key/)
})
