package expo.modules.dominevolivecall

import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

/**
 * The requests of a call over HTTP: nothing is kept on the phone, and no redirect is followed, so what a request carries
 * reaches only the address it was made for. A request that cannot be made or answered says only that.
 */
class HubSender(client: OkHttpClient = OkHttpClient()) : HubSend {
  private companion object {
    const val TIMEOUT_SECONDS = 8L
  }

  private val client = client.newBuilder()
    .followRedirects(false)
    .followSslRedirects(false)
    .retryOnConnectionFailure(false)
    .callTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .build()

  override fun send(request: HubHttpRequest, answered: (status: Int?, body: ByteArray) -> Unit) {
    val made = try {
      val builder = Request.Builder().url(request.url)
      request.headers.forEach(builder::header)
      val isBodiless = request.method == "GET" || (request.method == "DELETE" && request.body == null)
      builder.method(request.method, if (isBodiless) null else (request.body ?: ByteArray(0)).toRequestBody()).build()
    } catch (_: IllegalArgumentException) {
      // The library's own words would have the value it did not take.
      return answered(null, ByteArray(0))
    }
    client.newCall(made).enqueue(object : Callback {
      override fun onFailure(call: Call, e: IOException) = answered(null, ByteArray(0))

      override fun onResponse(call: Call, response: Response) {
        val body = response.use {
          try {
            val source = it.body?.source()
            if (source == null || source.request(HubRequest.BODY_MAX_BYTES + 1L)) ByteArray(0)
            else source.buffer.readByteArray()
          } catch (_: IOException) {
            ByteArray(0)
          }
        }
        answered(response.code, body)
      }
    })
  }
}
