package ru.krapiva.app

import android.os.Looper
import android.os.SystemClock
import android.util.Log
import org.junit.rules.TestWatcher
import org.junit.runner.Description
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** Only in instrumentation. Two bounded samples per stalled step, no locals or exception text. */
class ProgressTrace : TestWatcher() {
    private val started = SystemClock.elapsedRealtime()
    private val sampler = ScheduledThreadPoolExecutor(1) { task ->
        Thread(task, "KrapivaTestProbe").apply { isDaemon = true }
    }.apply { removeOnCancelPolicy = true }
    private var samples = emptyList<java.util.concurrent.ScheduledFuture<*>>()

    fun mark(step: String) {
        samples.forEach { it.cancel(false) }
        val runner = Thread.currentThread()
        Log.i("KPAccount", "stage=$step ms=${SystemClock.elapsedRealtime() - started}")
        samples = listOf(15L, 30L).map { delay ->
            sampler.schedule({
                for ((role, thread) in listOf("main" to Looper.getMainLooper().thread, "runner" to runner)) {
                    val frames = thread.stackTrace.take(32).filter {
                        it.className.startsWith("ru.krapiva.app.") || it.className.startsWith("androidx.") ||
                            it.className.startsWith("android.") || it.className.startsWith("java.") ||
                            it.className.startsWith("kotlinx.")
                    }.let { trace -> (trace.take(5) + trace.filter { it.className.startsWith("ru.krapiva.app.") }.take(2)).distinct() }
                    for (frame in frames) {
                        Log.i("KPAccount", "sample=$step delay=$delay thread=$role " +
                            "at=${frame.className}.${frame.methodName}:${frame.lineNumber}")
                    }
                }
            }, delay, TimeUnit.SECONDS)
        }
    }

    override fun finished(description: Description) {
        sampler.shutdownNow()
    }
}
