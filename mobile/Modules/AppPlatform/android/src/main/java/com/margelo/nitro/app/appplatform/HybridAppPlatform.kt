package com.margelo.nitro.app.appplatform

import com.margelo.nitro.core.Callback

class HybridAppPlatform : HybridAppPlatformSpec() {
  override fun getSecureItem(key: String): String? = SecureStore.get(key)

  override fun setSecureItem(key: String, value: String) = SecureStore.set(key, value)

  override fun removeSecureItem(key: String) = SecureStore.remove(key)

  override fun setOpenURLListener(listener: Callback<(url: String) -> Unit>) = AppLinks.setListener(listener)

  companion object : HybridAppPlatformSpec.Companion {
    override fun constructor() = HybridAppPlatform()
  }
}
