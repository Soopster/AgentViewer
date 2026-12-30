'use client'
import { useEffect, type ComponentType } from 'react'
import { PLUGIN_API_VERSION } from '@/lib/plugins/types'
import type { ComposerAccessoryProps, PluginComposerModule } from '@/lib/plugins/composer'
import { webCompound } from '@/components/shell/compoundService'
import { useCompoundStrip } from '../strip'
import './styles.css'

function CompoundStrip(props: ComposerAccessoryProps) {
  const strip = useCompoundStrip(webCompound, props)
  const rows = !strip ? 0 : strip.skills.length ? 2 : 1
  useEffect(() => props.report({ rows }), [props.report, rows])
  if (!strip) return null
  return (
    <div className="brumby-ce-strip" data-warn={strip.warn || undefined}>
      {strip.skills.length ? (
        <div>
          {strip.skills.map((item) => (
            <button key={item.name} type="button" onClick={item.run}>
              /{item.name}
            </button>
          ))}
        </div>
      ) : null}
      <div>
        <span title={strip.text}>{strip.text}</span>
        {strip.actions.map((action) => (
          <button key={action.id} type="button" disabled={props.disabled && action.id === 'approve'} onClick={action.run}>
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export const composer: PluginComposerModule<ComponentType<ComposerAccessoryProps>> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'compound-engineering',
  accessories: { 'compound-strip': CompoundStrip },
}
