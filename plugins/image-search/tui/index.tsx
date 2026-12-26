/** @jsxImportSource @opentui/react */
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { TuiPluginView, TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { PanelView } from '../../../tui/opentui/shell/sdkPanel'

const ImageSearch = (props: TuiPluginViewProps) => <PanelView {...props} panel="image-search" />

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'image-search', views: { 'image-search': ImageSearch } }
