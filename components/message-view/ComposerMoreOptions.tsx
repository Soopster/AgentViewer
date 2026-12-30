'use client'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

// The composer's rarely used settings. One that is switched on also shows as a
// chip beside the button, so nothing that affects the next send is hidden.
export function ComposerMoreOptions({
  claude,
  taskBudgetTokens,
  setTaskBudgetTokens,
  enableWorkflow,
  setEnableWorkflow,
  fastMode,
  setFastMode,
  fastAvailable,
  rollbackCount,
  rollbackTurns,
  setRollbackTurns,
  onRollbackPreview,
  rollbackBusy,
  previewing,
}: {
  claude: boolean
  taskBudgetTokens: number | null
  setTaskBudgetTokens: (tokens: number | null) => void
  enableWorkflow: boolean
  setEnableWorkflow: (enabled: boolean) => void
  fastMode: boolean
  setFastMode: (enabled: boolean) => void
  /** Undefined: this provider has none. Null: not known for this model yet. */
  fastAvailable: boolean | null | undefined
  rollbackCount: number
  rollbackTurns: number
  setRollbackTurns: (turns: number) => void
  onRollbackPreview: () => void
  rollbackBusy: boolean
  previewing: boolean
}) {
  const hasFast = fastAvailable !== undefined
  if (!claude && !hasFast && rollbackCount === 0) return null
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '0 0 auto' }}>
      {claude && taskBudgetTokens !== null && (
        <button
          type="button"
          className="brumby-web-composer-option-chip brumby-hover-control"
          onClick={() => setTaskBudgetTokens(null)}
          title="Remove the token budget"
        >
          Budget {taskBudgetTokens.toLocaleString()} ×
        </button>
      )}
      {claude && enableWorkflow && (
        <button
          type="button"
          className="brumby-web-composer-option-chip brumby-hover-control"
          onClick={() => setEnableWorkflow(false)}
          title="Turn Workflow off"
        >
          Workflow ×
        </button>
      )}
      {hasFast && fastMode && (
        <button
          type="button"
          className="brumby-web-composer-option-chip brumby-hover-control"
          onClick={() => setFastMode(false)}
          title={fastAvailable === false ? 'This model has no fast mode, so turns run at standard speed. Click to turn it off.' : 'Turn fast mode off'}
        >
          Fast{fastAvailable === false ? ' (not on this model)' : ''} ×
        </button>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="brumby-web-composer-more-trigger brumby-hover-control" aria-label="More options" title="More options">
            ⋯
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" side="top" className="brumby-web-composer-more w-72">
          {claude && (
            <>
              <label title="The model paces itself toward this cap. Leave blank for no budget.">
                <span>Token budget</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1000}
                  placeholder="None"
                  value={taskBudgetTokens ?? ''}
                  onChange={(event) => {
                    const parsed = Number(event.target.value.trim())
                    setTaskBudgetTokens(Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null)
                  }}
                />
              </label>
              <label title="Opt this turn into the Workflow tool: Claude can orchestrate multiple subagents with a generated script. Requires plan support.">
                <span>Workflow</span>
                <input type="checkbox" checked={enableWorkflow} onChange={(event) => setEnableWorkflow(event.target.checked)} />
              </label>
            </>
          )}
          {hasFast && (
            <label
              title={
                fastAvailable === false
                  ? 'The selected model has no fast mode'
                  : 'The same model, served faster. It uses more of your plan or costs more per token.'
              }
            >
              <span>Fast mode</span>
              <input
                type="checkbox"
                checked={fastMode}
                disabled={fastAvailable === false && !fastMode}
                onChange={(event) => setFastMode(event.target.checked)}
              />
            </label>
          )}
          {rollbackCount > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <select aria-label="Turns to roll back" value={rollbackTurns} onChange={(event) => setRollbackTurns(Number(event.target.value))}>
                {Array.from({ length: Math.min(10, rollbackCount) }, (_, index) => index + 1).map((value) => (
                  <option key={value} value={value}>
                    {value} turn{value === 1 ? '' : 's'}
                  </option>
                ))}
              </select>
              <button type="button" onClick={onRollbackPreview} disabled={rollbackBusy}>
                {previewing ? 'Previewing…' : 'Roll back'}
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
