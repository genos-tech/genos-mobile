import ExpoModulesCore

/// What JavaScript sees of `Transfer`. `src/platform/transfer.ts` is the only user.
public final class TransferModule: Module {
    private let lock = NSLock()
    private var running: [String: Transfer] = [:]

    public func definition() -> ModuleDefinition {
        Name("GenosTransfer")

        Events("progress")

        AsyncFunction("download") {
            (id: String, url: URL, headers: [String: String], to: URL, most: Double, promise: Promise) in
            var request = URLRequest(url: url)
            headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
            self.keep(
                id,
                Transfer(
                    download: request, to: to, most: Int64(most),
                    onProgress: self.progress(of: id), onEnd: self.end(of: id, promise)))
        }

        Function("cancel") { (id: String) in
            self.lock.withLock { self.running[id] }?.cancel()
        }

        OnDestroy {
            self.lock.withLock { Array(self.running.values) }.forEach { $0.cancel() }
        }
    }

    private func keep(_ id: String, _ transfer: Transfer) {
        lock.withLock { running[id] = transfer }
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
