package com.soopster.brumby

import android.content.Intent
import android.os.Bundle
import com.margelo.nitro.app.appplatform.AppLinks
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // A recreated activity still holds the link it was launched with; a pairing link works once.
    if (savedInstanceState == null) openLink(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    openLink(intent)
  }

  private fun openLink(intent: Intent?) {
    if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    if (intent.action == Intent.ACTION_VIEW) intent.dataString?.let(AppLinks::open)
  }
}
