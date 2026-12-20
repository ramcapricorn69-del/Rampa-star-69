package com.directsms.client

import android.annotation.SuppressLint
import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Telephony
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject

/**
 * Minimal standalone single-screen RamChat Activity.
 * - Serves offline ramchat.html via WebViewAssetLoader (no cleartext, no universal file access).
 * - Incoming messages stay hidden until 1-minute hold on the back icon, auto-clearing after 10 minutes.
 * - Background delivery (screen off, swiped away, after power-off/reboot) runs via SyncJobService,
 *   BootReceiver, and optional FCM high-priority data push.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private val mainHandler = Handler(Looper.getMainLooper())
    private val shownMessageIds = mutableSetOf<String>()
    private var isForeground = false
    private var rolePromptInFlight = false
    private var skipNextResumeRolePrompt = false

    companion object {
        private const val REQ_ROLE_SMS = 1002
    }

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (!isForeground) return
            syncInboxFromServer()
            mainHandler.post {
                if (::webView.isInitialized) {
                    webView.evaluateJavascript(
                        "window.clearExpiredRamChat && window.clearExpiredRamChat();",
                        null
                    )
                }
            }
            mainHandler.postDelayed(this, 8_000L)
        }
    }

    inner class RamChatBridge {
        @JavascriptInterface
        fun exitApp() {
            mainHandler.post {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    finishAndRemoveTask()
                } else {
                    finish()
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Ensure background sync survives app swipe, screen off, and phone reboot.
        SyncJobService.schedulePeriodic(applicationContext)
        SyncJobService.enqueueImmediateWhenOnline(applicationContext)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            addJavascriptInterface(RamChatBridge(), "RamChatBridge")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ) = assetLoader.shouldInterceptRequest(request.url)

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    registerAndSync()
                }
            }
        }

        setContentView(webView)
        webView.loadUrl("https://appassets.androidplatform.net/assets/ramchat.html")
    }

    override fun onResume() {
        super.onResume()
        isForeground = true
        mainHandler.removeCallbacks(pollRunnable)
        mainHandler.postDelayed(pollRunnable, 1_500L)

        if (skipNextResumeRolePrompt) {
            skipNextResumeRolePrompt = false
        } else if (!rolePromptInFlight) {
            requestDefaultSmsRoleIfNeeded()
        }
    }

    override fun onPause() {
        super.onPause()
        isForeground = false
        mainHandler.removeCallbacks(pollRunnable)
    }

    @Suppress("OVERRIDE_DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_ROLE_SMS) {
            rolePromptInFlight = false
            skipNextResumeRolePrompt = true
            registerAndSync()
        }
    }

    private fun requestDefaultSmsRoleIfNeeded() {
        if (SmsSyncHelper.isDefaultSmsApp(this)) return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = getSystemService(RoleManager::class.java)
                if (roleManager != null &&
                    roleManager.isRoleAvailable(RoleManager.ROLE_SMS) &&
                    !roleManager.isRoleHeld(RoleManager.ROLE_SMS)
                ) {
                    val intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_SMS)
                    rolePromptInFlight = true
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, REQ_ROLE_SMS)
                }
            } else {
                val intent = Intent(Telephony.Sms.Intents.ACTION_CHANGE_DEFAULT).apply {
                    putExtra(Telephony.Sms.Intents.EXTRA_PACKAGE_NAME, packageName)
                }
                rolePromptInFlight = true
                @Suppress("DEPRECATION")
                startActivityForResult(intent, REQ_ROLE_SMS)
            }
        } catch (_: Exception) {
            rolePromptInFlight = false
        }
    }

    private fun registerAndSync() {
        if (!DirectSmsApi.isConfigured()) return
        try {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                val fcmToken = if (task.isSuccessful) task.result else null
                performRegisterAndSync(fcmToken)
            }
        } catch (_: Exception) {
            // Firebase google-services.json not bundled — proceed with JobScheduler pull sync
            performRegisterAndSync(null)
        }
    }

    private fun performRegisterAndSync(fcmToken: String?) {
        Thread {
            DirectSmsApi.registerDevice(
                context = applicationContext,
                label = "${Build.MANUFACTURER} ${Build.MODEL}".trim(),
                fcmToken = fcmToken,
                isDefaultSms = SmsSyncHelper.isDefaultSmsApp(applicationContext),
                notifEnabled = false
            )
            syncInboxInternal()
        }.start()
    }

    private fun syncInboxFromServer() {
        if (!DirectSmsApi.isConfigured()) return
        Thread { syncInboxInternal() }.start()
    }

    private fun syncInboxInternal() {
        try {
            SmsSyncHelper.syncPendingInbox(applicationContext) { id, sender, body, createdAt ->
                val isNew = synchronized(shownMessageIds) { shownMessageIds.add(id) }
                if (isNew) {
                    pushMessageIntoWebView(id, sender, body, createdAt)
                }
            }
        } catch (_: Exception) {
            // Keep screen quiet on transient network errors
        }
    }

    private fun pushMessageIntoWebView(
        id: String,
        sender: String,
        body: String,
        createdAt: String
    ) {
        val payload = JSONObject().apply {
            put("id", id)
            put("senderName", sender)
            put("body", body)
            if (createdAt.isNotBlank()) put("createdAt", createdAt)
        }.toString()
        mainHandler.post {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.onRamChatIncoming && window.onRamChatIncoming($payload);",
                    null
                )
            }
        }
    }
}
