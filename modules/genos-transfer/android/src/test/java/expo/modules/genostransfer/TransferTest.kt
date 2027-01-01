package expo.modules.genostransfer

import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class TransferTest {
    @get:Rule val folder = TemporaryFolder()
    private val server = MockWebServer()
    private val headers = mapOf("Authorization" to "Bearer test")

    @After fun stop() = server.shutdown()

    private fun run(shown: MutableList<Double> = mutableListOf(), start: Transfer.() -> Unit): Transfer.Answer {
        val done = CountDownLatch(1)
        var answer = Transfer.Answer()
        Transfer({ shown.add(it) }, { answer = it; done.countDown() }).start()
        assertTrue(done.await(10, TimeUnit.SECONDS))
        return answer
    }

    private fun address() = server.url("/file").toString()

    private fun source(text: String): File = folder.newFile().apply { writeText(text) }

    @Test
    fun aDownloadIsSavedWhole() {
        val text = "x".repeat(300_000)
        server.enqueue(MockResponse().setBody(text).setHeader("X-Media-Variant", "small"))
        val to = File(folder.root, "saved")
        val shown = mutableListOf<Double>()
        val answer = run(shown) { download(address(), headers, to, 1_000_000) }
        assertEquals(Transfer.Answer(status = 200, variant = "small"), answer)
        assertEquals(text, to.readText())
        assertTrue(shown.all { it in 0.0..1.0 })
    }

    @Test
    fun aDownloadThatIsTooLargeLeavesNothing() {
        server.enqueue(MockResponse().setChunkedBody("x".repeat(5000), 500))
        val to = File(folder.root, "saved")
        assertEquals("too-large", run { download(address(), headers, to, 1000) }.problem)
        assertFalse(to.exists())
    }

    @Test
    fun aDownloadCutOffLeavesNothing() {
        server.enqueue(
            MockResponse()
                .setBody("x".repeat(100_000))
                .setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY))
        val to = File(folder.root, "saved")
        assertEquals("network", run { download(address(), headers, to, 1_000_000) }.problem)
        assertFalse(to.exists())
    }

    @Test
    fun aRedirectIsAnAnswerAndNotFollowed() {
        for (status in listOf(302, 307)) {
            val elsewhere = MockResponse().setResponseCode(status).setHeader("Location", "/other")
            server.enqueue(elsewhere)
            val to = File(folder.root, "saved$status")
            assertEquals(status, run { download(address(), headers, to, 1000) }.status)
            server.enqueue(elsewhere)
            val file = source("words")
            val sent = run { upload(address(), headers, file, "a.txt", "text/plain", "file", emptyMap()) }
            assertEquals(status, sent.status)
        }
        assertEquals(4, server.requestCount)
    }

    @Test
    fun anUploadIsAFormWithTheFieldsAndTheName() {
        server.enqueue(MockResponse().setResponseCode(201).setBody("{\"id\":1}"))
        val file = source("words of the file")
        val answer = run {
            upload(address(), headers, file, "日本.txt", "text/plain", "attachment", mapOf("task" to "7"))
        }
        assertEquals(Transfer.Answer(status = 201, body = "{\"id\":1}"), answer)
        val request = server.takeRequest()
        val form = request.body.readUtf8()
        assertEquals("Bearer test", request.getHeader("Authorization"))
        assertTrue(form.contains("name=\"task\""))
        assertTrue(form.contains("name=\"attachment\"; filename=\"日本.txt\""))
        assertTrue(form.contains("words of the file"))
    }

    @Test
    fun aFileThatIsGoneIsSaidToBeMissing() {
        val gone = File(folder.root, "gone")
        val answer = run { upload(address(), headers, gone, "a", "text/plain", "file", emptyMap()) }
        assertEquals("missing", answer.problem)
    }

    @Test
    fun cancelBeforeTheStartSendsNothing() {
        val to = File(folder.root, "saved")
        val answer = run {
            cancel()
            download(address(), headers, to, 1000)
        }
        assertEquals("cancelled", answer.problem)
        assertEquals(0, server.requestCount)
    }
}
