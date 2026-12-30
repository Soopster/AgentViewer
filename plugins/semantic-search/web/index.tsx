'use client'

import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PanelView } from '@/components/shell/sdkPanel'

const SemanticSearch = (props: WebPluginViewProps) => <PanelView {...props} panel="semantic-search" />

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'semantic-search',
  views: { 'semantic-search': SemanticSearch },
}
