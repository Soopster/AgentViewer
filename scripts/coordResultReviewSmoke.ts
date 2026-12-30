import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const cwd = mkdtempSync(path.join(tmpdir(), 'coord-result-review-'))
process.chdir(cwd)
const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
git('init', '-q')
git('config', 'user.name', 'Smoke')
git('config', 'user.email', 'smoke@example.test')
writeFileSync('.gitignore', '.brumby-data/\n.brumby-worktrees/\n')
writeFileSync('file.txt', 'before\n')
git('add', '.')
git('commit', '-qm', 'baseline')
const coord = await import('../lib/agentCoordination')
const { createWorktreeTask } = await import('../lib/worktreeTasks')
const { readCoordinatorResultReview: read, integrateCoordinatorResult: integrate } = await import('../lib/coordinatorResultReviewServer')
const { resultVerification, coordinatorResultLines } = await import('../lib/coordinatorResultReview')
const { executeExternalCoordinatorAction: execute } = await import('../lib/agentCoordinationExternal')
const { coordinatorCheckoutRevision } = await import('../lib/coordinatorResultGit')
const sessionId = 'result-review-lead'
await coord.configureInteractiveCoordinator({ sessionId, provider: 'codex', cwd })
const lead = await coord.sessionCoordinatorIdentity(sessionId, 'codex')
try {
  const worktree = await createWorktreeTask(cwd, 'review-result')
  const worker = (await coord.joinExternalProtocolRun({ runId: lead.runId, provider: 'codex', participantName: 'reviewer', cwd: worktree.path })).participant
  const delegated = await coord.createExternalProtocolTask(lead, {
    assignTo: worker.agentId,
    title: 'Change file',
    detail: 'Change and verify file',
    paths: ['**'],
    verifyCommands: ['git diff --check'],
  })
  const taskId = delegated.task!.id
  await coord.reportExternalProtocolProgress(worker, { status: 'working', taskId })
  writeFileSync(path.join(worktree.path, 'file.txt'), 'after\n')
  writeFileSync(path.join(worktree.path, 'new file.txt'), 'untracked\n')
  await coord.publishExternalProtocolFinding(worker, { kind: 'finding', taskId, summary: 'New file is intentional', detail: 'Review both paths.' })
  assert.equal(
    (await coord.completeExternalProtocolTask(worker, { taskId, summary: 'Change ready', filesChanged: ['file.txt'], commandsRun: ['reported-only'] }))
      .accepted,
    true,
  )
  await assert.rejects(execute({ ...worker, action: 'read_result', taskId }), /Only the Coordinator lead/)
  await assert.rejects(
    execute({ ...worker, action: 'integrate_result', taskId, reviewToken: 'anything', requestId: 'teammate-integrate' }),
    /Only the Coordinator lead/,
  )
  const fresh = (await execute({ ...lead, action: 'read_result', taskId, includeDiff: true })) as Awaited<ReturnType<typeof read>>
  assert.equal(fresh.verification, 'current')
  const overview = (await execute({ ...lead, action: 'read_result', taskId })) as Awaited<ReturnType<typeof read>>
  assert.equal(overview.checkout!.diffIncluded, false)
  assert.equal(overview.checkout!.diff, '')
  assert.equal(overview.checkout!.token, fresh.checkout!.token, 'overview and preview share the integration pin')
  let offset = 0
  let untrackedDiff = ''
  for (;;) {
    const page = (await execute({
      ...lead,
      action: 'read_result_diff',
      taskId,
      reviewToken: overview.checkout!.token,
      file: 'new file.txt',
      offset,
      limit: 60,
    })) as { diff: string; hasMore: boolean; nextOffset: number | null }
    assert.ok(page.diff.length <= 60)
    untrackedDiff += page.diff
    if (!page.hasMore) {
      assert.equal(page.nextOffset, null)
      break
    }
    offset = page.nextOffset!
  }
  assert.match(untrackedDiff, /\+untracked/, 'untracked file content is inspectable, not just its filename')
  await assert.rejects(
    execute({ ...lead, action: 'read_result_diff', taskId, reviewToken: overview.checkout!.token, file: '../outside' }),
    /Choose a changed file/,
  )

  assert.deepEqual(fresh.checkout!.files.sort(), ['file.txt', 'new file.txt'])
  assert.match(fresh.checkout!.diff, /after/)
  assert.ok(coordinatorResultLines(fresh).join('\n').includes('New file is intentional'))
  assert.equal(fresh.task.receipt!.verification[0]!.command, 'git diff --check')
  assert.equal(fresh.integrationBlockers.length, 0, fresh.integrationBlockers.join('\n'))
  assert.equal(resultVerification({ ...fresh.task, receipt: undefined }), 'missing')
  assert.equal(resultVerification({ ...fresh.task, receipt: { ...fresh.task.receipt!, verificationRevision: undefined } }, fresh.checkout!.revision), 'unbound')
  assert.equal(
    resultVerification({ ...fresh.task, receipt: { ...fresh.task.receipt!, verification: [{ command: 'false', passed: false }] } }, fresh.checkout!.revision),
    'failed',
  )
  writeFileSync(path.join(worktree.path, 'new file.txt'), 'changed after verification\n')
  const stale = await read(sessionId, 'codex', taskId)
  assert.equal(stale.verification, 'stale', 'untracked content edits invalidate verification')
  await assert.rejects(execute({ ...lead, action: 'read_result_diff', taskId, reviewToken: fresh.checkout!.token }), /changed since review/)

  await assert.rejects(integrate(sessionId, 'codex', taskId, fresh.checkout!.token, 'stale'), /stale/)
  writeFileSync(path.join(worktree.path, 'new file.txt'), 'untracked\n')
  assert.equal(await coordinatorCheckoutRevision(worktree.path), fresh.checkout!.revision)
  writeFileSync('local.txt', 'preserve local changes\n')
  assert.ok((await read(sessionId, 'codex', taskId)).integrationBlockers.some((reason) => reason.includes('target checkout')))
  const { unlinkSync } = await import('node:fs')
  unlinkSync('local.txt')
  // A clean target moving after review must also reject the old token.
  writeFileSync('other.txt', 'target moves\n')
  git('add', 'other.txt')
  git('commit', '-qm', 'target advance')
  await assert.rejects(integrate(sessionId, 'codex', taskId, fresh.checkout!.token, 'target-changed'), /changed since review/)
  await assert.rejects(execute({ ...lead, action: 'read_result_diff', taskId, reviewToken: fresh.checkout!.token }), /changed since review/)

  const ready = await read(sessionId, 'codex', taskId)
  const integrateRequest = { ...lead, action: 'integrate_result', taskId, reviewToken: ready.checkout!.token, requestId: 'integrate-once' }
  const result = (await execute(integrateRequest)) as { staged: boolean }
  assert.equal(result.staged, true)
  assert.match(git('diff', '--cached'), /after/)
  assert.equal(git('log', '-1', '--format=%s'), 'target advance', 'integration does not commit target')
  assert.deepEqual(await execute(integrateRequest), result, 'same request reconciles despite now-dirty target')
  assert.equal(git('diff', '--name-only'), '', 'target has only staged changes')
  const inspectedOperation = (await execute({
    ...lead,
    action: 'inspect_operation',
    toolName: 'coord_integrate_result',
    operationRequestId: 'integrate-once',
  })) as { state: string; hasCachedResult: boolean }
  assert.equal(inspectedOperation.state, 'completed')
  assert.equal(inspectedOperation.hasCachedResult, true)
  // Committed changes are subject to the completed task's original path grants.
  git('commit', '-qm', 'user integrates first result')
  const limitedTree = await createWorktreeTask(cwd, 'limited-result')
  const limitedWorker = (await coord.joinExternalProtocolRun({ runId: lead.runId, provider: 'codex', participantName: 'limited', cwd: limitedTree.path }))
    .participant
  const limitedTask = (
    await coord.createExternalProtocolTask(lead, { assignTo: limitedWorker.agentId, title: 'Scoped edit', detail: 'Only file.txt', paths: ['file.txt'] })
  ).task!
  writeFileSync(path.join(limitedTree.path, 'file.txt'), 'scoped change\n')
  assert.equal((await coord.completeExternalProtocolTask(limitedWorker, { taskId: limitedTask.id, summary: 'Scoped result' })).accepted, true)
  writeFileSync(path.join(limitedTree.path, 'outside.txt'), 'outside granted paths\n')
  execFileSync('git', ['add', '.'], { cwd: limitedTree.path })
  execFileSync('git', ['commit', '-qm', 'late unrelated committed work'], { cwd: limitedTree.path })
  const limitedReview = await read(sessionId, 'codex', limitedTask.id)
  assert.ok(limitedReview.checkout!.files.includes('outside.txt'))
  assert.ok(
    limitedReview.integrationBlockers.some((reason) => reason.includes('outside.txt')),
    'committed out-of-scope paths cannot bypass the merge gate',
  )
  // An external MCP lead need not have a chat-session binding, and inspection
  // must not approve the human run-review gate on its behalf.
  const gatedLead = (
    await coord.createExternalProtocolRun({
      prompt: 'Human review remains required',
      provider: 'codex',
      baseCwd: cwd,
      participantName: 'gated-lead',
      requireReview: true,
    })
  ).participant
  try {
    const gatedTree = await createWorktreeTask(cwd, 'human-reviewed-result')
    const gatedWorker = (
      await coord.joinExternalProtocolRun({ runId: gatedLead.runId, provider: 'codex', participantName: 'gated-worker', cwd: gatedTree.path })
    ).participant
    const gatedTask = (
      await coord.createExternalProtocolTask(gatedLead, {
        assignTo: gatedWorker.agentId,
        title: 'Human-gated result',
        detail: 'Keep the review gate',
        paths: ['file.txt'],
        verifyCommands: ['git diff --check'],
      })
    ).task!
    writeFileSync(path.join(gatedTree.path, 'file.txt'), 'human-gated change\n')
    assert.equal(
      (await coord.completeExternalProtocolTask(gatedWorker, { taskId: gatedTask.id, summary: 'Checks passed; human review remains' })).accepted,
      true,
    )
    const gated = (await execute({ ...gatedLead, action: 'read_result', taskId: gatedTask.id })) as Awaited<ReturnType<typeof read>>
    assert.ok(gated.integrationBlockers.some((reason) => reason.includes('required run review')))
    const sourceBefore = await coordinatorCheckoutRevision(gatedTree.path)
    const targetBefore = await coordinatorCheckoutRevision(cwd)
    await assert.rejects(
      execute({
        ...gatedLead,
        action: 'integrate_result',
        taskId: gatedTask.id,
        reviewToken: gated.checkout!.token,
        requestId: 'human-gate',
        reviewApproved: true,
      }),
      /required run review/,
    )
    assert.equal(await coordinatorCheckoutRevision(gatedTree.path), sourceBefore)
    assert.equal(await coordinatorCheckoutRevision(cwd), targetBefore)
  } finally {
    await coord.stopProtocolRun(gatedLead.runId)
  }
  console.log('Result review: real git files/diff, executed receipt, stale evidence, dirty/moved target guards, staging and exact-request replay passed')
} finally {
  await coord.stopProtocolRun(lead.runId)
}
