package com.directsms.client

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context

/**
 * Lightweight zero-dependency background sync using Android's built-in JobScheduler
 * (replaces WorkManager/Room/Coroutines to keep the APK ultra-small).
 *
 * - Runs automatically when internet connects, even if RamChat is swiped away or screen is off.
 * - Survives phone power-off/reboot via setPersisted(true) + BootReceiver.
 */
class SyncJobService : JobService() {

    @Volatile
    private var workerThread: Thread? = null

    override fun onStartJob(params: JobParameters): Boolean {
        workerThread = Thread {
            val ok = try {
                SmsSyncHelper.syncPendingInbox(applicationContext, null)
            } catch (_: Exception) {
                false
            }
            jobFinished(params, !ok)
        }.also { it.start() }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        workerThread?.interrupt()
        workerThread = null
        return true
    }

    companion object {
        private const val JOB_ID_PERIODIC = 4101
        private const val JOB_ID_IMMEDIATE = 4102
        private const val PERIODIC_INTERVAL_MS = 15L * 60L * 1000L

        fun schedulePeriodic(context: Context) {
            try {
                val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
                    ?: return
                val existing = scheduler.allPendingJobs.any { it.id == JOB_ID_PERIODIC }
                if (existing) return

                val component = ComponentName(context.applicationContext, SyncJobService::class.java)
                val job = JobInfo.Builder(JOB_ID_PERIODIC, component)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(PERIODIC_INTERVAL_MS)
                    .setPersisted(true)
                    .build()
                scheduler.schedule(job)
            } catch (_: Exception) {
                // Ignore OEM scheduler restrictions gracefully
            }
        }

        fun enqueueImmediateWhenOnline(context: Context) {
            try {
                val scheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
                    ?: return
                val component = ComponentName(context.applicationContext, SyncJobService::class.java)
                val job = JobInfo.Builder(JOB_ID_IMMEDIATE, component)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .build()
                scheduler.schedule(job)
            } catch (_: Exception) {
                // Ignore OEM scheduler restrictions gracefully
            }
        }
    }
}
