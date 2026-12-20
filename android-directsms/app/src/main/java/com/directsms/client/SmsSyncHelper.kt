package com.directsms.client

import android.app.role.RoleManager
import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.provider.Telephony
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * Shared delivery helper used by MainActivity, SyncJobService (background/reboot),
 * and DirectSmsMessagingService (FCM push).
 *
 * Guarantees:
 * - No duplicate writes to Telephony.Sms.Inbox (tracks last 200 processed IDs in SharedPreferences).
 * - Undelivered phone_sms / both messages are STILL written even if the phone was powered off >10 min.
 * - RamChat in-app WebView continues enforcing the 10-minute auto-expiration window.
 */
object SmsSyncHelper {
    const val TEN_MINUTES_MS = 10L * 60L * 1000L
    private const val PREFS_SYNC = "directsms_sync_state"
    private const val KEY_WRITTEN_SMS_IDS = "written_sms_ids_csv"
    private const val MAX_TRACKED_IDS = 200

    fun isDefaultSmsApp(context: Context): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = context.getSystemService(RoleManager::class.java)
                roleManager?.isRoleHeld(RoleManager.ROLE_SMS) == true
            } else {
                Telephony.Sms.getDefaultSmsPackage(context) == context.packageName
            }
        } catch (_: Exception) {
            false
        }
    }

    fun parseIsoTimeMs(iso: String): Long? {
        if (iso.isBlank()) return null
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'"
        )
        for (pattern in patterns) {
            try {
                val fmt = SimpleDateFormat(pattern, Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                val parsed = fmt.parse(iso)
                if (parsed != null) return parsed.time
            } catch (_: Exception) {
                // try next pattern
            }
        }
        return null
    }

    private fun readWrittenIds(context: Context): MutableList<String> {
        val raw = context.getSharedPreferences(PREFS_SYNC, Context.MODE_PRIVATE)
            .getString(KEY_WRITTEN_SMS_IDS, "")
            .orEmpty()
        if (raw.isBlank()) return mutableListOf()
        return raw.split(",").map { it.trim() }.filter { it.isNotEmpty() }.toMutableList()
    }

    private fun saveWrittenIds(context: Context, ids: List<String>) {
        val trimmed = if (ids.size > MAX_TRACKED_IDS) ids.takeLast(MAX_TRACKED_IDS) else ids
        context.getSharedPreferences(PREFS_SYNC, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_WRITTEN_SMS_IDS, trimmed.joinToString(","))
            .apply()
    }

    @Synchronized
    fun writeToSystemSmsInbox(
        context: Context,
        messageId: String,
        sender: String,
        body: String
    ): Boolean {
        if (!isDefaultSmsApp(context)) return false
        val tracked = readWrittenIds(context)
        if (messageId.isNotEmpty() && tracked.contains(messageId)) {
            return true
        }
        return try {
            val values = ContentValues().apply {
                put(Telephony.Sms.ADDRESS, sender.ifBlank { "Message" })
                put(Telephony.Sms.BODY, body)
                put(Telephony.Sms.DATE, System.currentTimeMillis())
                put(Telephony.Sms.READ, 0)
                put(Telephony.Sms.TYPE, Telephony.Sms.MESSAGE_TYPE_INBOX)
            }
            val inserted = context.contentResolver.insert(Telephony.Sms.Inbox.CONTENT_URI, values) != null
            if (inserted && messageId.isNotEmpty()) {
                tracked.add(messageId)
                saveWrittenIds(context, tracked)
            }
            inserted
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Pulls inbox from server and delivers pending messages.
     * - When called from background (onRamChatMessage == null), delivers phone_sms / both
     *   straight into Telephony.Sms.Inbox even after a power-off >10 minutes.
     * - When called from MainActivity, also forwards fresh (<10 min) messages to RamChat WebView.
     */
    fun syncPendingInbox(
        context: Context,
        onRamChatMessage: ((id: String, sender: String, body: String, createdAt: String) -> Unit)?
    ): Boolean {
        if (!DirectSmsApi.isConfigured()) return true

        val appCtx = context.applicationContext
        if (DirectSmsApi.getDeviceToken(appCtx) == null) {
            val registered = DirectSmsApi.registerDevice(
                context = appCtx,
                label = "${Build.MANUFACTURER} ${Build.MODEL}".trim(),
                fcmToken = null,
                isDefaultSms = isDefaultSmsApp(appCtx),
                notifEnabled = false
            )
            if (!registered) return false
        }

        val messages = DirectSmsApi.fetchInbox(appCtx)
        val newlyDelivered = mutableListOf<String>()
        val nowMs = System.currentTimeMillis()
        val isDefault = isDefaultSmsApp(appCtx)

        for (i in messages.length() - 1 downTo 0) {
            val obj = messages.optJSONObject(i) ?: continue
            val id = obj.optString("id", "").trim()
            val sender = obj.optString("senderName", "").trim()
            val body = obj.optString("body", "").trim()
            val createdAt = obj.optString("createdAt", "").trim()
            val deliveryTarget = obj.optString("deliveryTarget", "phone_sms")
            val status = obj.optString("status", "pending")
            if (id.isEmpty() || body.isEmpty()) continue

            val toOwnerApp = deliveryTarget == "owner_app" || deliveryTarget == "both"
            val toPhoneSms = deliveryTarget == "phone_sms" || deliveryTarget == "both"
            val isUnacked = status != "delivered" && status != "read"

            // Always deliver undelivered phone_sms / both messages even if older than 10 minutes
            // (covers phone powered off or offline for a long time).
            var wroteSms = false
            var smsWriteFailed = false
            if (toPhoneSms) {
                if (!isDefault) {
                    smsWriteFailed = true
                } else if (isUnacked) {
                    wroteSms = writeToSystemSmsInbox(appCtx, id, sender, body)
                    if (!wroteSms) smsWriteFailed = true
                }
            }

            val createdMs = parseIsoTimeMs(createdAt)
            val isWithinTenMinutes = createdMs == null || (nowMs - createdMs < TEN_MINUTES_MS)

            if (onRamChatMessage != null && isWithinTenMinutes && (toOwnerApp || smsWriteFailed)) {
                onRamChatMessage(id, sender, body, createdAt)
            }

            if (isUnacked) {
                val deliveredInBackground = wroteSms || (onRamChatMessage != null && (toOwnerApp || !toPhoneSms))
                if (deliveredInBackground) {
                    newlyDelivered.add(id)
                }
            }
        }

        if (newlyDelivered.isNotEmpty()) {
            DirectSmsApi.ackMessages(appCtx, newlyDelivered, "delivered")
        }
        return true
    }
}
