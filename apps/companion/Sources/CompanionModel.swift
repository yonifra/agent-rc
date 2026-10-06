import AppKit
import Combine
import Foundation

struct CompanionSession: Decodable, Identifiable {
    let id: String
    let name: String
    let harness: String
    let status: String
    let detail: String
    let requests: Int
}

private struct BackendEvent: Decodable {
    let type: String
    let version: Int?
    let hostName: String?
    let paired: Bool?
    let revoked: Bool?
    let sessions: [CompanionSession]?
    let status: String?
    let message: String?
    let error: String?
    let notice: String?
    let id: String?
}

@MainActor
final class CompanionModel: ObservableObject {
    static let shared = CompanionModel()
    @Published var sessions: [CompanionSession] = []
    @Published var connection = "offline"
    @Published var hostName = Host.current().localizedName ?? "My Mac"
    @Published var paired = false
    @Published var revoked = false
    @Published var ready = false
    @Published var starting = false
    @Published var stopping = false
    @Published var error: String?
    @Published var notice: String?
    @Published var diagnostic = ""
    @Published var pairingCode: String?
    @Published var pairingExpiry: Date?
    @Published var relay = UserDefaults.standard.string(forKey: "relay") ?? "wss://agent-rc-relay-test.onrender.com"
    @Published var toolsDirectory = UserDefaults.standard.string(forKey: "toolsDirectory") ?? ""
    @Published var project = UserDefaults.standard.string(forKey: "project") ?? ""
    @Published var harness = UserDefaults.standard.string(forKey: "harness") ?? "copilot"
    private var process: Process?
    private var input: Pipe?
    private var output: Pipe?
    private var errors: Pipe?
    private var buffer = Data()
    private var pendingStart: String?
    private var afterStop: (() -> Void)?
    private var generation = UUID()

    var running: Bool { process?.isRunning == true }
    var activeSessions: Int { sessions.filter { $0.status != "ended" }.count }
    var statusLabel: String {
        if stopping { return "Stopping sessions..." }
        if !running { return "Companion stopped" }
        switch connection {
        case "online": return "Connected to relay"
        case "revoked": return "Phone access revoked"
        case "connecting": return "Connecting to relay..."
        default: return "Reconnecting..."
        }
    }

    func start(resetPairing: Bool = false) {
        guard !running else { return }
        guard let resources = Bundle.main.resourceURL else {
            error = "Application resources are missing. Reinstall the companion."; return
        }
        let node = resources.appendingPathComponent("runtime/bin/node")
        let backend = resources.appendingPathComponent("backend/host.cjs")
        guard FileManager.default.isExecutableFile(atPath: node.path),
              FileManager.default.fileExists(atPath: backend.path) else {
            error = "The bundled runtime is missing. Build or reinstall the complete .app."; return
        }
        error = nil; notice = nil; diagnostic = ""
        ready = false; paired = false; revoked = false
        pairingCode = nil; pairingExpiry = nil; connection = "connecting"
        buffer.removeAll(); sessions = []
        let runID = UUID()
        generation = runID
        let child = Process()
        let stdin = Pipe(), stdout = Pipe(), stderr = Pipe()
        input = stdin; output = stdout; errors = stderr
        child.executableURL = node
        child.arguments = [backend.path, "--desktop", "--profile", "desktop",
                           "--relay", relay, "--name", hostName]
        if resetPairing { child.arguments?.append("--reset-pairing") }
        child.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
        var environment = ProcessInfo.processInfo.environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        let directories = [toolsDirectory, node.deletingLastPathComponent().path,
                           "/opt/homebrew/bin", "/usr/local/bin", "\(home)/.local/bin",
                           "\(home)/.npm-global/bin", "\(home)/.volta/bin",
                           environment["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"]
        environment["PATH"] = directories.filter { !$0.isEmpty }.joined(separator: ":")
        // Do not allow a terminal's Node instrumentation to execute inside the bundled backend.
        environment.removeValue(forKey: "NODE_OPTIONS")
        environment.removeValue(forKey: "NODE_PATH")
        child.environment = environment
        child.standardInput = stdin; child.standardOutput = stdout; child.standardError = stderr
        stdout.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            Task { @MainActor in
                guard self?.generation == runID else { return }
                self?.receive(data)
            }
        }
        stderr.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            let text = String(decoding: data.suffix(4096), as: UTF8.self)
            Task { @MainActor in
                guard self?.generation == runID else { return }
                self?.error = text.trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        child.terminationHandler = { [weak self] child in
            Task { @MainActor in
                guard self?.generation == runID else { return }
                self?.exited(child.terminationStatus)
            }
        }
        process = child
        do { try child.run() }
        catch {
            stdout.fileHandleForReading.readabilityHandler = nil
            stderr.fileHandleForReading.readabilityHandler = nil
            process = nil; connection = "offline"
            self.error = "Could not start the companion: \(error.localizedDescription)"
        }
    }

    private func receive(_ data: Data) {
        buffer.append(data)
        guard buffer.count <= 1_000_000 else {
            error = "Companion output exceeded its limit."; shutdown {}; return
        }
        while let end = buffer.firstIndex(of: 10) {
            let line = buffer.prefix(upTo: end)
            buffer.removeSubrange(...end)
            do {
                let event = try JSONDecoder().decode(BackendEvent.self, from: line)
                switch event.type {
                case "ready":
                    guard event.version == 1 else {
                        error = "Incompatible companion protocol. Reinstall the app."; shutdown {}; return
                    }
                    ready = true
                    paired = event.paired ?? false; revoked = event.revoked ?? false
                    hostName = event.hostName ?? hostName
                    pairingCode = nil; pairingExpiry = nil
                    let object = try JSONSerialization.jsonObject(with: line) as? [String: Any]
                    if let pairing = object?["pairing"] as? [String: Any] {
                        let encoded = try JSONSerialization.data(withJSONObject: pairing, options: [.sortedKeys])
                        pairingCode = String(decoding: encoded, as: UTF8.self)
                        if let milliseconds = pairing["expiresAt"] as? Double {
                            pairingExpiry = Date(timeIntervalSince1970: milliseconds / 1000)
                        }
                    }
                case "state":
                    sessions = event.sessions ?? []
                    notice = event.notice
                case "connection": connection = event.status ?? "offline"
                case "diagnostic": diagnostic = event.message ?? ""
                case "error": error = event.message ?? "Companion failed"
                case "result":
                    if event.id == pendingStart { pendingStart = nil; starting = false }
                    if let message = event.error { error = message }
                default: throw CocoaError(.coderReadCorrupt)
                }
            } catch {
                self.error = "Invalid response from companion: \(error.localizedDescription)"
                shutdown {}
                return
            }
        }
    }

    private func send(_ value: [String: String]) -> Bool {
        guard running, let handle = input?.fileHandleForWriting else {
            error = "The companion is not running."; return false
        }
        do {
            var data = try JSONSerialization.data(withJSONObject: value)
            data.append(10)
            try handle.write(contentsOf: data)
            return true
        } catch {
            self.error = "Could not contact the companion: \(error.localizedDescription)"
            return false
        }
    }

    func startSession() {
        guard ready, !starting, !stopping else { return }
        error = nil
        let id = UUID().uuidString
        pendingStart = id; starting = true
        if !send(["type": "start", "id": id, "harness": harness, "cwd": project]) {
            starting = false; pendingStart = nil
        } else {
            UserDefaults.standard.set(project, forKey: "project")
            UserDefaults.standard.set(harness, forKey: "harness")
        }
    }

    func stopSession(_ session: CompanionSession) {
        guard confirm("Stop \(session.name)?", detail: "This stops the managed \(session.harness) process and any active work. It does not affect other sessions.", action: "Stop Session") else { return }
        _ = send(["type": "stop", "id": UUID().uuidString, "sessionId": session.id])
    }

    func chooseDirectory(forTools: Bool = false) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true; panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.prompt = forTools ? "Use CLI Folder" : "Choose Project"
        panel.message = forTools ? "Choose the bin directory containing your installed coding CLI." : "Choose a trusted project. Starting creates a new managed session."
        if panel.runModal() == .OK, let path = panel.url?.path {
            if forTools { toolsDirectory = path } else { project = path }
        }
    }

