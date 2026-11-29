package ru.krapiva.app.offline

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import ru.krapiva.app.account.*
import ru.krapiva.app.diary.objects

class LocalStorageTest {
    @Test fun upgradePreservesEncryptedDraftAndCollectionsRemainOwnerScoped() = runBlocking {
        val context=IsolatedStoreContext(InstrumentationRegistry.getInstrumentation().targetContext)
        try {
            AccountStore(context).use { store ->
                store.saveSession(JSONObject().put("userId","owner-a"))
                store.saveDraft("owner-a","draft",JSONObject().put("draftId","draft").put("body","private-draft"))
                // Reproduce a v3 database using only this test's isolated database.
                store.writableDatabase.execSQL("DROP TABLE local_documents")
                store.writableDatabase.version=3
            }
            AccountStore(context).use { store ->
                assertEquals(4,store.readableDatabase.version)
                assertEquals("private-draft",store.drafts("owner-a").getJSONObject(0).getString("body"))
                val api=AccountApi(store);api.restore();val repo=CollectionsRepository(api)
                repo.create("PRIVATE-COLLECTION");repo.create("Second")
                val first=repo.all()[0].getString("id");val second=repo.all()[1].getString("id")
                repo.add(first,"position-can");repo.add(first,"position-can");repo.add(first,"position-bottle")
                assertEquals(2,repo.all()[0].getJSONArray("members").length())
                repo.move(first,second,"position-can",true)
                repo.move(first,second,"position-bottle",false)
                assertEquals(1,repo.all()[0].getJSONArray("members").objects().count{!it.optBoolean("deleted")})
                val bytes=store.readableDatabase.rawQuery("SELECT payload FROM local_documents",null).use{it.moveToFirst();it.getBlob(0)}
                assertFalse(String(bytes).contains("PRIVATE-COLLECTION"))
                val oldLogin = api.sessionIdentity()
                api.clear(true);api.accept(JSONObject().put("userId","owner-b"))
                assertTrue(repo.all().isEmpty())
                val late = runCatching { api.saveDraft(JSONObject().put("draftId","late from A"), oldLogin) }
                assertTrue(late.exceptionOrNull() is kotlinx.coroutines.CancellationException)
                assertEquals(0, api.drafts().length())
                repo.create("B collection")
                api.saveDraft(JSONObject().put("draftId", "B draft"))
                // An in-flight profile response from A must not repopulate the cache after logout.
                store.cache("owner-a", JSONObject().put("userId", "owner-a"))
                assertNull(store.cached("owner-a"))
                store.cache("owner-b", JSONObject().put("userId", "owner-b"))
                assertEquals("owner-b", store.cached("owner-b")?.getString("userId"))
                api.accept(JSONObject().put("userId","owner-a"))
                assertEquals(2,repo.all().size)
                repo.delete(first)
                assertEquals(1,repo.all().size)
                assertTrue(repo.pendingCollections().any{it.optBoolean("deleted")})
                store.eraseLocalOwner("owner-a")
                assertNull(store.session())
                assertEquals(0, store.drafts("owner-a").length())
                store.saveDraft("owner-a","late",JSONObject().put("draftId","late"))
                assertEquals(0, store.drafts("owner-a").length())
                assertFalse(AccountApi(store).restore())
                api.accept(JSONObject().put("userId","owner-b"))
                assertEquals("B collection",repo.all().single().getString("name"))
                assertEquals("B draft",api.drafts().getJSONObject(0).getString("draftId"))
            }
        } finally { context.dispose() }
    }
}
