package com.directsms.client

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Required by Android for the app to appear as a selectable Default SMS App (ROLE_SMS).
 */
class MmsDeliverReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        // Required MMS WAP push receiver for ROLE_SMS eligibility.
    }
}
