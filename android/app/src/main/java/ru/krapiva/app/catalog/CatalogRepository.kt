package ru.krapiva.app.catalog
import android.net.Uri
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi

class CatalogRepository(private val api: AccountApi) {
    internal val diaryRevision get() = api.diaryRevision
    val history = CatalogHistory(api)
    suspend fun read(path: String, cancellableRead: Boolean = false, cacheResponse: Boolean = true) =
        api.catalogGet(path, cancellableRead, cacheResponse)
    internal fun sessionIdentity() = api.sessionIdentity()
    internal suspend fun cacheSearch(path: String, data: JSONObject, expectedLogin: Any?) =
        api.cacheCatalog(path, data, expectedLogin)
    suspend fun lookup(code: String, kind: String, camera: Boolean = false) =
        api.json("v1/barcodes/lookup?code=${Uri.encode(code)}&kind=$kind" + if (camera) "&source=camera" else "")
    suspend fun propose(data: JSONObject) = api.json("v1/position-proposals", "POST", data)
    suspend fun edit(id: String, data: JSONObject) = api.json("v1/position-proposals/$id", "PATCH", data)
    suspend fun photo(id: String, offline: Boolean) = api.photo(id, offline)
}
fun JSONObject.text(field: String): String? = if (isNull(field)) null else optString(field).takeIf { it.isNotBlank() && it != "null" }
