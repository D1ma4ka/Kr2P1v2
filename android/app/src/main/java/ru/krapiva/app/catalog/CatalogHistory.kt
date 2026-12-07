package ru.krapiva.app.catalog

import org.json.JSONArray
import org.json.JSONObject
import ru.krapiva.app.account.AccountApi
import ru.krapiva.app.diary.strings

internal fun recentValues(old: List<String>, value: String, limit: Int = 20): List<String> =
    if(value.isBlank()) old.take(limit) else (listOf(value.trim()) + old.filterNot { it.equals(value.trim(),ignoreCase=true) }).take(limit)

class CatalogHistory(private val api: AccountApi) {
    suspend fun read() = api.localDocument("catalog-history-v1")
    suspend fun search(filters: CatalogFilters, expectedLogin: Any?) {
        api.editLocalDocument("catalog-history-v1", expectedOwner = null, expectedLogin = expectedLogin) { data ->
            data.put("queries",JSONArray(recentValues(data.optJSONArray("queries")?.strings().orEmpty(),filters.q)))
            data.put("filters",filters.toJson().put("breweryLabel",filters.breweryLabel).put("styleLabel",filters.styleLabel))
        }
    }
    suspend fun viewed(id: String) { api.editLocalDocument("catalog-history-v1") { data -> data.put("recent",JSONArray(recentValues(data.optJSONArray("recent")?.strings().orEmpty(),id))) } }
    suspend fun clear() {
        api.editLocalDocument("catalog-history-v1") { data ->
            data.put("queries", JSONArray()).put("recent", JSONArray())
            data.optJSONObject("filters")?.put("q", "")
        }
    }
    fun filters(data: JSONObject): CatalogFilters {
        val f=data.optJSONObject("filters") ?: return CatalogFilters()
        return CatalogFilters.read(f)
    }
}
