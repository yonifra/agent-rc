import Foundation
import Vision

// AC: Native startup must load secure storage, not merely keep the process alive.
// Behavior: Inspect the real simulator screenshot for the ready state and runtime errors.
// @category: e2e
// @dependency: iOS simulator screenshot, Apple Vision
// @complexity: low
// ROI: 8
guard CommandLine.arguments.count == 2 else {
    fputs("Usage: check-ios-startup.swift <screenshot.png>\n", stderr)
    exit(2)
}

do {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1]))
        .perform([request])
    let text = (request.results ?? [])
        .compactMap { $0.topCandidates(1).first?.string }
        .joined(separator: " ").lowercased()
    let errors = ["exception", "entitlement", "has failed", "dismiss message", "loading identities"]
    guard text.contains("no computers paired"), text.contains("pair host"),
          !errors.contains(where: { text.contains($0) }) else {
        fputs("iOS did not reach a clean, secure-storage-ready screen:\n\(text)\n", stderr)
        exit(1)
    }
    print("iOS rendered the unpaired-host screen without a runtime error.")
} catch {
    fputs("Could not inspect the iOS startup screenshot: \(error)\n", stderr)
    exit(1)
}
