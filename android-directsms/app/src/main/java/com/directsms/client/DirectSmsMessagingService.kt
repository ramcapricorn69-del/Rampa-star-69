package com.directsms.client

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Receives high-priority silent one-way messages from the Owner Hub via FCM HTTP v1.
 * Works even when RamChat is swiped away from recents or the screen is off.
 * Notification posting (POST_NOTIFICATIONS) has been intentionally removed.
 */
class DirectSmsMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Thread {
            DirectSmsApi.registerDevice(
                context = applicationContext,
                label = "",
                fcmToken = token,
                isDefaultSms = SmsSyncHelper.isDefaultSmsApp(applicationContext),
                notifEnabled = false
            )
        }.start()
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        val data = remoteMessage.data
        val msgType = data["type"]
        if (msgType == "directsms_sync") {
            Thread {
                try {
                    SmsSyncHelper.syncPendingInbox(applicationContext, null)
                } catch (_: Exception) {
                    SyncJobService.enqueueImmediateWhenOnline(applicationContext)
                }
            }.start()
            return
        }
        if (msgType != "directsms_message") return

        val messageId = data["messageId"]?.trim().orEmpty()
        val senderName = data["senderName"]?.trim().orEmpty().ifBlank { "RamChat" }
        val body = data["body"]?.trim().orEmpty()
        if (messageId.isEmpty() || body.isEmpty()) return

        val deliveryTarget = when (data["deliveryTarget"]) {
            "phone_sms", "both", "owner_app" -> data["deliveryTarget"]!!
            else -> "phone_sms"
        }

        val deliverToPhoneSms = deliveryTarget == "phone_sms" || deliveryTarget == "both"
        var wroteToSms = false
        if (deliverToPhoneSms && SmsSyncHelper.isDefaultSmsApp(applicationContext)) {
            wroteToSms = SmsSyncHelper.writeToSystemSmsInbox(
                applicationContext,
                messageId,
                senderName,
                body
            )
        }

        // Ack immediately only when written to system SMS inbox (or owner_app-only target)
        // so undelivered phone_sms messages stay pending until ROLE_SMS is held.
        if (wroteToSms || !deliverToPhoneSms) {
            Thread {
                DirectSmsApi.ackMessages(applicationContext, listOf(messageId), "delivered")
            }.start()
        }
    }
}
