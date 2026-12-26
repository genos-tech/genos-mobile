// Probe only: the time for 30 pictures, three at once as the app fetches them.
import Foundation

let url = URL(string: CommandLine.arguments[1])!
let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
let slots = DispatchSemaphore(value: 3)
let done = DispatchGroup()
let lock = NSLock()
var bad = 0
var running: [Transfer] = []
let start = Date()
for n in 0..<30 {
    slots.wait()
    done.enter()
    let transfer = Transfer(
        onProgress: { _ in },
        onEnd: { answer in
            if answer.status != 200 || answer.problem != nil {
                lock.lock()
                bad += 1
                lock.unlock()
            }
            slots.signal()
            done.leave()
        })
    running.append(transfer)
    transfer.download(
        URLRequest(url: url), to: folder.appendingPathComponent("\(n)"), most: 5_000_000)
}
done.wait()
print("\(CommandLine.arguments[2]): 30 pictures in \(Int(Date().timeIntervalSince(start) * 1000)) ms, \(bad) failed")
