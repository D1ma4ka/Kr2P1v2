package ru.krapiva.app.catalog

import android.os.SystemClock
import android.util.Log
import ru.krapiva.app.BuildConfig

internal const val SEARCH_LOG_TAG = "KP132Search"

internal fun markSearch(phase: String) {
    if (BuildConfig.DEBUG && Log.isLoggable(SEARCH_LOG_TAG, Log.DEBUG)) {
        Log.d(SEARCH_LOG_TAG, "$phase elapsed_ms=${SystemClock.elapsedRealtime()}")
    }
}
