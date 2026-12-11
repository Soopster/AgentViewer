'use client'

import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PanelView } from '@/components/shell/sdkPanel'

const ChatImport = (props: WebPluginViewProps) => <PanelView {...props} panel="chat-import" />

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'chat-import', views: { 'chat-import': ChatImport } }
