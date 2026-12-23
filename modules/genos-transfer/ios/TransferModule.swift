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
            (id: String, url: URL, headers: [String: String], to: URL, most: Double, promise: Promise) in
            var request = URLRequest(url: url)
            headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
            self.transfer(id, promise).download(request, to: to, most: Int64(most))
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
            ])
        }
    }
}
