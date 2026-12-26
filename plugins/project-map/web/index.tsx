'use client'

import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PanelView } from '@/components/shell/sdkPanel'

const ProjectMap = (props: WebPluginViewProps) => <PanelView {...props} panel="project-map" />

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'project-map', views: { 'project-map': ProjectMap } }
