package com.margelo.nitro.app.appplatform

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget

/** Links the activity received, held until JavaScript listens so the one that launched the app is not lost. */
object AppLinks {
  private val pending = mutableListOf<String>()
  private var listener: Callback<(url: String) -> Unit>? = null

  fun open(url: String) {
    val current = synchronized(this) {
      if (listener == null) pending.add(url)
      listener
    }
    current?.callAndForget(url)
  }

  internal fun setListener(next: Callback<(url: String) -> Unit>) {
    val held = synchronized(this) {
      listener = next
      pending.toList().also { pending.clear() }
    }
    for (url in held) next.callAndForget(url)
  }
}
