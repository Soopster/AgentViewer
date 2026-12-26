/** @jsxImportSource @opentui/react */
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { TuiPluginView, TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { PanelView } from '../../../tui/opentui/shell/sdkPanel'

const About = (props: TuiPluginViewProps) => <PanelView {...props} panel="about" />

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'about', views: { about: About } }
