package org.eis.solarguard.data

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.asRequestBody
import org.eis.solarguard.BuildConfig
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.*
import java.io.File

data class LoginReq(val email: String, val password: String)
data class User(val id: String, val email: String, val name: String, val role: String, val language: String)
data class LoginRes(val token: String, val refreshToken: String, val user: User)
data class RefreshReq(val refreshToken: String)
data class RefreshRes(val token: String, val user: User)

data class SyncReq(val cursor: String, val changes: Map<String, List<Any>>)
data class Rejected(val table: String?, val id: String?, val reason: String?)
data class SyncRes(
    val cursor: String, val hasMore: Boolean, val rejected: List<Rejected>,
    val changes: Map<String, List<com.google.gson.JsonObject>>,
)

interface ApiService {
    @POST("auth/login") suspend fun login(@Body b: LoginReq): LoginRes
    @POST("auth/refresh") suspend fun refresh(@Body b: RefreshReq): RefreshRes
    @POST("sync") suspend fun sync(@Body b: SyncReq): SyncRes
    @Multipart @PUT("media/{id}/file") suspend fun upload(@Path("id") id: String, @Part file: MultipartBody.Part): okhttp3.ResponseBody
}

/** Tokens live in EncryptedSharedPreferences (AES-256, key in Android Keystore). */
class Session(ctx: Context) {
    private val prefs = EncryptedSharedPreferences.create(
        ctx, "session", MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV, EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM)
    var token: String? get() = prefs.getString("token", null); set(v) = prefs.edit().putString("token", v).apply()
    var refreshToken: String? get() = prefs.getString("refresh", null); set(v) = prefs.edit().putString("refresh", v).apply()
    var userId: String? get() = prefs.getString("uid", null); set(v) = prefs.edit().putString("uid", v).apply()
    var userName: String? get() = prefs.getString("uname", null); set(v) = prefs.edit().putString("uname", v).apply()
    var biometricEnabled: Boolean get() = prefs.getBoolean("bio", false); set(v) = prefs.edit().putBoolean("bio", v).apply()
    fun clear() = prefs.edit().clear().apply()
}

object Net {
    fun api(session: Session): ApiService {
        val auth = Interceptor { chain ->
            val b = chain.request().newBuilder()
            session.token?.let { b.header("Authorization", "Bearer $it") }
            chain.proceed(b.build())
        }
        val client = OkHttpClient.Builder().addInterceptor(auth).build()
        return Retrofit.Builder().baseUrl(BuildConfig.API_BASE_URL).client(client)
            .addConverterFactory(GsonConverterFactory.create()).build().create(ApiService::class.java)
    }

    fun filePart(f: File, mime: String) =
        MultipartBody.Part.createFormData("file", f.name, f.asRequestBody(mime.toMediaTypeOrNull()))
}
