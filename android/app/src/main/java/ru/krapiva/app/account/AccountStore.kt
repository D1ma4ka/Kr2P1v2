package ru.krapiva.app.account

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.Closeable
import java.io.File
import java.security.KeyStore
import ru.krapiva.app.widgets.COLLECTION_DOCUMENT
import ru.krapiva.app.widgets.WIDGET_MOOD
import ru.krapiva.app.widgets.WIDGET_PREFS
import ru.krapiva.app.widgets.WidgetViews
import ru.krapiva.app.support.Diagnostics
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Tokens never enter preferences, backups, logs or saved instance state.
 * Implement Closeable explicitly because Android 8.0's SQLiteOpenHelper does not.
 */
class AccountStore(context: Context) : SQLiteOpenHelper(context, "account-cache.db", null, 4), Closeable {
    private val appContext = context.applicationContext
    private val sessionFile = AtomicFile(File(context.noBackupFilesDir, "session.enc"))
    private val key: SecretKey by lazy {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey("krapiva-session-v1", null) as? SecretKey) ?: KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        ).apply {
            init(KeyGenParameterSpec.Builder("krapiva-session-v1",
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    private fun encrypt(data: String): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        return cipher.iv + cipher.doFinal(data.toByteArray(Charsets.UTF_8))
    }
    private fun decrypt(bytes: ByteArray): String {
        require(bytes.size > 28)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
        return String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
    }
    fun session(): JSONObject? = if (!sessionFile.baseFile.exists()) null else JSONObject(decrypt(sessionFile.readFully()))
    fun saveSession(session: JSONObject) {
        val stream = sessionFile.startWrite()
        try { stream.write(encrypt(session.toString())); sessionFile.finishWrite(stream) }
        catch (error: Exception) { sessionFile.failWrite(stream); throw error }
    }
    override fun onConfigure(db: SQLiteDatabase) { db.rawQuery("PRAGMA secure_delete=ON", null).use { it.moveToFirst() } }
    override fun onCreate(db: SQLiteDatabase) {
        createCatalog(db)
        createDrafts(db)
        createLocalDocuments(db)
        db.execSQL("CREATE TABLE profile(user_id TEXT PRIMARY KEY, payload BLOB NOT NULL)")
        db.execSQL("CREATE TABLE photos(user_id TEXT NOT NULL, media_id TEXT NOT NULL, payload BLOB NOT NULL, PRIMARY KEY(user_id,media_id))")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { if (oldVersion < 2) createCatalog(db); if (oldVersion < 3) createDrafts(db); if (oldVersion < 4) createLocalDocuments(db) }
    private fun createCatalog(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE catalog(user_id TEXT NOT NULL, path TEXT NOT NULL, payload BLOB NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY(user_id,path))")
    }
    private fun createDrafts(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE diary_drafts(user_id TEXT NOT NULL,id TEXT NOT NULL,payload BLOB NOT NULL,saved_at INTEGER NOT NULL,PRIMARY KEY(user_id,id))")
    }
    private fun createLocalDocuments(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE local_documents(user_id TEXT NOT NULL, name TEXT NOT NULL, payload BLOB NOT NULL, PRIMARY KEY(user_id,name))")
    }
    @Synchronized fun localDocument(user: String, name: String): JSONObject? {
        check(session()?.optString("userId") == user) { "Аккаунт изменился" }
        return readableDatabase.rawQuery("SELECT payload FROM local_documents WHERE user_id=? AND name=?",arrayOf(user,name)).use {
            if(it.moveToFirst()) JSONObject(decrypt(it.getBlob(0))) else null
        }
    }
    @Synchronized fun saveLocalDocument(user: String, name: String, data: JSONObject) {
        check(session()?.optString("userId") == user) { "Аккаунт изменился" }
        writableDatabase.execSQL("INSERT OR REPLACE INTO local_documents(user_id,name,payload) VALUES(?,?,?)",arrayOf(user,name,encrypt(data.toString())))
        if (name == WIDGET_PREFS || name == WIDGET_MOOD || name == COLLECTION_DOCUMENT) WidgetViews.refresh(appContext)
    }
    @Synchronized fun availableCache(user: String): List<Pair<String,JSONObject>> {
        check(session()?.optString("userId") == user) { "Аккаунт изменился" }
        return readableDatabase.rawQuery("SELECT path,payload FROM catalog WHERE user_id=? AND saved_at>? ORDER BY saved_at ASC",arrayOf(user,(System.currentTimeMillis()-86_400_000).toString())).use {
            buildList { while(it.moveToNext()) add(it.getString(0) to JSONObject(decrypt(it.getBlob(1)))) }
        }
    }
    @Synchronized fun saveDraft(user: String, id: String, data: JSONObject) {
        if (session()?.optString("userId") != user) return
        val count = readableDatabase.rawQuery("SELECT count(*) FROM diary_drafts WHERE user_id=? AND id<>?", arrayOf(user,id)).use { it.moveToFirst(); it.getInt(0) }
        require(count < 20) { "Сохранено 20 черновиков. Удалите ненужные." }
        writableDatabase.execSQL("INSERT OR REPLACE INTO diary_drafts(user_id,id,payload,saved_at) VALUES(?,?,?,?)", arrayOf(user,id,encrypt(data.toString()),System.currentTimeMillis()))
    }
    fun drafts(user: String): org.json.JSONArray = org.json.JSONArray().apply {
        readableDatabase.rawQuery("SELECT payload FROM diary_drafts WHERE user_id=? ORDER BY saved_at DESC", arrayOf(user)).use { while(it.moveToNext()) put(JSONObject(decrypt(it.getBlob(0)))) }
    }
    fun removeDraft(user: String,id: String) { writableDatabase.delete("diary_drafts","user_id=? AND id=?",arrayOf(user,id)) }
    @Synchronized fun invalidateDiary(user: String) {
        if (session()?.optString("userId") != user) return
        writableDatabase.delete("catalog", "user_id=? AND (path LIKE 'v1/checkins%' OR path LIKE 'v1/me/%' OR path LIKE '%/statistics' OR path LIKE 'v1/venues/%/menu')",arrayOf(user))
        WidgetViews.refresh(appContext)
    }
    @Synchronized fun cacheCatalog(user: String, path: String, payload: JSONObject) {
        if (session()?.optString("userId") != user) return
        writableDatabase.execSQL("INSERT OR REPLACE INTO catalog(user_id,path,payload,saved_at) VALUES(?,?,?,?)", arrayOf(user, path, encrypt(payload.toString()), System.currentTimeMillis()))
        writableDatabase.execSQL("DELETE FROM catalog WHERE user_id=? AND rowid NOT IN (SELECT rowid FROM catalog WHERE user_id=? ORDER BY saved_at DESC LIMIT 120)", arrayOf(user,user))
        if (path in WidgetCachePaths) WidgetViews.refresh(appContext)
    }
    fun cachedCatalog(user: String, path: String): JSONObject? = readableDatabase.rawQuery("SELECT payload FROM catalog WHERE user_id=? AND path=? AND saved_at>?", arrayOf(user,path,(System.currentTimeMillis()-86_400_000).toString())).use {
        if (it.moveToFirst()) JSONObject(decrypt(it.getBlob(0))) else null
    }
    fun evictCatalog(user: String, path: String) { writableDatabase.delete("catalog", "user_id=? AND path=?", arrayOf(user,path)) }
    @Synchronized fun cache(userId: String, profile: JSONObject) {
        if (session()?.optString("userId") != userId) return
        writableDatabase.execSQL("INSERT OR REPLACE INTO profile(user_id,payload) VALUES(?,?)", arrayOf(userId, encrypt(profile.toString())))
    }
    fun cached(userId: String): JSONObject? = readableDatabase.rawQuery("SELECT payload FROM profile WHERE user_id=?", arrayOf(userId)).use {
        if (it.moveToFirst()) JSONObject(decrypt(it.getBlob(0))) else null
    }
    @Synchronized fun eraseLocalOwner(owner: String) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (table in listOf("diary_drafts", "local_documents", "profile", "photos", "catalog"))
                db.delete(table, "user_id=?", arrayOf(owner))
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
        if (session()?.optString("userId") == owner) {
            sessionFile.delete()
            WidgetViews.clear(appContext)
            Diagnostics.signOut()
        }
        db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE)", null).use { it.moveToFirst() }
    }
    @Synchronized fun clear(preserveDrafts: Boolean = false) {
        sessionFile.delete()
        WidgetViews.clear(appContext)
        Diagnostics.signOut()
        if (preserveDrafts) writableDatabase.delete("local_documents", "name=?", arrayOf(WIDGET_MOOD))
        if (!preserveDrafts) {
            writableDatabase.delete("diary_drafts", null, null)
            writableDatabase.delete("local_documents", null, null)
        }
        writableDatabase.delete("catalog", null, null)
        writableDatabase.delete("profile", null, null)
        writableDatabase.delete("photos", null, null)
        writableDatabase.rawQuery("PRAGMA wal_checkpoint(TRUNCATE)", null).use { it.moveToFirst() }
    }
    @Synchronized fun cachePhoto(userId: String, mediaId: String, bytes: ByteArray) {
        if (session()?.optString("userId") != userId) return
        writableDatabase.execSQL("INSERT OR REPLACE INTO photos(user_id,media_id,payload) VALUES(?,?,?)", arrayOf(userId, mediaId, encrypt(android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP))))
        writableDatabase.execSQL("DELETE FROM photos WHERE user_id=? AND rowid NOT IN (SELECT rowid FROM photos WHERE user_id=? ORDER BY rowid DESC LIMIT 100)", arrayOf(userId,userId))
    }
    fun photo(userId: String, mediaId: String): ByteArray? = readableDatabase.rawQuery("SELECT payload FROM photos WHERE user_id=? AND media_id=?", arrayOf(userId, mediaId)).use {
        if (it.moveToFirst()) android.util.Base64.decode(decrypt(it.getBlob(0)), android.util.Base64.NO_WRAP) else null
    }
}


private val WidgetCachePaths = setOf("v1/client-settings", "v1/me/home", "v1/me/badges", "v1/pets/state", "v1/pets/catalog")
