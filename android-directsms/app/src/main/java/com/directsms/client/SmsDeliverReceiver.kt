package com.directsms.client

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Required by Android for the app to appear as a selectable Default SMS App (ROLE_SMS).
 */
class SmsDeliverReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // Incoming carrier SMS handling when the user chooses RamChat as Default SMS app.
    }
}
