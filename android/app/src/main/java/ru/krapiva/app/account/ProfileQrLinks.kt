package ru.krapiva.app.account

import java.net.URI
import java.net.URISyntaxException

internal class ProfileQrLinks(private val httpsHost: String) {
    private val identifier = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

    fun link(id: String): String {
        require(identifier.matches(id))
        return if (httpsHost.isEmpty()) "krapiva://profiles/$id" else "https://$httpsHost/profiles/$id"
    }

    fun target(value: String): String? {
        if (value.length > 256) return null
        val uri = try {
            URI(value.trim())
        } catch (_: URISyntaxException) {
            return null
        }
        if (uri.rawQuery != null || uri.rawFragment != null) return null
        val id = when {
            uri.scheme == "krapiva" && uri.rawAuthority == "profiles" ->
                uri.rawPath.removePrefix("/")
            uri.scheme == "https" && httpsHost.isNotEmpty() && uri.rawAuthority == httpsHost &&
                uri.rawPath.startsWith("/profiles/") -> uri.rawPath.removePrefix("/profiles/")
            else -> return null
        }
        return id.takeIf(identifier::matches)
    }
}
