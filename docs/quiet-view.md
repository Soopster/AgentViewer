# Quiet view

Quiet is a View Studio preset. Custom views and plugin views can use the same fields. Start from Quiet in **Views → Customise** or enable individual controls on a copy of Full. Set **Layout → View theme** to **global** to use your theme's palette.

**Centered** limits the transcript and keeps the reader-width composer aligned with it. Quiet starts at 736 pixels on Web and 80 prose columns on OpenTUI. **Full width** uses the available pane between sidebars.

| Section | Shared options | Web rendering options |
| --- | --- | --- |
| Layout | View theme, centered welcome | Centered width in pixels, single row header, toolbar icons |
| Rail | Activity sidebar, session cards, card metadata, neutral selection, provider icons, history at bottom, sidebar actions, expand Recent, expand Settled | |
| Tabs | Selected tab, title and style | |
| Messages | Message layout, prompt shape, limit bubble width, attachment labels | |
| Text | Terminal code blocks, internal table rules | System typography, prose size, line spacing |
| Tools | Group successful tools, tight tool spacing, muted successes | Compact tool rows |
| Composer | Compact composer, usage limit banner, dock height and border | Composer corners |
| Panels | Side panel | Review tabs |

Quiet limits long prompts to 75% of the reading area where space permits. Attachment labels replace local image paths in displayed prompts and preserve the source message.

OpenTUI also offers **Layout → Single pane title**, **Composer → Current target label** and **Strip → Brief reader hints**. Quiet keeps split titles and alternate destinations visible.

OpenTUI labels browser-specific options **Web**. The terminal controls fonts and line height. Use Prose columns, Card gap, Tool rows and Dock width to adjust terminal layout. Older saved views with `messageLayout: "quiet"` load as `"bubbles"`.

The activity sidebar keeps the selected session and live work at the top. Recent and Settled can open independently. Quiet defaults to **Rail → Sidebar actions → Hidden**. In OpenTUI, **Sidebar actions** offers New and Sort under Essential, adds Coordinator under All, and removes the row under Hidden. Sort alternates between time and project within groups.

Plugins can supply the same options through `transcriptViews`. This example keeps Quiet's layout with the current theme and the essential footer.

```json
{
  "transcriptViews": [
    {
      "id": "focus",
      "name": "Focus",
      "base": "quiet",
      "overrides": { "blackCanvas": false, "sidebarFooter": "essential" }
    }
  ]
}
```

Web themes can set `--brumby-system-font`, `--brumby-card-radius`, `--brumby-selected-card` and `--brumby-send-fill` in their CSS declarations.

Both renderers recognize usage limits during retries and in the last failed reply. On Web, the usage banner offers timed actions when a reset time is available. Snooze hides the session until reset. With Schedules enabled, Resume at reset creates a one-time continuation in the same session. The scheduler must be running at reset or within the following 15 minutes. Manage or cancel it in Schedules. If the provider already plans to resume, the banner shows that time and omits the scheduling action.
