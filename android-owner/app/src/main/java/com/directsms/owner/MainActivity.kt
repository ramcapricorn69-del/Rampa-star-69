package com.directsms.owner

import android.annotation.SuppressLint
import android.app.Activity
import android.net.Uri
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * Tiny standalone wrapper for the hosted DirectSMS Owner Console.
 * Requires only android.permission.INTERNET and restricts navigation to the configured host.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val ownerUrl = BuildConfig.OWNER_APP_URL
        val allowedHost = try {
            Uri.parse(ownerUrl).host?.lowercase().orEmpty()
        } catch (_: Exception) {
            ""
        }

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val uri = request.url
                    val isHttps = uri.scheme.equals("https", ignoreCase = true)
                    val sameHost = allowedHost.isNotEmpty() &&
                        uri.host?.lowercase() == allowedHost
                    return !(isHttps && sameHost)
                }
            }
        }

        setContentView(webView)
        webView.loadUrl(ownerUrl)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
