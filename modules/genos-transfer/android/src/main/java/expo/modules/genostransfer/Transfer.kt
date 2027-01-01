package expo.modules.genostransfer

import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink

/**
 * Moves one file between the device and a server, in small pieces, so its size does not matter for
 * memory. The Android twin of `ios/Transfer.swift`, with the same answers. A transfer goes to the
 * address it was given for and to no other: a redirect is an answer here, not something to follow.
 * There is no cache and there are no cookies.
 *
 * Only OkHttp is used, so the module's tests run on any machine.
 */
class Transfer(
    private val onProgress: (Double) -> Unit,
    private val onEnd: (Answer) -> Unit,
) {
    data class Answer(
        val status: Int = 0,
        /** `cancelled`, `network`, `too-large`, `disk`, `missing`, or empty. */
        val problem: String = "",
        /** What the server said to an upload. */
        val body: String = "",
        /** For a download, what our server says it sent: its `X-Media-Variant`, or empty. */
        val variant: String = "",
    )

    @Volatile private var cancelled = false
    private var call: Call? = null
    private var lastProgress = 0L

    /** A file of this device could not be read or written, which is not the connection's fault. */
    private class Disk(cause: Throwable) : IOException(cause)

    /** Saves what the address answers at `destination`, unless it is more than `most` bytes. */
    fun download(url: String, headers: Map<String, String>, destination: File, most: Long) {
        val request = request(url, headers) ?: return onEnd(Answer(problem = "network"))
        start(request.build()) { response -> save(response, destination, most) }
    }

    /** Sends the file as the field `field` of a form, after `fields`. */
    fun upload(
        url: String,
        headers: Map<String, String>,
        source: File,
        name: String,
        mime: String,
        field: String,
        fields: Map<String, String>,
    ) {
        if (!source.isFile) return onEnd(Answer(problem = "missing"))
        val request = request(url, headers) ?: return onEnd(Answer(problem = "network"))
        val form = MultipartBody.Builder().setType(MultipartBody.FORM)
        fields.toSortedMap().forEach { (key, value) -> form.addFormDataPart(key, value) }
        form.addFormDataPart(field, name.filterNot { it.isISOControl() }, piecesOf(source, mime))
        start(request.post(form.build()).build()) { response ->
            val said = response.peekBody(MOST_SAID + 1).bytes()
            Answer(
                status = response.code,
                body = if (said.size <= MOST_SAID) String(said, Charsets.UTF_8) else "",
            )
        }
    }

    fun cancel() {
        synchronized(this) {
            cancelled = true
            call?.cancel()
        }
    }

    private fun request(url: String, headers: Map<String, String>): Request.Builder? =
        try {
            Request.Builder().url(url).also { request ->
                headers.forEach { (name, value) -> request.header(name, value) }
            }
        } catch (_: IllegalArgumentException) {
            null
        }

    private fun start(request: Request, answer: (Response) -> Answer) {
        synchronized(this) {
            if (cancelled) return onEnd(Answer(problem = "cancelled"))
            val made = client.newCall(request)
            call = made
            made.enqueue(
                object : Callback {
                    override fun onFailure(call: Call, e: IOException) = fail(e, 0)

                    override fun onResponse(call: Call, response: Response) {
                        val answered =
                            try {
                                response.use(answer)
                            } catch (e: Exception) {
                                return fail(e, response.code)
                            }
                        onEnd(answered)
                    }
                })
        }
    }

    private fun fail(error: Exception, status: Int) {
        val problem =
            when {
                cancelled -> "cancelled"
                error is Disk -> "disk"
                else -> "network"
            }
        onEnd(Answer(status = status, problem = problem))
    }

    private fun save(response: Response, destination: File, most: Long): Answer {
        val status = response.code
        val variant = response.header("X-Media-Variant") ?: ""
        if (status !in 200..299) return Answer(status = status, variant = variant)
        val body = response.body ?: return Answer(status = status, problem = "network")
        val total = body.contentLength()
        if (total > most) return Answer(status = status, problem = "too-large")
        var whole = false
        try {
            val file = disk { destination.outputStream() }
            file.use {
                val input = body.byteStream()
                val piece = ByteArray(64 * 1024)
                var done = 0L
                while (true) {
                    val read = input.read(piece)
                    if (read < 0) break
                    done += read
                    if (done > most) return Answer(status = status, problem = "too-large")
                    disk { file.write(piece, 0, read) }
                    report(done, total)
                }
                disk { file.flush() }
            }
            whole = true
        } finally {
            // Half a file is never left to be taken for the whole one.
            if (!whole) destination.delete()
        }
        return Answer(status = status, variant = variant)
    }

    private fun piecesOf(source: File, mime: String) =
        object : RequestBody() {
            override fun contentType(): MediaType? = mime.toMediaTypeOrNull()

            override fun contentLength() = source.length()

            override fun writeTo(sink: BufferedSink) {
                val total = source.length()
                disk { source.inputStream() }.use { input ->
                    val piece = ByteArray(64 * 1024)
                    var done = 0L
                    while (true) {
                        val read = disk { input.read(piece) }
                        if (read < 0) break
                        sink.write(piece, 0, read)
                        done += read
                        report(done, total)
                    }
                }
            }
        }

    private inline fun <T> disk(work: () -> T): T =
        try {
            work()
        } catch (e: IOException) {
            throw Disk(e)
        }

    /** From 0 to 1, as on the iPhone, and not more often than a bar can show. */
    private fun report(done: Long, total: Long) {
        val now = System.nanoTime()
        if (total <= 0 || now - lastProgress < TimeUnit.MILLISECONDS.toNanos(100)) return
        lastProgress = now
        onProgress(minOf(1.0, done.toDouble() / total))
    }

    private companion object {
        /** The answer to an upload is a few words. More than this is not from our server. */
        const val MOST_SAID = 64 * 1024L

        val client: OkHttpClient =
            OkHttpClient.Builder()
                .followRedirects(false)
                .followSslRedirects(false)
                // Without a single byte for this long, the connection is gone.
                .readTimeout(60, TimeUnit.SECONDS)
                .writeTimeout(60, TimeUnit.SECONDS)
                .build()
    }
}
