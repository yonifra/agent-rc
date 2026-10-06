import CoreImage.CIFilterBuiltins
import SwiftUI

struct CompanionView: View {
    @ObservedObject var model: CompanionModel
    @State private var showSettings = false
    private let mint = Color(red: 0.35, green: 0.87, blue: 0.70)

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 14) {
                Image(systemName: "terminal.fill").font(.system(size: 30)).foregroundStyle(mint)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Agent RC").font(.title2.bold())
                    Text("Your desk. Within reach.").foregroundStyle(.secondary)
                }
                Spacer()
                Label(model.statusLabel, systemImage: model.connection == "online" ? "checkmark.circle.fill" : "network")
                    .foregroundStyle(model.connection == "online" ? mint : .secondary)
                Button { showSettings = true } label: { Image(systemName: "gearshape") }
                    .help("Companion settings").accessibilityLabel("Companion settings")
            }.padding(24)
            Divider()
            ScrollView {
                HStack(alignment: .top, spacing: 24) {
                    VStack(alignment: .leading, spacing: 20) {
                        GroupBox {
                            VStack(alignment: .leading, spacing: 14) {
                                Label("Start a session", systemImage: "plus.rectangle").font(.headline)
                                Text("Choose a project and coding tool. This creates a new session, not an attachment to another terminal.")
                                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                                Picker("Coding tool", selection: $model.harness) {
                                    Text("GitHub Copilot").tag("copilot")
                                    Text("Codex").tag("codex")
                                    Text("Claude Code").tag("claude")
                                    Text("Gemini CLI").tag("gemini")
                                }
                                HStack {
                                    Image(systemName: "folder")
                                    Text(model.project.isEmpty ? "No project selected" : model.project)
                                        .font(.system(.callout, design: .monospaced))
                                        .lineLimit(2).truncationMode(.middle)
                                        .textSelection(.enabled)
                                    Spacer()
                                    Button("Choose Folder...") { model.chooseDirectory() }
                                }
                                Button { model.startSession() } label: {
                                    Label(model.starting ? "Starting..." : "Start Session", systemImage: "play.fill")
                                        .frame(maxWidth: .infinity)
                                }
                                .buttonStyle(.borderedProminent).tint(mint).foregroundStyle(.black)
                                .disabled(!model.ready || model.starting || model.stopping || model.project.isEmpty || model.revoked)
                                Text("Install and sign in to the coding CLI once on this Mac. Missing tools or authentication errors appear below.")
                                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                            }.padding(12)
                        }
                        HStack {
                            Text("Sessions").font(.headline)
                            Spacer()
                            Text("\(model.activeSessions) active").font(.caption).foregroundStyle(.secondary)
                        }
                        if model.sessions.isEmpty {
                            VStack(spacing: 10) {
                                Image(systemName: "rectangle.stack").font(.largeTitle).foregroundStyle(.secondary)
                                Text("No sessions yet").font(.headline)
                                Text("Start a project above. It will appear on your paired phone.")
                                    .foregroundStyle(.secondary).multilineTextAlignment(.center)
                            }.frame(maxWidth: .infinity).padding(.vertical, 24)
                        }
                        ForEach(model.sessions) { session in
                            GroupBox {
                                VStack(alignment: .leading, spacing: 8) {
                                    HStack {
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(session.name).font(.headline)
                                            Text("\(session.harness) / \(session.id.prefix(8))")
                                                .font(.system(.caption, design: .monospaced)).foregroundStyle(.secondary)
                                        }
                                        Spacer()
                                        Text(session.status.capitalized).font(.caption.bold())
                                        if session.status != "ended" {
                                            Button { model.stopSession(session) } label: { Image(systemName: "stop.fill") }
                                                .accessibilityLabel("Stop \(session.name)")
                                                .help("Stop this managed session")
                                        }
                                    }
                                    if session.requests > 0 {
                                        Label("Needs your input on the phone", systemImage: "hand.raised")
                                            .foregroundStyle(.orange)
                                    }
                                    if !session.detail.isEmpty {
                                        Text(session.detail).font(.system(.caption, design: .monospaced))
                                            .foregroundStyle(.secondary).textSelection(.enabled)
                                            .fixedSize(horizontal: false, vertical: true)
                                    }
                                }.frame(maxWidth: .infinity, alignment: .leading).padding(10)
                            }
                        }
                    }.frame(maxWidth: .infinity)
                    pairingPanel.frame(width: 280)
                }.padding(24)
                if let message = model.error ?? model.notice {
                    HStack(alignment: .top) {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                        Text(message).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                        if !model.running { Button("Retry Connection") { model.start() } }
                    }.padding(16).background(Color.orange.opacity(0.1)).clipShape(RoundedRectangle(cornerRadius: 8))
                        .padding(.horizontal, 24).padding(.bottom, 20)
                }
            }
            Divider()
            HStack {
                Label("Closing this window keeps the companion running.", systemImage: "menubar.rectangle")
                Spacer()
                Text("Keep your Mac awake.")
            }.font(.caption).foregroundStyle(.secondary).padding(16)
        }
        .frame(minWidth: 860, minHeight: 660)
        .background(Color(nsColor: .windowBackgroundColor))
        .sheet(isPresented: $showSettings) { settings }
        .onAppear { model.start() }
    }

    private var pairingPanel: some View {
        GroupBox {
            VStack(spacing: 16) {
                Label(model.paired ? "Phone paired" : "Pair your phone", systemImage: model.paired ? "checkmark.shield" : "qrcode")
                    .font(.headline)
                Text(model.hostName).font(.callout).textSelection(.enabled)
                if model.paired {
                    Image(systemName: "iphone.gen3.radiowaves.left.and.right").font(.system(size: 64)).foregroundStyle(mint).padding(24)
                    Text("Trust is saved in macOS Keychain. Open Agent RC on your phone to view sessions.")
                        .foregroundStyle(.secondary)
                } else if model.revoked {
                    Text("Phone access was revoked. Create a new pairing in Settings to reconnect.")
                } else {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        if let expiry = model.pairingExpiry, expiry <= context.date {
                            Label("Invitation expired", systemImage: "clock")
                            Button("Create New Pairing") { model.applySettings(reset: true) }
                        } else if let code = model.pairingCode, let image = qrImage(code) {
                            Image(nsImage: image).interpolation(.none).resizable()
                                .frame(width: 208, height: 208).padding(16).background(.white)
                                .accessibilityLabel("Private pairing QR code")
                            Text("In the mobile app, choose Pair host and scan this QR. Keep it private.")
                                .foregroundStyle(.secondary)
                            if let expiry = model.pairingExpiry {
                                Text("Expires in \(max(0, Int(expiry.timeIntervalSince(context.date)))) seconds")
                                    .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                            }
                        } else {
                            ProgressView().padding(32)
                            Text(model.running ? "Loading secure pairing..." : "Companion is not running.")
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                Divider()
                Label("End-to-end encrypted", systemImage: "lock.shield")
                    .font(.caption).foregroundStyle(.secondary)
                Text("Render Free may take about a minute to wake. Reconnection does not require another QR.")
                    .font(.caption).foregroundStyle(.secondary)
                if model.connection != "online" && !model.diagnostic.isEmpty {
                    Text(model.diagnostic).font(.caption).foregroundStyle(.secondary)
                        .textSelection(.enabled)
                }
            }.multilineTextAlignment(.center).padding(12)
        }
    }

    private var settings: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Companion settings").font(.title2.bold())
            Text("Relay address").font(.headline)
            TextField("wss://relay.example", text: $model.relay).textFieldStyle(.roundedBorder)
            Text("Changing relay creates a new pairing. The app uses its own desktop profile; terminal profiles are untouched.")
                .font(.caption).foregroundStyle(.secondary)
            Text("Additional CLI folder").font(.headline)
            HStack {
                TextField("Optional bin directory", text: $model.toolsDirectory).textFieldStyle(.roundedBorder)
                Button("Browse...") { model.chooseDirectory(forTools: true) }
            }
            Text("For tools installed through nvm or a custom location, select the folder containing the CLI. Terminal-only environment variables are not automatically imported.")
                .font(.caption).foregroundStyle(.secondary)
            if let error = model.error { Text(error).foregroundStyle(.orange).textSelection(.enabled) }
            HStack {
                Button("Reset Pairing...") { model.applySettings(reset: true) }
                Spacer()
                Button("Done") { showSettings = false }
                Button("Apply & Restart...") { model.applySettings() }
            }
        }.padding(24).frame(width: 530)
    }

    private func qrImage(_ text: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "L"
        guard let output = filter.outputImage,
              let image = CIContext().createCGImage(output.transformed(by: CGAffineTransform(scaleX: 6, y: 6)),
                                                    from: output.extent.applying(CGAffineTransform(scaleX: 6, y: 6))) else { return nil }
        return NSImage(cgImage: image, size: .zero)
    }
}
