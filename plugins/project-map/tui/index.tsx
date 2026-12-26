/** @jsxImportSource @opentui/react */
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { TuiPluginView, TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { PanelView } from '../../../tui/opentui/shell/sdkPanel'

const ProjectMap = (props: TuiPluginViewProps) => <PanelView {...props} panel="project-map" />

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'project-map', views: { 'project-map': ProjectMap } }
