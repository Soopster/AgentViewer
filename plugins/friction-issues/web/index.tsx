'use client'

import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PanelView } from '@/components/shell/sdkPanel'

const FrictionIssues = (props: WebPluginViewProps) => <PanelView {...props} panel="friction-issues" />

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'friction-issues',
  views: { 'friction-issues': FrictionIssues },
}
