import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))

test('exactly the four capabilities, trusted-worker, no hooks', () => {
  assert.equal(manifest.id, 'fleet-flow')
  assert.equal(manifest.name, 'Fleet Flow')
  assert.equal(manifest.execution, 'trusted-worker')
  assert.deepEqual(manifest.capabilities.map((c) => c.kind).sort(), ['agent:read', 'storage:own', 'workspace:read', 'workspace:write'])
  assert.equal(manifest.contributes.hooks, undefined)
})

test('contributions: one panel, three events, one command for one status bar item, and the B editor tab', () => {
  const c = manifest.contributes
  assert.deepEqual(Object.keys(c).sort(), ['commands', 'customEditors', 'events', 'newFiles', 'panels', 'statusBarItems'])
  assert.equal(c.panels.length, 1)
  assert.deepEqual(c.events.map((e) => e.on).sort(), ['agent.status.changed', 'workspace.created', 'workspace.removed'])
  assert.equal(c.commands.length, 1)
  assert.equal(c.statusBarItems.length, 1)
  assert.equal(c.statusBarItems[0].command, c.commands[0].id)
  assert.equal(c.customEditors.length, 1)
  for (const { entry } of [c.customEditors[0], c.panels[0]]) assert.ok(existsSync(new URL(`../${entry}`, import.meta.url)))
  assert.deepEqual(c.customEditors[0].extensions, ['.fleetflow'])
  assert.equal(c.newFiles.length, 1)
  assert.equal(c.newFiles[0].extension, '.fleetflow')
  assert.ok(existsSync(new URL(`../${c.newFiles[0].template}`, import.meta.url)))
})
