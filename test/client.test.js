import assert from 'node:assert/strict'
import test from 'node:test'

/**
 * The page is a plain browser module: it talks to the module loader and to
 * React through globals, so the test stands both of them up and drives the
 * component the real slot renderer would mount.
 */

/** Definitions the module hands to the loader. */
const loaded = []

globalThis.window = {
  __ModuleLoader__: {
    load(definition) {
      loaded.push(definition)
    },
  },
}

await import('../client.js')

/** One render pass owns these; hooks read and write them by slot index. */
const runtime = { values: [], effects: [], index: 0, dirty: false }

/** Start a render sequence with no hook state carried over from an earlier one. */
function resetRuntime() {
  runtime.values = []
  runtime.effects = []
  runtime.index = 0
  runtime.dirty = false
}

function createElement(type, props, ...children) {
  return { type, props: props ?? {}, children: children.flat(Infinity) }
}

function useState(initial) {
  const slot = runtime.index++
  // React treats a function initializer as a lazy value; the page relies on it.
  if (!(slot in runtime.values)) runtime.values[slot] = typeof initial === 'function' ? initial() : initial
  const active = slot
  const set = next => {
    runtime.values[active] = typeof next === 'function' ? next(runtime.values[active]) : next
    runtime.dirty = true
  }
  return [runtime.values[slot], set]
}

function useEffect(effect) {
  runtime.effects.push(effect)
}

function useCallback(callback) {
  return callback
}

/** React surface the module requires, minus everything the page does not use. */
const react = { createElement, useState, useEffect, useCallback }

/** Render until no hook state changes, running effects after each pass. */
async function render(Component) {
  let tree
  for (let pass = 0; pass < 12; pass++) {
    runtime.index = 0
    tree = Component()
    const effects = runtime.effects.splice(0)
    if (effects.length > 0) {
      for (const effect of effects) effect()
      await new Promise(resolve => setImmediate(resolve))
    }
    if (!runtime.dirty) return tree
    runtime.dirty = false
  }
  return tree
}

/** Render one page instance on a clean hook store. */
async function mount(options = {}) {
  resetRuntime()
  const context = pluginContext(options)
  loaded[0].factory(() => react).apply(context.ctx)
  const tree = await render(pageOf(context.registered))
  return {
    ...context,
    tree,
    /** Render again with the hook state the last pass left behind. */
    rerender() {
      runtime.index = 0
      return pageOf(context.registered)()
    },
  }
}

/** Every node of a rendered tree, in document order, function components expanded. */
function nodes(tree) {
  const collected = []
  const walk = node => {
    if (node === undefined || node === null) return
    if (Array.isArray(node)) {
      for (const child of node) walk(child)
      return
    }
    if (typeof node !== 'object') return
    collected.push(node)
    walk(node.children)
    if (typeof node.type === 'function') walk(node.type(node.props))
  }
  walk(tree)
  return collected
}

/** The rendered switches. */
function switches(tree) {
  return nodes(tree).filter(node => node.props.role === 'switch')
}

/** Collect the rendered text. */
function textOf(tree) {
  return nodes(tree)
    .filter(node => typeof node.children[0] === 'string' || typeof node.children[0] === 'number')
    .map(node => String(node.children[0]))
    .join(' ')
}

/**
 * A plugin context with the services the page injects, plus the settings
 * document the page reads and writes.
 */
function pluginContext(options = {}) {
  const registered = []
  const writes = []
  let value = { encodingFacts: true, probeRuntimes: true, versionFactsInPrompt: true, versionDiagnosis: true, cancelPreserveResult: true, cancelExplainCause: true, backgroundLongTasks: true, homeDirectoryGuard: true, pluginInventoryCache: true, ...options.value }
  let revision = 0
  const ctx = {
    slots: {
      inject(name, callback) {
        registered.push({ name, entry: callback() })
        return () => {}
      },
      register(definition, component) {
        return { kind: 'entry', definition, component }
      },
    },
    locale: {
      getLocale: () => ({ active: options.locale ?? 'en' }),
      subscribe: () => () => {},
    },
    remote: {
      settings: {
        async describe() {
          if (options.describeFails === true) return { ok: false, error: { code: 'settings/unavailable', message: 'no provider' } }
          return {
            ok: true,
            value: {
              writable: options.writable ?? true,
              hasDocument: true,
              namespaces: [{ ns: 'antifriction', value, revision }],
            },
          }
        },
        async update(ns, patch, expectedRevision) {
          writes.push({ ns, patch, expectedRevision })
          if (options.writeFails === true) return { ok: false, error: { code: 'settings/rejected', message: 'refused' } }
          value = { ...value, ...patch }
          revision += 1
          return { ok: true, value: { ns, value, revision } }
        },
      },
    },
  }
  return { ctx, registered, writes }
}

