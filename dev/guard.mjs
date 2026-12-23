const READS = ['worktree ps', 'bot list', 'bot chats', 'bot item list', 'bot item show', 'orchestration worker-show', 'orchestration inbox', 'orchestration run-list', 'orchestration run-show', 'agent read']

export function readOnly(spawn) {
  const recorded = []
  const isRead = (args) => READS.some((words) => words.split(' ').every((word, i) => args[i] === word))
  function execFile(file, args, options, done) {
    if (isRead(args)) return spawn(file, args, options, done)
    recorded.push([...args])
    const sent = args[0] === 'agent' && args[1] === 'send'
    const answer = sent ? { ok: true, result: { status: 'accepted', receipt: { delivery: 'preview' } } } : { ok: false, error: { code: 'preview_only' } }
    setTimeout(() => done(sent ? null : { code: 1 }, JSON.stringify(answer), ''), 400)
    return undefined
  }
  return { execFile, recorded }
}
