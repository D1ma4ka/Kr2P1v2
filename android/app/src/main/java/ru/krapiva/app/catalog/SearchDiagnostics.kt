package ru.krapiva.app.catalog

import android.os.SystemClock
import android.util.Log
import okhttp3.Call
import okhttp3.Connection
import okhttp3.EventListener
import okhttp3.Response
import ru.krapiva.app.BuildConfig
import java.net.InetSocketAddress
import java.net.Proxy

internal const val SEARCH_LOG_TAG = "KP132Search"

internal fun markSearch(phase: String) {
    if (BuildConfig.DEBUG && Log.isLoggable(SEARCH_LOG_TAG, Log.DEBUG)) {
        Log.d(SEARCH_LOG_TAG, "$phase elapsed_ms=${SystemClock.elapsedRealtime()}")
    }
}

internal fun searchNetworkDiagnostics(call: Call): EventListener {
    val url = call.request().url
    if (!BuildConfig.DEBUG || !Log.isLoggable(SEARCH_LOG_TAG, Log.DEBUG) ||
        url.encodedPath != "/v1/positions" || url.query == null) return EventListener.NONE
    return object : EventListener() {
        override fun callStart(call: Call) = markSearch("network_call_start")
        override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) =
            markSearch("network_connect_start")
        override fun connectionAcquired(call: Call, connection: Connection) = markSearch("network_connected")
        override fun responseHeadersEnd(call: Call, response: Response) = markSearch("network_headers")
        override fun responseBodyEnd(call: Call, byteCount: Long) = markSearch("network_body")
    }
}
