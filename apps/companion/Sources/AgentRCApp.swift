import AppKit
import SwiftUI

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let model = CompanionModel.shared
        if model.stopping { return .terminateCancel }
        if model.activeSessions > 0 &&
            !model.confirm("Quit Agent RC?", detail: "Quitting stops this app's \(model.activeSessions) managed sessions, including active work. Close the window instead to leave them running.", action: "Quit & Stop Sessions") {
            return .terminateCancel
        }
        guard model.running else { return .terminateNow }
        model.shutdown { NSApp.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }
}

@main
struct AgentRCApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) var delegate
    @StateObject private var model = CompanionModel.shared

    var body: some Scene {
        Window("Agent RC Companion", id: "companion") {
            CompanionView(model: model).preferredColorScheme(.dark)
        }
        .defaultSize(width: 940, height: 740)
        .commands {
            CommandGroup(replacing: .newItem) {}
        }
        MenuBarExtra("Agent RC", systemImage: "terminal") {
            CompanionMenu(model: model)
        }
    }
}

private struct CompanionMenu: View {
    @ObservedObject var model: CompanionModel
    @Environment(\.openWindow) private var openWindow
    var body: some View {
        Text(model.statusLabel)
        Text("\(model.activeSessions) active sessions")
        Divider()
        Button("Open Companion") {
            openWindow(id: "companion")
            NSApp.activate(ignoringOtherApps: true)
        }
        Button("Quit Agent RC...") { NSApp.terminate(nil) }
    }
}