    func applySettings(reset: Bool = false) {
        guard let url = URL(string: relay), url.scheme == "wss", url.host != nil,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              ["", "/", "/relay"].contains(url.path) else {
            error = "Enter a secure wss:// relay URL without credentials or query parameters."; return
        }
        let changedRelay = relay != (UserDefaults.standard.string(forKey: "relay") ?? "wss://agent-rc-relay-test.onrender.com")
        let resetTrust = reset || changedRelay
        let detail = resetTrust
            ? "This stops this app's sessions, revokes its previous phone pairing and shows a new QR code. Other companion profiles are unchanged."
            : "This restarts the companion and stops this app's managed sessions. Projects will not restart automatically."
        guard confirm(resetTrust ? "Create a new pairing?" : "Restart companion?", detail: detail, action: "Continue") else { return }
        UserDefaults.standard.set(relay, forKey: "relay")
        UserDefaults.standard.set(toolsDirectory, forKey: "toolsDirectory")
        shutdown { [weak self] in self?.start(resetPairing: resetTrust) }
    }

    func shutdown(_ completion: @escaping () -> Void) {
        guard running else { completion(); return }
        guard !stopping else { return }
        stopping = true; afterStop = completion
        if !send(["type": "shutdown", "id": UUID().uuidString]) { process?.terminate() }
    }

    private func exited(_ status: Int32) {
        let expected = stopping
        output?.fileHandleForReading.readabilityHandler = nil
        errors?.fileHandleForReading.readabilityHandler = nil
        input = nil; output = nil; errors = nil; process = nil
        ready = false; stopping = false; starting = false
        connection = "offline"; pairingCode = nil; pairingExpiry = nil
        sessions = sessions.map { session in
            CompanionSession(id: session.id, name: session.name, harness: session.harness,
                             status: "ended", detail: "Companion process ended", requests: 0)
        }
        if !expected { error = error ?? "Companion exited (\(status)). Restart explicitly; sessions are not relaunched automatically." }
        let completion = afterStop; afterStop = nil
        completion?()
    }

    func confirm(_ title: String, detail: String, action: String) -> Bool {
        let alert = NSAlert()
        alert.messageText = title; alert.informativeText = detail
        alert.alertStyle = .warning
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: action)
        return alert.runModal() == .alertSecondButtonReturn
    }
}
