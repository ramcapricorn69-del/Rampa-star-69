package com.directsms.client

import android.app.Service
import android.content.Intent
import android.os.IBinder

/**
 * Required by Android for the app to appear as a selectable Default SMS App (ROLE_SMS).
 */
class RespondViaMessageService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null
}
