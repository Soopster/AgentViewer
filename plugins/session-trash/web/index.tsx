'use client'

import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PanelView } from '@/components/shell/sdkPanel'

const SessionTrash = (props: WebPluginViewProps) => <PanelView {...props} panel="session-trash" />

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'session-trash', views: { 'session-trash': SessionTrash } }
