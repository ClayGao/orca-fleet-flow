import { ORCA_BIN, TIMEOUT_MS, assertAllowed } from './commands.js'

function spawnCode(error) {
  const e = (error)
  if (e && e.killed) return 'timeout'
  if (e && typeof e.code === 'string' && /^[A-Z_]{2,32}$/.test(e.code)) return e.code
  if (e && typeof e.code === 'number') return `exit_${e.code}`
  if (e && typeof e.signal === 'string') return String(e.signal).slice(0, 16)
  return 'spawn_failed'
}

function cliCode(code) {
  return typeof code === 'string' && /^[a-z0-9_.-]{1,48}$/i.test(code) ? code : 'cli_error'
}

export function makeRunner(execFile, now = () => Date.now()) {
  return function run(command) {
    assertAllowed(command.args)
    const started = now()
    return new Promise((resolve) => {
      try {
        execFile(
          ORCA_BIN,
          [...command.args],
          { timeout: TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024, windowsHide: true, shell: false },
          (error, stdout) => {
            const ms = now() - started
            let parsed = null
            try {
              parsed = typeof stdout === 'string' && stdout.length > 0 ? JSON.parse(stdout) : null
            } catch {
              parsed = null
            }
            if (parsed && parsed.ok === true && parsed.result && typeof parsed.result === 'object') {
              resolve({ ok: true, result: parsed.result, ms })
            } else if (parsed && parsed.ok === false) {
              resolve({ ok: false, code: cliCode(parsed.error && parsed.error.code), ms })
            } else if (error) {
              resolve({ ok: false, code: spawnCode(error), ms })
            } else {
              resolve({ ok: false, code: 'bad_output', ms })
            }
          }
        )
      } catch (error) {
        resolve({ ok: false, code: spawnCode(error), ms: now() - started })
      }
    })
  }
}
