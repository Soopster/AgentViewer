// The model picker's own state. The root knows whether it is open.
import type { SelectOption } from '@opentui/core'
import type { Session } from '../../../lib/types'
import type { Cell } from '../cell'
import { effortPickerOptions, filterModelPickerOptions } from './pickers'
import type { ModelPickerFocus, ModelPickerOption } from './types'

export type ModelPickerState = {
  readonly target: Session | null
  readonly focus: ModelPickerFocus
  readonly models: ModelPickerOption[]
  readonly permissions: SelectOption[]
  readonly query: string
  readonly modelIndex: number
  readonly effortIndex: number
  readonly permissionIndex: number
  readonly loading: boolean
  readonly error: string | null
}
export type ModelPickerCell = Cell<ModelPickerState>

export const EMPTY_MODEL_PICKER: ModelPickerState = {
  target: null,
  focus: 'model',
  models: [],
  permissions: [],
  query: '',
  modelIndex: 0,
  effortIndex: 0,
  permissionIndex: 0,
  loading: false,
  error: null,
}

/** What the picker offers for its state: the models left by the search, and the highlighted one's effort levels. */
export function modelPickerChoices({ target, models, query, modelIndex }: ModelPickerState) {
  const filtered = filterModelPickerOptions(models, query)
  const model = filtered[modelIndex] as ModelPickerOption | undefined
  return { filtered, model, efforts: effortPickerOptions(target?.provider, model) }
}
