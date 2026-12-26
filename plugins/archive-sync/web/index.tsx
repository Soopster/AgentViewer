'use client'

import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PanelView } from '@/components/shell/sdkPanel'

const ArchiveSync = (props: WebPluginViewProps) => <PanelView {...props} panel="archive-sync" />

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'archive-sync', views: { 'archive-sync': ArchiveSync } }
