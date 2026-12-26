import ExpoModulesCore

/// What JavaScript sees of `Transfer`. `src/platform/transfer.ts` is the only user.
public final class TransferModule: Module {
    private let lock = NSLock()
    private var running: [String: Transfer] = [:]
    private var cancelled: Set<String> = []

    public func definition() -> ModuleDefinition {
        Name("GenosTransfer")

        Events("progress")

        AsyncFunction("download") {
            (id: String, url: URL, headers: [String: String], to: URL, most: Double, spare: Bool,
                promise: Promise) in
            var request = self.request(url, headers)
            // Fetched ahead of any screen: not over mobile data, a hotspot or in Low Data Mode.
            request.allowsExpensiveNetworkAccess = !spare
            request.allowsConstrainedNetworkAccess = !spare
            self.transfer(id, promise).download(request, to: to, most: Int64(most))
        }

        AsyncFunction("upload") {
            (id: String, url: URL, headers: [String: String], from: URL, form: URL,
                file: [String: String], fields: [String: String], promise: Promise) in
            let request = self.request(url, headers)
            self.transfer(id, promise).upload(
                request, from: from, name: file["name"] ?? "", mime: file["mime"] ?? "",
                form: form, field: file["field"] ?? "file", fields: fields)
        }

        // A folder whose files are in no backup of the device.
        Function("keepOutOfBackup") { (folder: URL) in
            var folder = folder
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try folder.setResourceValues(values)
        }

        Function("cancel") { (id: String) in
            // It can overtake the start, which waits for its turn on another queue.
            self.lock.withLock {
                if self.running[id] == nil { self.cancelled.insert(id) }
                return self.running[id]
            }?.cancel()
        }

        OnDestroy {
            self.lock.withLock { Array(self.running.values) }.forEach { $0.cancel() }
        }
    }

    private func request(_ url: URL, _ headers: [String: String]) -> URLRequest {
        var request = URLRequest(url: url)
        headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
        return request
    }

    /// One that `cancel` can find from now on.
    private func transfer(_ id: String, _ promise: Promise) -> Transfer {
        let transfer = Transfer(onProgress: progress(of: id), onEnd: end(of: id, promise))
        lock.lock()
        running[id] = transfer
        let overtaken = cancelled.remove(id) != nil
        lock.unlock()
        if overtaken { transfer.cancel() }
        return transfer
    }

    private func progress(of id: String) -> (Double) -> Void {
        return { [weak self] done in
            self?.sendEvent("progress", ["id": id, "done": done])
        }
    }

    private func end(of id: String, _ promise: Promise) -> (Transfer.Answer) -> Void {
        return { [weak self] answer in
            self?.lock.withLock { _ = self?.running.removeValue(forKey: id) }
            promise.resolve([
                "status": answer.status,
                "problem": answer.problem?.rawValue ?? "",
                "body": String(decoding: answer.body, as: UTF8.self),
                "variant": answer.variant,
            ])
        }
    }
}
