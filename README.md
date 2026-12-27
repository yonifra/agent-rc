<h1 align="center">
  <img src="docs/images/banner.svg" width="100%" alt="Agent RC — Your desk. Within reach.">
</h1>
<p align="center"><strong>Review edits and send follow-ups from your phone while your coding agent runs on your Mac.</strong></p>

<p align="center">
  <a href="https://play.google.com/apps/internaltest/4701523665871815063"><img alt="Android: internal testing" src="https://img.shields.io/badge/Android-internal%20testing-83e9ac?style=flat-square&amp;logo=android&amp;logoColor=83e9ac&amp;labelColor=10261c"></a>
  <a href="#build-the-phone-app"><img alt="iOS: simulator preview" src="https://img.shields.io/badge/iOS-simulator%20preview-8ac8ff?style=flat-square&amp;logo=apple&amp;logoColor=8ac8ff&amp;labelColor=10261c"></a>
  <a href="#native-macos-companion-preview"><img alt="SwiftUI companion for macOS 13.5 or newer" src="https://img.shields.io/badge/SwiftUI-macOS%2013.5%2B-83e9ac?style=flat-square&amp;logo=swift&amp;logoColor=83e9ac&amp;labelColor=10261c"></a>
  <a href="apps/mobile/package.json"><img alt="React Native 0.86" src="https://img.shields.io/badge/React%20Native-0.86-8ac8ff?style=flat-square&amp;logo=react&amp;logoColor=8ac8ff&amp;labelColor=10261c"></a>
  <a href="#render-free-testing"><img alt="Render: test relay" src="https://img.shields.io/badge/Render-test%20relay-83e9ac?style=flat-square&amp;logo=render&amp;logoColor=83e9ac&amp;labelColor=10261c"></a>
</p>

<p align="center">
  <a href="#quick-start"><b>Quick start</b></a> &nbsp;·&nbsp;
  <a href="#supported-tools">Supported tools</a> &nbsp;·&nbsp;
  <a href="#privacy">How it works</a> &nbsp;·&nbsp;
  <a href="#development">Development</a> &nbsp;·&nbsp;
  <a href="#render-free-testing">Test relay</a>
</p>

<div align="center">
<table>
  <tr>
    <td align="center"><img src="store/google-play/screenshots/04-pair-your-computer.png" width="210" alt="Scan a QR invitation or paste a pairing code"></td>
    <td align="center"><img src="store/google-play/screenshots/01-connected-sessions.png" width="210" alt="Copilot and Codex sessions grouped by project"></td>
    <td align="center"><img src="store/google-play/screenshots/02-conversation-and-draft.png" width="210" alt="A Copilot reply and an unsent follow-up draft"></td>
    <td align="center"><img src="store/google-play/screenshots/03-review-permission.png" width="210" alt="A Codex permission request with Allow once and Deny actions"></td>
  </tr>
  <tr>
    <td align="center"><b>🔗 Pair your Mac</b><br><sub>Scan a private invitation</sub></td>
    <td align="center"><b>🗂️ Find a session</b><br><sub>Choose a project and tool</sub></td>
    <td align="center"><b>✍️ Draft a follow-up</b><br><sub>Type or dictate, then send</sub></td>
    <td align="center"><b>✅ Review an edit</b><br><sub>Allow once or deny</sub></td>
  </tr>
</table>
<sub>Native Android screenshots from the <a href="store/google-play/screenshots">Play gallery</a>. The <a href="scripts/store-screenshot-host.ts">fixture</a> supplies example replies; the app, pairing and permission controls are real.</sub>
</div>

## 📱 Away from your desk

