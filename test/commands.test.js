import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ORCA_BIN, assertAllowed, commands, isAllowed, isBotName, isDispatchId, isRunId } from '../src/core/commands.js'
import { makeRunner } from '../src/core/runner.js'

test('ids are format-checked', () => {
  assert.equal(isDispatchId('ctx_0123456789ab'), true)
  for (const bad of ['ctx_0123456789AB', 'ctx_0123456789a', 'ctx_0123456789ab5', ' ctx_0123456789ab', 'ctx_0123456789ab\n', '--dispatch', '', null, 7]) {
    assert.equal(isDispatchId(bad), false, String(bad))
  }
  assert.equal(isRunId('run_0a1b2c3d4e5f'), true)
  assert.equal(isRunId('run_unbound'), true)
  for (const bad of ['run_0a1b2c3d4e5', 'run_x', 'run:run_0a1b2c3d4e5f', '--id', 'run_0a1b2c3d4e5f;rm']) assert.equal(isRunId(bad), false, bad)
  assert.equal(isBotName('Helper bot'), true)
  for (const bad of ['--all', '-x', ' Helper', 'Helper;rm -rf', 'Helper\nbot', 'x'.repeat(65), '']) assert.equal(isBotName(bad), false, bad)
})

test('builders refuse bad ids before anything runs', () => {
  assert.throws(() => commands.workerShow('ctx_bad'))
  assert.throws(() => commands.workerShow('$(touch /tmp/x)'))
  assert.throws(() => commands.runShow('--removed'))
  assert.throws(() => commands.botChats('--json'))
  assert.throws(() => commands.botItems(undefined))
})

test('every builder makes an allowed argv, and only those are allowed', () => {
  const built = [
    commands.worktreePs(),
    commands.botList(),
    commands.botChats('Helper bot'),
    commands.botItems('Helper bot'),
    commands.workerShow('ctx_0123456789ab'),
    commands.inbox(),
    commands.runList(),
    commands.runShow('run_0a1b2c3d4e5f'),
    commands.pluginOpen()
  ]
  for (const c of built) assert.equal(isAllowed(c.args), true, c.label)
  const refused = [
    ['orchestration', 'send', '--to', 'x', '--json'],
    ['orchestration', 'reply', '--id', 'x'],
    ['orchestration', 'worker-start', '--spec', 'x'],
    ['orchestration', 'worker-stop', '--dispatch', 'ctx_0123456789ab'],
    ['terminal', 'send', '--terminal', 'term_x', '--text', 'hi'],
    ['bot', 'item', 'set', '31', '--status', 'done'],
    ['bot', 'reply', '--text', 'hi'],
    ['automations', 'list'],
    ['worktree', 'ps', '--json', '--since', '1d'],
    ['bot', 'item', 'show', '29', '--json'],
    ['plugin', 'open', 'local.other', '--panel', 'fleet-flow', '--json'],
    ['plugin', 'dev', 'load', '.'],
    ['worktree', 'ps'],
    []
  ]
  for (const args of refused) {
    assert.equal(isAllowed(args), false, args.join(' '))
    assert.throws(() => assertAllowed(args))
  }
})

test('the runner re-checks argv and uses execFile with an absolute path, no shell', async () => {
  const calls = []
  const run = makeRunner((file, args, options, cb) => {
    calls.push({ file, args, options })
    cb(null, JSON.stringify({ ok: true, result: { worktrees: [] } }))
  })
  const r = await run(commands.worktreePs())
  assert.equal(r.ok, true)
  assert.equal(calls[0].file, ORCA_BIN)
  assert.ok(ORCA_BIN.startsWith('/'))
  assert.equal(calls[0].options.shell, false)
  assert.equal(calls[0].options.timeout, 15000)
  await assert.rejects(async () => run({ label: 'x', args: ['orchestration', 'send', '--json'] }))
  assert.equal(calls.length, 1)
})

test('runner failures carry a code and never the output text', async () => {
  const secret = 'SECRET_STDOUT'
  const timeout = await makeRunner((_f, _a, _o, cb) => cb({ killed: true, signal: 'SIGTERM' }, ''))(commands.worktreePs())
  assert.deepEqual({ ok: timeout.ok, code: (timeout).code }, { ok: false, code: 'timeout' })
  const cliError = await makeRunner((_f, _a, _o, cb) => cb({ code: 1 }, JSON.stringify({ ok: false, error: { code: 'runtime_unavailable', message: secret } })))(commands.worktreePs())
  assert.equal((cliError).code, 'runtime_unavailable')
  const garbage = await makeRunner((_f, _a, _o, cb) => cb(null, `not json ${secret}`))(commands.worktreePs())
  assert.equal((garbage).code, 'bad_output')
  const missing = await makeRunner((_f, _a, _o, cb) => cb({ code: 'ENOENT', message: secret }, ''))(commands.worktreePs())
  assert.equal((missing).code, 'ENOENT')
  for (const r of [timeout, cliError, garbage, missing]) assert.ok(!JSON.stringify(r).includes(secret))
})

test('no write-capable orca subcommand appears anywhere in the plugin source', () => {
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name)
      if (entry.isDirectory()) walk(p)
      else if (/\.(js|mjs|html)$/.test(entry.name)) files.push(p)
    }
  }
  walk(new URL('../src', import.meta.url).pathname)
  assert.ok(files.length > 5)
  const forbidden = ["'send'", "'reply'", "'worker-start'", "'worker-stop'", "'terminal'", "'set'", "'automations'", "'dev'", "'install'", "'enable'", "'dispatch'"]
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const word of forbidden) {
      assert.ok(!text.includes(`args: [${word}`) && !new RegExp(`args:\\s*\\[[^\\]]*${word}`).test(text), `${file} has ${word} in an argv`)
    }
    assert.ok(!/\bexec\(|execSync|spawn\(|shell:\s*true/.test(text), `${file} must use execFile without a shell`)
    assert.ok(!/\beval\(|new Function\(/.test(text), `${file} must not eval`)
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(text), `${file} must not write HTML strings`)
  }
})
