import { statSync } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import {
  addSpaceTo,
  addWorkspaceTo,
  closeIn,
  moveIn,
  readSpacesForRoot,
  renameIn,
  setWebValuesIn,
  updateSpacesFile,
  type SpacesState,
} from '@/lib/spaces/state'
import { workspaceCloseWarnings } from '@/lib/spaces/labels'
import { terminalSessions, webStateToValues, webWorkspaceState, type SpacesAction, type WebSpacesSnapshot } from '@/lib/spaces/web'

// Spaces and workspaces, shared with the terminal app (.brumby-data/spaces.json).
// Which one is active stays per app: the Web keeps its own in the browser and never
// writes the file's active ids. A running TUI merges these writes into its own state.

const root = () => process.cwd()

function snapshot(state: SpacesState, warning: string | null): WebSpacesSnapshot {
  return {
    workspacesEnabled: state.workspacesEnabled !== false,
    warning,
    spaces: state.spaces.map((space) => ({
      id: space.id,
      name: space.name,
      cwd: space.cwd,
      workspaces: space.workspaces.map((workspace) => ({
        id: workspace.id,
        name: workspace.name,
        web: webWorkspaceState(workspace.values),
        terminal: terminalSessions(workspace.values),
        closeWarnings: workspaceCloseWarnings(workspace.name, workspace.values),
      })),
    })),
  }
}

const failure = (error: unknown, status = 400) => NextResponse.json({ error: error instanceof Error ? error.message : 'Unknown error' }, { status })

export async function GET() {
  try {
    // The first read makes the file, so every app sees the same ids for the same space.
    const { state } = await updateSpacesFile(root(), () => null)
    return NextResponse.json(snapshot(state, null))
  } catch (error) {
    // An unusable file is shown, never overwritten.
    try {
      const { state, warning } = readSpacesForRoot(root())
      return NextResponse.json(snapshot(state, warning ?? (error instanceof Error ? error.message : null)))
    } catch {
      return failure(error, 500)
    }
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as SpacesAction | null
  if (!body || typeof body !== 'object' || typeof body.action !== 'string') return failure(new Error('a JSON body with an action is required'))
  try {
    const { state, result } = await updateSpacesFile(root(), (state) => {
      switch (body.action) {
        case 'add-space': {
          if (typeof body.cwd !== 'string' || !body.cwd.trim()) throw new Error('Choose an existing project directory')
          const cwd = path.resolve(/* turbopackIgnore: true */ root(), body.cwd.trim().replace(/^~(?=\/|$)/, process.env.HOME ?? '~'))
          let directory = false
          try {
            directory = statSync(cwd).isDirectory()
          } catch {
            /* missing */
          }
          if (!directory) throw new Error('Choose an existing project directory')
          const space = addSpaceTo(state, cwd, typeof body.name === 'string' && body.name.trim() ? body.name : undefined)
          if (!state.activeSpaceId) state.activeSpaceId = space.id
          return { spaceId: space.id, workspaceId: space.workspaces[0]!.id }
        }
        case 'add-workspace': {
          const workspace = addWorkspaceTo(state, String(body.spaceId), typeof body.name === 'string' ? body.name : undefined)
          if (!workspace) throw new Error('That space no longer exists')
          return { spaceId: body.spaceId, workspaceId: workspace.id }
        }
        case 'rename':
          if (typeof body.name !== 'string' || !renameIn(state, String(body.id), body.name)) throw new Error('That space or workspace no longer exists')
          return null
        case 'move':
          if (body.delta !== 1 && body.delta !== -1) throw new Error('delta must be 1 or -1')
          moveIn(state, String(body.id), body.delta)
          return null
        case 'close':
          closeIn(state, String(body.id))
          return null
        case 'set-web':
          if (!body.web || typeof body.web !== 'object') throw new Error('web is required')
          if (!setWebValuesIn(state, String(body.workspaceId), webStateToValues(body.web))) throw new Error('That workspace no longer exists')
          return null
        default:
          throw new Error(`Unknown action: ${(body as { action: string }).action}`)
      }
    })
    return NextResponse.json({ ...snapshot(state, null), result })
  } catch (error) {
    return failure(error)
  }
}