- **Switch projects.** Save up to 16 host profiles on your phone and browse up to 32 sessions per companion. Each profile pairs with one phone.
- **Read at your own pace.** Scroll up to pause auto-scroll, then tap the down arrow to catch up with streaming output.
- **Dictate a follow-up.** Dictation creates an editable draft, never sends it, and runs on-device unless you choose **Allow cloud speech** for that conversation.
- **Act on a request.** Answer supported questions, allow or deny a tool action, or interrupt the current turn. A request resolved in the Mac terminal can't be answered again on your phone.
- **Know when to check in.** Get haptic alerts while the app is open. Optional background alerts carry generic activity, never prompts or approvals.
- **Step offline.** Work continues on the Mac. The phone fetches fresh state before enabling controls again and doesn't automatically resubmit unconfirmed instructions.

> [!IMPORTANT]
> **Pre-release.** Agent RC starts new sessions in folders you choose. It doesn't attach to existing terminals or provide a remote shell. Keep the Mac awake and the companion running. **Quitting the companion stops its managed processes**; saved conversations reopen as history.

<a name="quick-start"></a>

## 🚀 Quick start

1. **Get the app.** Invited Android testers can open the [Google Play invitation](https://play.google.com/apps/internaltest/4701523665871815063) with their selected account. Otherwise, [build a native client](#build-the-phone-app). The iOS preview targets the simulator.
2. **Start a session.** Install and sign in to a [compatible CLI](#supported-tools) on your Mac. Open the [macOS companion](#native-macos-companion-preview), choose a folder and tool, then click **Start Session**. The shared test relay doesn't require a Render account.
3. **Pair once.** On your phone, tap **Pair host → Scan pairing code** within five minutes. If you're using the terminal companion, you can paste its code and tap **Inspect pasted code** instead. Verify the computer and relay, then choose **Pair this computer**. Never share the invitation.
4. **Open the project and session.** When it's ready, try: *“Summarize the changes in this project without editing anything.”*

**No phone or provider account handy?** [Try the local relay](#local-relay) with a simulated phone and coding tool.

<a name="native-macos-companion-preview"></a>

### 🖥️ Native macOS companion preview

Build on **macOS 13.5+** with Xcode command-line tools, Node.js 24 LTS (24.3+) and npm. From the repository root:

```sh
npm ci
npm run companion:build
open "dist/companion/Agent RC Companion.app"
```

The [companion build](.github/workflows/companion.yml) bundles Node and the host for the build machine's architecture. The packaged app doesn't need a separate Node installation or tunnel. It's ad-hoc signed for development, **not notarized**. Don't bypass Gatekeeper.

Closing the window leaves the menu-bar app running. If a CLI is missing, set **Companion settings → Additional CLI folder** to its `bin` directory and choose **Apply & Restart**. Restarting stops the app's sessions. The app doesn't load your shell's environment or start at login.

<details>
<summary><strong>Terminal setup: persistent profile or one-off tunnel</strong></summary>

After `npm ci`, start a new Copilot session in this repository. Replace `$PWD` with an absolute project path to work elsewhere. Repeat `--session` for additional sessions.

```sh
npm run host -- --profile render-test \
  --relay wss://agent-rc-relay-test.onrender.com \
  --session "copilot=$PWD"
```

Keep the same profile and relay URL to reconnect without a new QR. The desktop app has a separate `desktop` Keychain profile and needs its own pairing. Persistent host credentials require macOS; Windows and Linux aren't supported for persistent installations.

For a disposable test, use the wireless launcher instead:

```sh
brew install cloudflared
npm run wireless -- --check
npm run wireless -- --session "copilot=$PWD" --session "codex=$PWD"
```

`--check` verifies public HTTPS and WSS without launching a coding tool. The launcher starts a local relay, a public Cloudflare Quick Tunnel and a companion in `--ephemeral` mode. Without `--session` it opens a new Copilot session in this repo. Each launch needs a fresh QR and saves neither trust nor history. **Ctrl+C** stops the launcher's own services.

Local controls share the phone's pending requests:

```text
sessions
show <session-id>
send <session-id> <instruction>
interrupt <session-id>
respond <session-id> <request-id> <choice-id>
answer <session-id> <request-id> {"field":"value"}
```

</details>

<a name="supported-tools"></a>

## 🧰 Supported tools

All four [adapters](packages/host/src/harness.ts) support conversation, idle follow-ups, interruption and permission requests. Version checks accept later patches **only within the listed major and minor series**.

| CLI | Accepted versions | Connection | Questions and approvals |
| --- | --- | --- | --- |
| GitHub Copilot · `copilot` | `1.0.x` from `1.0.91` | ACP | Permission choices and forms |
| Gemini · `gemini` | `0.46.x` | ACP | Permission choices and forms |
| Codex · `codex` | `0.154.x` | Experimental stdio app-server | Execution and file approvals, structured questions |
| Claude Code · `claude` | `2.1.x` from `2.1.208` | Streaming CLI | Tool permissions; answer conversational questions with a follow-up |

Agent Client Protocol (ACP) forms accept text, string choices and booleans. Unsupported forms aren't silently approved. Complete provider authentication on the Mac.

<a name="privacy"></a>

## 🔐 How it works

```mermaid
flowchart LR
    Phone["Phone<br/>React Native + Expo"] <-->|WSS| Relay["WebSocket relay"]
    subgraph Mac["Your Mac"]
        Host["Companion"] <-->|stdio| CLI["Coding CLI"]
        CLI <--> Project[("Project files")]
    end
    Relay <-->|WSS| Host
```

The phone and companion encrypt conversations and controls end to end. The relay sees metadata such as addresses, room IDs, public keys, traffic size and timing, push tokens and event categories. It can interrupt delivery but can't read prompts or approvals.

| Location | What's stored |
| --- | --- |
| Phone | Expo SecureStore holds the private key, paired identities and drafts. |
| Mac | Keychain holds pairing credentials. Bounded history is **local plaintext** under `~/.agent-rc`. The mobile view is limited to 200 messages or about 500 KB per session. |
| Relay | Routing and push registrations live in memory on one instance. Restarting it requires endpoints to rejoin, not a new coding session. |

**Lost a phone?** Use **Companion settings → Reset Pairing** on the Mac. This stops the app's sessions and creates a new invitation. For the CLI, stop the profile and rerun its original command with `--reset-pairing`. If saving trust fails, check Keychain before assuming revocation succeeded.

On a connected phone, **Revoke this phone on the host** ends future access without cancelling work already submitted. **Forget saved pairing** only removes the local entry.

> [!WARNING]
> The [protocol](packages/core/src/crypto.ts) uses TweetNaCl authenticated boxes with pinned peer keys. It hasn't had an independent security audit and doesn't provide forward secrecy if endpoint keys are later compromised. Relay encryption doesn't cover compromised devices or the coding provider's own processing.

<a name="development"></a>

## 🛠️ Development

| Layer | Built with |
| --- | --- |
| 📲 [Phone app](apps/mobile) | React Native · Expo · TypeScript |
| 🖥️ [Companion](apps/companion) | SwiftUI on macOS · [Node.js host](packages/host) · TypeScript |
| 🔌 [Relay](packages/relay) | Node.js · WebSockets · optional Expo push |
| 📦 [Tooling](package.json) | npm workspaces · esbuild · Docker · GitHub Actions |

<a name="local-relay"></a>

### 🧪 Try the relay without a provider account

With Node.js 24.3+ and npm, run `npm ci` at the root, then use two terminals:

```sh
# Terminal 1
npm run relay
```

```sh
# Terminal 2
npm run smoke:relay -- --relay ws://127.0.0.1:8787
```

The [smoke check](scripts/smoke-relay.ts) pairs a simulated phone, exchanges two messages across a reconnect and revokes access. Look for **one launch and two sends**: retrying the first command didn't repeat the work. No model calls or Keychain writes are involved. Stop the relay with **Ctrl+C**.

<details>
<summary><strong>See a successful local run</strong></summary>

<p align="center">
  <img src="docs/images/terminal-relay-check.png" width="640" alt="Local relay on port 8787: the smoke check verifies HTTP health, WebSocket upgrade, encrypted pairing, two replies, reconnect, deduplication and revocation.">
  <br>
  <sub>Real command output from Windows with Node.js 22.17, shown in a terminal-style frame. Use Node.js 24.3+ for development.</sub>
</p>

</details>

<a name="build-the-phone-app"></a>

### 📲 Build the phone app

Use the Android SDK for Android or Xcode and CocoaPods on macOS for iOS. Speech recognition requires a **native development build**, not Expo Go. Choose one target after `npm ci`:

```sh
npm run android --workspace @agent-rc/mobile
npm run ios --workspace @agent-rc/mobile
```

Use `npm run mobile` to restart Metro for an installed development client. For manual pod installation after prebuild, run `pod install` from `apps/mobile/ios`. For a local relay, use `ws://10.0.2.2:8787` from the Android emulator or `ws://127.0.0.1:8787` from the iOS simulator. Physical phones need a reachable `wss://` endpoint.

The [native builds workflow](.github/workflows/native.yml) produces a debug-signed ARM64 Android preview APK or an iOS simulator app on demand. A physical iPhone needs separate signing and provisioning. Switching from a sideloaded APK to Play may require uninstalling the old copy, which removes local pairings and drafts.

<a name="render-free-testing"></a>

### ☁️ Render Free testing

The macOS app defaults to `wss://agent-rc-relay-test.onrender.com`. This is a WebSocket service, **not a browser demo**. The [Render Blueprint](render.yaml) defines one free Docker instance in Frankfurt with manual deployments. It can sleep after 15 idle minutes. Allow time for a cold start and wait for the host to rejoin before using controls; don't reset pairing to fix a slow wake.

```sh
npm run smoke:relay -- --relay wss://agent-rc-relay-test.onrender.com
```

The check allows up to three minutes. It doesn't certify physical devices, recovery after a real redeploy, or background push. See the [connectivity plan](docs/persistent-connectivity-plan.md) for rollout criteria.

<details>
<summary><strong>Host a relay with Docker or Render</strong></summary>

```sh
docker build -t agent-rc-relay .
docker run --rm -p 127.0.0.1:8787:8787 agent-rc-relay
```

Put TLS in front of the [container](Dockerfile) for remote access. Forward WebSocket upgrades at `/relay` and health checks at `/healthz`. Keep **one instance**: both endpoints must reach the same room, and per-client sticky sessions aren't enough.

The [relay](packages/relay/src/server.ts) allows 128 connections, 256 rooms and 10 new room registrations per hour per observed source address. Disconnected rooms expire after 24 hours of inactivity. Behind a proxy, several users may share one address.

On Render, create a Blueprint from `main`, review the [free limits](https://render.com/docs/free) and deploy a checked commit. Use the assigned hostname for the smoke check and host profile. Use [manual deployment](https://render.com/docs/deploys#manual-deploys) for updates. Avoid keepalive jobs. Paid compute alone doesn't persist routing or push registrations.

</details>

## ⚙️ Environment variables

No `.env` file is required for the local relay check. Keep credentials in the hosting platform or protected CI environment, never in Git.

| Variable | Purpose |
| --- | --- |
| `HOST`, `PORT` | Relay listen address and port. The CLI defaults to loopback on port 8787; Docker listens on all container interfaces. |
| `DISABLE_PUSH` | Set to `1` to turn off remote push delivery. |
| `EXPO_ACCESS_TOKEN` | Relay credential for Expo enhanced push security. |
| `EXPO_PUBLIC_EAS_PROJECT_ID` | Override the Expo project ID in the [native config](apps/mobile/app.config.ts). |
| `GOOGLE_SERVICES_FILE` | Path to the Android Firebase client configuration for a native build. |

Background alerts require notification permission, **Computer settings → Enable background alerts**, and operator-configured Expo credentials for APNs or FCM. Android also needs Firebase client configuration. Background delivery is best effort and not verified for the test deployment.

<details>
<summary><strong>🤖 Google Play internal releases and signing variables</strong></summary>

The [Play workflow](.github/workflows/play.yml) runs from `main` in the `google-play` environment for `com.yonifra.agentrc`. It builds an upload-key-signed APK and AAB, verifies the artifacts, and optionally uploads to the internal track only. Complete initial registration, Play App Signing and the first manual upload in Play Console. Back up the upload key and password separately.

| Variable | Purpose |
| --- | --- |
| `AGENT_RC_PLAY_RELEASE`, `ANDROID_VERSION_CODE` | Require release signing and a unique Android version code. CI uses run number × 100 + run attempt. |
| `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_STORE_FILE` | Protected keystore secret and temporary file path restored by CI. |
| `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD` | Upload keystore and key credentials. |
| `ANDROID_GOOGLE_SERVICES_JSON` | Protected Firebase client configuration restored during the build. |
| `GOOGLE_WORKLOAD_IDENTITY_PROVIDER`, `GOOGLE_PLAY_SERVICE_ACCOUNT` | Google OIDC federation and the app-specific publishing account. |
| `PLAY_ACCESS_TOKEN`, `PLAY_ROLLOUT` | Short-lived publisher token and internal rollout selection passed by the workflow. |

Restrict federation to this repository, `main` and the `google-play` environment. Grant only testing-release access for this app. No service-account JSON key is needed.

```sh
# Build only
gh workflow run play.yml --ref main -f upload=false
# Replace the internal draft
gh workflow run play.yml --ref main -f upload=true
# Publish to the existing internal testers
gh workflow run play.yml --ref main -f upload=true -f rollout=true
```

</details>

<details>
<summary><strong>📸 Reproduce the Android gallery</strong></summary>

Use a fresh disposable emulator with the release APK installed. Substitute its ADB port and serial below. The [capture script](scripts/store-screenshots.py) changes the emulator's resolution and density and drives native accessibility controls. Never publish the temporary pairing file.

```sh
# Terminal 1: stop with Ctrl+C after capture
mkdir -p .playwright-mcp
npm exec -- tsx scripts/store-screenshot-host.ts --output .playwright-mcp/store-pairing.json

# Terminal 2: pair within five minutes
python3 scripts/store-screenshots.py --adb-port 5038 --serial emulator-5580 \
  --pairing .playwright-mcp/store-pairing.json --output store/google-play/screenshots
```

To exercise streaming, scrolling, alerts and keyboard layout, add `--exercise` to both commands and choose a separate output directory. To regenerate the original branding on macOS, run `xcrun swift scripts/generate-branding.swift`.

</details>

## 🗂️ Project structure

```text
agent-rc/
├── apps/
│   ├── mobile/       Expo app: pairing, conversations, speech and alerts
│   └── companion/    SwiftUI window and menu-bar controls
├── packages/
│   ├── core/         Shared protocol, encryption and phone client
│   ├── host/         CLI adapters, session controller and Keychain profiles
│   └── relay/        WebSocket routing and optional Expo push
├── scripts/          Builds, wireless launcher, smoke checks and screenshots
├── spikes/           Harness probes and Python tests
├── store/            Google Play listing and artwork
├── docs/             Design decisions, rollout plans and README images
├── Dockerfile        Relay container image
└── render.yaml       Render Blueprint for the free test relay
```

## 🤝 Contributing

Start with the [glossary](CONTEXT.md) and [mobile harness plan](docs/mobile-harness-plan.md). Keep changes focused and include a regression test for behavior changes. After `npm ci`, run the [CI checks](.github/workflows/ci.yml):

```sh
npm run typecheck
npm test
npm run build
npm run export --workspace @agent-rc/mobile
python3 -m unittest discover -s spikes -p 'test_*.py'
```

`npm run build` bundles the host and relay, not the native apps. Normal tests use controlled adapters. The optional `npm run smoke:live -- --harness copilot` runs a real CLI and **can consume provider credits**.

## 📄 License

This repository includes no license granting permission to redistribute the code.

<p align="center">
  <img src="store/google-play/icon.png" width="48" alt="Agent RC app icon"><br>
  <a href="#quick-start">Back to quick start ↑</a>
</p>
