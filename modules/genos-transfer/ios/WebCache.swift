import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The system keeps answers of servers in a file of its own, `Cache.db`, unless it is told not to.
/// What the app keeps is in its encrypted store, so here nothing is kept.
///
/// Only Foundation is used, so `scripts/test-transfer.sh` can try it on Linux.
enum WebCache {
    /// Call it before the first request: a session takes the shared cache when it is made.
    /// `caches` is the app's folder for caches and `app` its identifier.
    static func turnOff(caches: URL, app: String) {
        // First what an earlier version left, while nothing has the file open.
        deleteFiles(in: caches)
        deleteFiles(in: caches.appendingPathComponent(app))
        // An answer is only kept when it fits, and here none does.
        URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0, diskPath: nil)
    }

    /// Removing the answers through `URLCache` can leave their text in the file, so the files go.
    /// The folder has caches of other parts of the system too, and those stay.
    private static func deleteFiles(in folder: URL) {
        let files = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        for name in files where name.hasPrefix("Cache.db") || name == "fsCachedData" {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }
}
