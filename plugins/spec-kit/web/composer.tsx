'use client'
import { useEffect, type ComponentType } from 'react'
import { PLUGIN_API_VERSION } from '@/lib/plugins/types'
import type { ComposerAccessoryProps, PluginComposerModule } from '@/lib/plugins/composer'
import { webSpecKit } from '@/components/shell/specKitService'
import { useSpecKitStrip } from '../strip'
import './styles.css'

function SpecKitStrip(props: ComposerAccessoryProps) {
  const strip = useSpecKitStrip(webSpecKit, props)
  const rows = !strip ? 0 : strip.stages.length ? 2 : 1
  useEffect(() => props.report({ rows }), [props.report, rows])
  if (!strip) return null
  return (
    <div className="brumby-speckit-strip" data-warn={strip.warn || undefined}>
      {strip.stages.length ? (
        <div>
          {strip.stages.map((item) => (
            <button key={item.stage} type="button" onClick={item.run}>
              /{item.stage}
            </button>
          ))}
        </div>
      ) : null}
      <div>
        <span title={strip.text}>{strip.text}</span>
        {strip.actions.map((action) => (
          <button key={action.id} type="button" disabled={props.disabled && (action.id === 'send' || action.id === 'approve')} onClick={action.run}>
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export const composer: PluginComposerModule<ComponentType<ComposerAccessoryProps>> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'spec-kit',
  accessories: { 'spec-kit-strip': SpecKitStrip },
}
