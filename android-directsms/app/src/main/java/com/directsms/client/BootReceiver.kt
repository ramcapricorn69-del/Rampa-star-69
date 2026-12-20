package com.directsms.client

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Re-schedules background inbox sync as soon as the phone boots back up
 * or the app package is updated — no need to manually reopen RamChat.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            SyncJobService.schedulePeriodic(context)
            SyncJobService.enqueueImmediateWhenOnline(context)
        }
    }
}
