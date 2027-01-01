import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { DEFAULT_CONFIG } from '../lib/config.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = file => readFileSync(join(root, file), 'utf8')
const pkg = JSON.parse(read('package.json'))
const readme = read('README.md')
const patch = read('cordis.patch.yml')

function targetPath(target) {
  return join(root, target)
}

test('the published package keeps its runtime entries, compatibility, and documented config aligned', () => {
  assert.equal(pkg.name, 'dsh-tool-antifriction')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.engines.dsh, '^0.4.0-rc.1')
  assert.equal(pkg.dependencies['@deepseek-ai/schemastery'], '~3.21.0')

  for (const required of ['index.js', 'client.js', 'lib', 'data', 'assets', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'README.md', 'LICENSE']) {
    assert.ok(pkg.files.includes(required), `package.json files is missing ${required}`)
  }

  for (const [subpath, target] of Object.entries(pkg.exports)) {
    assert.ok(existsSync(targetPath(target.replace('*', 'en'))), `export ${subpath} points at a missing file`)
  }
  assert.ok(existsSync(targetPath('lib/inventory.js')))
  assert.ok(existsSync(targetPath('CHANGELOG.md')))

  const keys = Object.keys(DEFAULT_CONFIG)
  assert.equal(keys.length, 13)
  for (const key of keys) {
    assert.ok(readme.includes(`| \`${key}\` |`), `README.md is missing the config row for ${key}`)
    assert.ok(patch.includes(`# ${key}:`), `cordis.patch.yml is missing the sample for ${key}`)
  }

  for (const locale of ['en', 'zh']) {
    const parsed = JSON.parse(read(`locale/${locale}.json`))
    assert.ok(parsed.meta.title.length > 0)
    assert.ok(parsed.meta.description.length > 0)
  }
})
