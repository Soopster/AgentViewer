# Quiet view

On the web, choose **More actions → View settings → Quiet**. The Width control applies to the transcript and composer together. Centered uses a column up to 736 px. Full width uses the space between the sidebars.

Open **Views → Customise** to change individual settings. Quiet starts with all eight enabled. Full starts with all eight disabled. The same keys work in a plugin's `transcriptViews` overrides.

| Section | Control | Override |
| --- | --- | --- |
| Rail | Activity sidebar | `activitySidebar` |
| Rail | Session cards | `sessionCards` |
| Tools | Group successful tools | `groupActivity` |
| Composer | Compact composer | `compactComposer` |
| Composer | Usage limit banner | `usageBanner` |
| Messages | System typography | `systemTypography` |
| Tabs | Toolbar icons | `iconToolbar` |
| Panels | Review tabs | `reviewTabs` |

```json
{
  "transcriptViews": [
    {
      "id": "focus",
      "name": "Focus",
      "base": "quiet",
      "overrides": { "activitySidebar": false, "groupActivity": false }
    }
  ]
}
```

Web themes can set `--av-system-font`, `--av-card-radius`, `--av-selected-card` and `--av-send-fill` in their CSS declarations. OpenTUI uses its own Quiet layout and width settings. Its editor omits these eight web controls.

The activity sidebar keeps the selected session and live work at the top. Recent holds other sessions without a settled timestamp. Search expands the history sections. Sidebar tools restores the grouped list and filters.

The usage banner offers timed actions when a reset time is available. Snooze hides the session until reset. With Schedules enabled, Resume at reset creates a one-time continuation in the same session. The scheduler must be running at reset or within the following 15 minutes. Manage or cancel it in Schedules. If the provider already plans to resume, the banner shows that time and omits the scheduling action.