/** The page component a context installs. */
function pageOf(registered) {
  return registered.find(entry => entry.name === 'settings.section').entry.component
}

test('the module loads under its package name and registers one page', () => {
  assert.equal(loaded.length, 1)
  assert.equal(loaded[0].id, 'dsh-tool-antifriction')
  const plugin = loaded[0].factory(name => {
    assert.equal(name, 'react')
    return react
  })
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'remote', 'remote:settings'])

  resetRuntime()
  const { ctx, registered } = pluginContext()
  plugin.apply(ctx)
  assert.deepEqual(registered.map(entry => entry.name), ['settings.section', 'settings.section.icon'])
  assert.equal(registered[0].entry.definition.id, 'antifriction')
  assert.equal(registered[1].entry.definition.id, 'antifriction')
})

test('the page renders the brand mark and every switch', async () => {
  const { tree } = await mount()
  assert.match(textOf(tree), /DSH Tool Antifriction/)
  const brand = nodes(tree).find(node => node.props.dangerouslySetInnerHTML !== undefined)
  assert.ok(brand !== undefined)
  assert.match(brand.props.dangerouslySetInnerHTML.__html, /42ANS Workshop/)
  const toggles = switches(tree)
  assert.equal(toggles.length, 9)
  assert.deepEqual(toggles.map(toggle => toggle.props['aria-label']), [
    'State the encoding contract',
    'Probe the runtime',
    'Put the runtime in the step context',
    'Explain version differences',
    'Keep the output of a completed call',
    'Name the cancellation source',
    'Require background runs for long calls',
    'Guard the PowerShell home directory',
    'Cache plugin inventory metadata',
  ])
  assert.ok(toggles.every(toggle => toggle.props['aria-checked'] === true))
  assert.ok(toggles.every(toggle => toggle.props.type === 'button'))
})

test('flipping a switch writes that field with the revision it read', async () => {
  const { tree, writes, rerender } = await mount()
  const encoding = switches(tree).find(toggle => toggle.props['aria-label'] === 'State the encoding contract')
  runtime.dirty = false
  encoding.props.onClick()
  await new Promise(resolve => setImmediate(resolve))

  assert.deepEqual(writes, [{ ns: 'antifriction', patch: { encodingFacts: false }, expectedRevision: 0 }])
  const after = switches(rerender()).find(toggle => toggle.props['aria-label'] === 'State the encoding contract')
  assert.equal(after.props['aria-checked'], false)
})

test('a refused write says so and leaves the switch as the Host has it', async () => {
  const { tree, writes, rerender } = await mount({ writeFails: true })
  runtime.dirty = false
  switches(tree)[0].props.onClick()
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(writes.length, 1)
  const after = rerender()
  assert.match(textOf(after), /The change was not saved\./)
  assert.ok(switches(after).every(toggle => toggle.props['aria-checked'] === true))
})

test('a missing document offers a re-read instead of a blank page', async () => {
  const { tree } = await mount({ describeFails: true })
  assert.match(textOf(tree), /The configuration could not be read\./)
  assert.match(textOf(tree), /Read again/)
  assert.equal(switches(tree).length, 0)
})

test('the page speaks Chinese when the locale does', async () => {
  const { tree, registered } = await mount({ locale: 'zh-CN' })
  assert.match(textOf(tree), /DSH 工具润滑剂/)
  assert.match(textOf(tree), /文本编码/)
  assert.match(textOf(tree), /破坏性操作/)
  assert.equal(switches(tree).length, 9)
  const section = registered.find(entry => entry.name === 'settings.section')
  assert.equal(section.entry.definition.label(), '工具润滑剂')
})

test('a read-only document shows the switches as unavailable', async () => {
  const { tree } = await mount({ writable: false })
  assert.ok(switches(tree).every(toggle => toggle.props.disabled === true))
})
