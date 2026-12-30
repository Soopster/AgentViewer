'use client'
import type { WebPluginView, WebPluginViewProps } from '../../../components/shell/pluginTypes'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import { summary, useRuns } from '../useRuns'

function ModelRuns(props: WebPluginViewProps) {
  return <Workspace key={props.services.repository!.cwd} {...props} />
}

function Workspace({ services, close, placement, instanceId }: WebPluginViewProps) {
  const cwd = services.repository!.cwd
  const s = useRuns(cwd, services['model-runs']!, services['session-navigation'])
  const { board, run, item, choices, busy } = s
  const control = 'min-w-0 rounded-md border bg-transparent px-2 py-1.5 text-sm'
  const button = control + ' cursor-pointer hover:bg-muted disabled:opacity-50 disabled:cursor-default'
  const primary = 'rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50 cursor-pointer'
  const overlay = placement === 'overlay'
  return (
    <div
      className={overlay ? 'fixed inset-0 z-50 grid place-items-center bg-black/40' : 'h-full'}
      onKeyDown={(e) => {
        if (e.key === 'Escape') s.armed ? s.arm(false) : close()
      }}
    >
      <section
        aria-label="Multi-model runs"
        role="dialog"
        className={
          'flex flex-col gap-3 overflow-auto rounded-lg border bg-background p-4 text-foreground ' +
          (overlay ? 'max-h-[90vh] w-[min(95vw,850px)] shadow-xl' : 'h-full')
        }
      >
        <header className="flex flex-wrap items-center gap-2">
          <strong className="mr-auto">Multi-model runs</strong>
          <select aria-label="Run history" disabled={busy} className={control + ' max-w-[50%]'} value={s.id} onChange={(e) => s.select(e.target.value)}>
            <option value="">New comparison</option>
            {board.runs.map((r) => (
              <option key={r.id} value={r.id}>
                {new Date(r.started).toLocaleString()} · {r.prompt.slice(0, 64)}
              </option>
            ))}
          </select>
          {run && (
            <button className={button} disabled={busy} onClick={() => s.select('')}>
              New
            </button>
          )}
          {overlay && (
            <button className={button} onClick={close}>
              Close
            </button>
          )}
        </header>
        <div className="break-all font-mono text-xs text-muted-foreground">{run ? run.root + ' · ' + run.branch + ' @ ' + run.base.slice(0, 8) : cwd}</div>
        {!run || !item ? (
          <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3">
            <textarea
              className={control + ' min-h-28 w-full'}
              aria-label="Shared prompt"
              placeholder="What should each model implement and test?"
              value={s.prompt}
              onChange={(e) => s.setPrompt(e.target.value)}
            />
            {choices.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">{i + 1}</span>
                <select
                  className={control + ' flex-1 basis-36'}
                  value={c.account}
                  aria-label={'Account ' + (i + 1)}
                  onChange={(e) => s.change(i, { account: e.target.value, model: '' })}
                >
                  {board.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label} · {a.id}
                    </option>
                  ))}
                </select>
                <input
                  className={control + ' flex-1 basis-40'}
                  aria-label={'Model ' + (i + 1)}
                  list={instanceId + i}
                  placeholder="Default or model ID"
                  value={c.model}
                  onChange={(e) => s.change(i, { ...c, model: e.target.value })}
                />
                <datalist id={instanceId + i}>
                  {s.models[c.account]?.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
                {s.models[c.account] ? (
                  <select
                    className={control + ' max-w-36'}
                    aria-label={'Choose model ' + (i + 1)}
                    value=""
                    onChange={(e) => s.change(i, { ...c, model: e.target.value })}
                  >
                    <option value="">Choose…</option>
                    {s.models[c.account].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                ) : (
                  <button className={button} onClick={() => void s.discover(c.account)}>
                    List models
                  </button>
                )}
                {choices.length > 2 && (
                  <button className={button} onClick={() => s.setChoices(choices.filter((_, n) => n !== i))}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            <p className="text-sm text-muted-foreground">
              Each account receives the same prompt in a separate worktree from HEAD. Uncommitted changes stay here. Each turn uses provider quota.
            </p>
            <div className="flex justify-between gap-2">
              <button className={button} disabled={choices.length >= 4} onClick={s.add}>
                + Add model
              </button>
              <button className={primary} disabled={!s.prompt.trim() || choices.length < 2} onClick={() => void s.start()}>
                Run {choices.length} models
              </button>
            </div>
          </fieldset>
        ) : (
          <>
            <p className="max-h-28 shrink-0 overflow-auto whitespace-pre-wrap break-words text-sm">{run.prompt}</p>
            <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))' }}>
              {run.candidates.map((c, i) => (
                <button
                  key={i}
                  className={button + ' text-left ' + (i === s.index ? 'border-primary bg-muted' : '')}
                  aria-pressed={i === s.index}
                  onClick={() => s.select(run.id, i)}
                >
                  <strong className="block break-all">{c.model || 'Account default'}</strong>
                  {c.account}
                  <span className="block text-xs">
                    {summary(c, run.started)}
                    {run.staged === i && ' · staged'}
                  </span>
                </button>
              ))}
            </div>
            <p className="break-all font-mono text-xs">{item.path ?? 'Creating worktree…'}</p>
            {item.error && (
              <p role="alert" className="text-sm text-red-500">
                {item.error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {s.open && (
                <button
                  className={button}
                  onClick={() => {
                    s.open?.()
                    close()
                  }}
                >
                  Open session
                </button>
              )}
              <button className={button} disabled={busy || !item.finished || !item.path} onClick={() => void s.inspect()}>
                Review diff
              </button>
              {s.canStage && (
                <button className={primary} disabled={busy} onClick={s.stage}>
                  {s.armed ? 'Confirm stage on ' + run.branch : 'Stage this result'}
                </button>
              )}
              {s.armed && (
                <button className={button} onClick={() => s.arm(false)}>
                  Cancel
                </button>
              )}
            </div>
            {run.staged != null && <p role="status">Result {run.staged + 1} staged for review. All worktrees retained.</p>}
            {s.review ? (
              <pre className="min-h-32 overflow-auto rounded-md border p-3 text-xs">{s.review.diff || 'No changes'}</pre>
            ) : (
              item.answer && <p className="overflow-auto whitespace-pre-wrap text-sm">{item.answer}</p>
            )}
          </>
        )}
        {busy && <span role="status">Working…</span>}
        {s.error && (
          <p role="alert" className="text-sm text-red-500">
            {s.error}
          </p>
        )}
      </section>
    </div>
  )
}
export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'model-runs', views: { 'model-runs': ModelRuns } }
