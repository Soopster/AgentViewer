package com.margelo.nitro.app.appplatform

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.margelo.nitro.renderer.AndroidHost
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Secrets encrypted with a key that never leaves the Android Keystore.
 * Follows t3code's T3Platform module (MIT, Copyright (c) 2026 T3 Tools Inc.).
 */
internal object SecureStore {
  private const val PROVIDER = "AndroidKeyStore"
  private const val ALIAS = "com.soopster.brumby.secure-store.v1"
  private const val PREFS = "com.soopster.brumby.secure-store"
  private const val AES_GCM = "AES/GCM/NoPadding"
  private const val IV_BYTES = 12
  private const val TAG_BITS = 128

  private fun prefs() =
    AndroidHost.context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun secretKey(): SecretKey {
    val store = KeyStore.getInstance(PROVIDER).apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
    generator.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return generator.generateKey()
  }

  /** Throws when a stored value cannot be read, so it is never mistaken for "nothing stored". */
  @Synchronized
  fun get(key: String): String? {
    val encoded = prefs().getString(key, null) ?: return null
    val payload = Base64.decode(encoded, Base64.NO_WRAP)
    require(payload.size > IV_BYTES) { "Stored secret is damaged" }
    val cipher = Cipher.getInstance(AES_GCM)
    cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(TAG_BITS, payload.copyOfRange(0, IV_BYTES)))
    return String(cipher.doFinal(payload.copyOfRange(IV_BYTES, payload.size)), Charsets.UTF_8)
  }

  @Synchronized
  fun set(key: String, value: String) {
    val cipher = Cipher.getInstance(AES_GCM)
    cipher.init(Cipher.ENCRYPT_MODE, secretKey())
    val payload = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
    check(prefs().edit().putString(key, Base64.encodeToString(payload, Base64.NO_WRAP)).commit()) { "Could not store the secret" }
  }

  @Synchronized
  fun remove(key: String) {
    check(prefs().edit().remove(key).commit()) { "Could not remove the secret" }
  }
}
