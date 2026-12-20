package com.directsms.client

import android.content.Context
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.UUID

/**
 * Clean REST client for DirectSMS Hub.
 * Identifies each device uniquely via UUIDv4 + server-issued deviceToken + FCM token
 * (no IMEI or READ_PHONE_STATE required).
 */
object DirectSmsApi {
    // Injected at build time by Gradle (-PDIRECTSMS_BASE_URL=...) or GitHub Actions variable RAMCHAT_API_BASE_URL
    val BASE_URL: String = BuildConfig.DIRECTSMS_BASE_URL.trim().trimEnd('/')

    fun isConfigured(): Boolean {
        return BASE_URL.startsWith("https://") && !BASE_URL.contains("example.com")
    }

    private const val PREFS_NAME = "directsms_identity"
    private const val KEY_DEVICE_ID = "device_id_uuid"
    private const val KEY_DEVICE_TOKEN = "device_token_secret"

    fun getOrCreateDeviceId(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = prefs.getString(KEY_DEVICE_ID, null)?.trim()
        if (!existing.isNullOrEmpty()) return existing
        val generated = "dev_" + UUID.randomUUID().toString().replace("-", "")
        prefs.edit().putString(KEY_DEVICE_ID, generated).apply()
        return generated
    }

    fun getDeviceToken(context: Context): String? {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_DEVICE_TOKEN, null)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
    }

    private fun saveDeviceToken(context: Context, token: String) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_DEVICE_TOKEN, token)
            .apply()
    }

    fun registerDevice(
        context: Context,
        label: String,
        fcmToken: String?,
        isDefaultSms: Boolean,
        notifEnabled: Boolean
    ): Boolean {
        val deviceId = getOrCreateDeviceId(context)
        val existingToken = getDeviceToken(context)
        val payload = JSONObject().apply {
            put("deviceId", deviceId)
            put("label", label.ifBlank { "${Build.MANUFACTURER} ${Build.MODEL}" })
            put("model", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            put("androidVersion", "Android ${Build.VERSION.RELEASE}")
            if (!fcmToken.isNullOrBlank()) put("fcmToken", fcmToken)
            put("isDefaultSms", isDefaultSms)
            put("notifEnabled", notifEnabled)
        }

        val conn = (URL("$BASE_URL/api/directsms/device/register").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 8000
            readTimeout = 8000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("x-device-id", deviceId)
            if (existingToken != null) {
                setRequestProperty("x-device-token", existingToken)
            }
        }
        return try {
            conn.outputStream.use { os ->
                os.write(payload.toString().toByteArray(StandardCharsets.UTF_8))
            }
            if (conn.responseCode in 200..299) {
                val body = BufferedReader(InputStreamReader(conn.inputStream, StandardCharsets.UTF_8)).use { it.readText() }
                val json = JSONObject(body)
                val issued = json.optString("deviceToken", "").trim()
                if (issued.isNotEmpty()) saveDeviceToken(context, issued)
                true
            } else {
                false
            }
        } finally {
            conn.disconnect()
        }
    }

    fun fetchInbox(context: Context): JSONArray {
        val deviceId = getOrCreateDeviceId(context)
        val token = getDeviceToken(context) ?: return JSONArray()
        val conn = (URL("$BASE_URL/api/directsms/device/inbox").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 8000
            setRequestProperty("x-device-id", deviceId)
            setRequestProperty("x-device-token", token)
        }
        return try {
            if (conn.responseCode in 200..299) {
                val body = BufferedReader(InputStreamReader(conn.inputStream, StandardCharsets.UTF_8)).use { it.readText() }
                JSONObject(body).optJSONArray("messages") ?: JSONArray()
            } else {
                JSONArray()
            }
        } finally {
            conn.disconnect()
        }
    }

    fun ackMessages(context: Context, messageIds: List<String>, status: String = "delivered"): Boolean {
        if (messageIds.isEmpty()) return true
        val deviceId = getOrCreateDeviceId(context)
        val token = getDeviceToken(context) ?: return false
        val payload = JSONObject().apply {
            put("messageIds", JSONArray(messageIds))
            put("status", if (status == "read") "read" else "delivered")
        }
        val conn = (URL("$BASE_URL/api/directsms/device/ack").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 8000
            readTimeout = 8000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("x-device-id", deviceId)
            setRequestProperty("x-device-token", token)
        }
        return try {
            conn.outputStream.use { os ->
                os.write(payload.toString().toByteArray(StandardCharsets.UTF_8))
            }
            conn.responseCode in 200..299
        } finally {
            conn.disconnect()
        }
    }
}
