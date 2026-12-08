package ru.krapiva.app.catalog

import android.os.SystemClock
import android.util.Log
import okhttp3.Call
import okhttp3.Connection
import okhttp3.EventListener
import okhttp3.Handshake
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
        private var connectedDuringCall = false

        override fun callStart(call: Call) = markSearch("network_call_start")
        override fun dnsStart(call: Call, domainName: String) = markSearch("network_dns_start")
        override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) {
            connectedDuringCall = true
            markSearch("network_connect_start")
        }
        override fun secureConnectStart(call: Call) = markSearch("network_tls_start")
        override fun secureConnectEnd(call: Call, handshake: Handshake?) = markSearch("network_tls_end")
        override fun connectionAcquired(call: Call, connection: Connection) =
            markSearch("network_connected new_connection=$connectedDuringCall")
        override fun requestHeadersEnd(call: Call, request: okhttp3.Request) = markSearch("network_request_headers_sent")
        override fun responseHeadersEnd(call: Call, response: Response) = markSearch("network_headers")
        override fun responseBodyEnd(call: Call, byteCount: Long) = markSearch("network_body")
    }
}
