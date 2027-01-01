package expo.modules.genostransfer

import android.content.Context
import android.net.ConnectivityManager
import android.net.Uri
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/** What JavaScript sees of `Transfer`. `src/platform/transfer.ts` is the only user. */
class TransferModule : Module() {
    private val running = ConcurrentHashMap<String, Transfer>()
    private val cancelled: MutableSet<String> = ConcurrentHashMap.newKeySet()

    override fun definition() = ModuleDefinition {
        Name("GenosTransfer")

        Events("progress")

        AsyncFunction("download") {
            id: String,
            url: String,
            headers: Map<String, String>,
            to: String,
            most: Double,
            spare: Boolean,
            promise: Promise ->
            // Fetched ahead of any screen: not over mobile data or a hotspot.
            if (spare && metered()) {
                promise.resolve(answerOf(Transfer.Answer(problem = "network")))
            } else {
                transfer(id, promise).download(url, headers, fileAt(to), most.toLong())
            }
        }

        // `form` is where the iPhone builds the form; here it is sent as it is read.
        AsyncFunction("upload") {
            id: String,
            url: String,
            headers: Map<String, String>,
            from: String,
            _: String,
            file: Map<String, String>,
            fields: Map<String, String>,
            promise: Promise ->
            transfer(id, promise)
                .upload(
                    url,
                    headers,
                    fileAt(from),
                    file["name"] ?: "",
                    file["mime"] ?: "",
                    file["field"] ?: "file",
                    fields)
        }

        // The app allows no backup at all (`allowBackup` in app.config.ts).
        Function("keepOutOfBackup") { _: String -> }

        Function("cancel") { id: String ->
            // It can overtake the start, which waits for its turn on another queue.
            synchronized(running) { running[id] ?: null.also { cancelled.add(id) } }?.cancel()
        }

        OnDestroy { running.values.forEach { it.cancel() } }
    }

    private fun fileAt(address: String) = File(Uri.parse(address).path ?: address)

    private fun metered(): Boolean {
        val manager =
            appContext.reactContext?.getSystemService(Context.CONNECTIVITY_SERVICE)
                as? ConnectivityManager
        return manager?.isActiveNetworkMetered ?: true
    }

    /** One that `cancel` can find from now on. */
    private fun transfer(id: String, promise: Promise): Transfer {
        val transfer =
            Transfer(
                onProgress = { done -> sendEvent("progress", mapOf("id" to id, "done" to done)) },
                onEnd = { answer ->
                    running.remove(id)
                    promise.resolve(answerOf(answer))
                })
        val overtaken =
            synchronized(running) {
                running[id] = transfer
                cancelled.remove(id)
            }
        if (overtaken) transfer.cancel()
        return transfer
    }

    private fun answerOf(answer: Transfer.Answer) =
        mapOf(
            "status" to answer.status,
            "problem" to answer.problem,
            "body" to answer.body,
            "variant" to answer.variant)
}
