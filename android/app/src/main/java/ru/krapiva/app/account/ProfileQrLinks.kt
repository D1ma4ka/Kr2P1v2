package ru.krapiva.app.account

import java.net.URI
import java.net.URISyntaxException

internal data class ProfileLink(val profileId: String, val invitationId: String? = null)

internal class ProfileQrLinks(private val httpsHost: String) {
    private val identifier = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

    fun link(id: String): String {
        require(identifier.matches(id))
        return if (httpsHost.isEmpty()) "krapiva://profiles/$id" else "https://$httpsHost/profiles/$id"
    }

    fun invitation(profileId: String, invitationId: String): String {
        require(identifier.matches(invitationId))
        return "${link(profileId)}?invite=$invitationId"
    }

    fun target(value: String): String? = parse(value)?.profileId

    fun parse(value: String): ProfileLink? {
        if (value.length > 256) return null
        val uri = try {
            URI(value.trim())
        } catch (_: URISyntaxException) {
            return null
        }
        if (uri.rawFragment != null) return null
        val id = when {
            uri.scheme == "krapiva" && uri.rawAuthority == "profiles" ->
                uri.rawPath.removePrefix("/")
            uri.scheme == "https" && httpsHost.isNotEmpty() && uri.rawAuthority == httpsHost &&
                uri.rawPath.startsWith("/profiles/") -> uri.rawPath.removePrefix("/profiles/")
            else -> return null
        }
        if (!identifier.matches(id)) return null
        val query = uri.rawQuery ?: return ProfileLink(id)
        val invitation = query.removePrefix("invite=")
        return if (query.startsWith("invite=") && identifier.matches(invitation)) ProfileLink(id, invitation) else null
    }
}
