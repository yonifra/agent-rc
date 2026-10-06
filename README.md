# Agent RC

An Android/iOS React Native app for controlling explicitly connected coding
sessions on your own Mac. The companion runs the harnesses; the relay forwards
encrypted messages and cannot read the conversation or approvals.

This is a pre-release implementation, not a generally available hosted product.
The shared [Render relay](#render-free-testing) is for testing. The existing
[planning record](docs/mobile-harness-plan.md) separates runtime evidence from
release requirements.

## Other users, computers, and distribution readiness

The architecture supports independent developers sharing one relay, each
controlling only their own computers. It is not tied to the original developer's
Mac or AI-provider account. Each companion creates its own identity and pairing
credentials; the phone pairs with that computer using its own QR invitation.
Relay routing is authenticated and conversation/control payloads are end-to-end
encrypted. Knowing the public relay URL does not grant access to another user's
sessions. Never distribute an existing user's Keychain profile or pairing code
as shared application configuration.

Another tester needs the mobile app, the companion on their own computer, and
their own authenticated, supported coding-harness installation. They can use the
same `wss://agent-rc-relay-test.onrender.com` endpoint without a Render account,
hosting credentials, or a personal tunnel. Today, the repository is private and
companion setup is developer-oriented: provide authorized source access or a
properly packaged companion. A Play invitation alone is not a complete install.

### Current compatibility boundaries

| Scenario | Current boundary |
| --- | --- |
| Independent users with their own Macs and Android phones | Native macOS companion preview or source CLI, with separately installed/authenticated harnesses; broad multi-user reliability is not yet established. |
| One phone controlling several computers | Up to 16 paired host profiles. |
| Several phones controlling one host profile | Not supported; each profile accepts one phone. |
| Sessions on one companion | Up to 32 explicitly managed sessions. |
| Windows/Linux companion | Persistent credential storage is macOS-only; ephemeral development mode is not a supported persistent installation. |
| iPhone distribution | iOS source/simulator support exists; physical-device signing, distribution and certification remain separate release work. |
| Existing ordinary terminal sessions | No automatic discovery or universal takeover yet; the current companion launches explicitly selected managed sessions. |

The current Android build is available only to selected
[internal testers](#internal-tester-installation), not through a public launch.
Computers must remain awake and the companion must keep running. Working on one
setup does not guarantee compatibility with every device, network or harness.

### Gates before broader distribution

- **Installation and onboarding:** the native companion preview packages its
  backend/runtime and adds project selection and QR pairing. Developer ID signing,
  notarization, external downloads, login startup and provider setup still need
  completion before a normal user-facing release.
- **Multi-user reliability:** exercise independent users concurrently, network
  recovery, revocation, app/companion version compatibility, and rate limits
  behind Render's proxy and shared office networks. Preserve per-user routing
  and never replay unconfirmed work automatically.
- **Operations:** provide always-on hosting, durable relay control metadata,
  monitoring and configured background push. Paid Render compute removes idle
  sleeping; it does not by itself persist state, fix multi-instance message
  routing, complete FCM setup or establish production readiness.
- **Release readiness:** complete an independent security review, Play listing
  and privacy/app-content declarations, and a documented supported OS/harness
  matrix.

The next distribution milestone is a small invited beta with a few independent
users on their own Macs and networks. They should be able to install, pair and
use the app without the operator's credentials or hands-on command editing.
Check real cold-start/redeploy recovery and physical-phone controls before the
paid upgrade; do not treat a successful synthetic relay check as that sign-off.
See the [persistent connectivity and discovery plan](docs/persistent-connectivity-plan.md)
for the staged implementation.

## Native macOS companion preview

Open **Agent RC Companion.app**, choose a project folder and coding tool, then
click **Start Session**. Scan the app's QR from **Pair host** on your phone.
There is no terminal command, Node installation, local relay or Cloudflare tunnel
required to **run the packaged app**. It uses the shared Render test endpoint by
default. The selected coding CLI must still be installed, signed in and compatible
with the [managed adapters](#companion-behavior).

The companion provides a native SwiftUI window, a menu-bar entry, per-session
status/stop controls, secure pairing, and relay/CLI-path settings. Closing the
window leaves it running; quitting explicitly stops its managed processes after
confirmation. Keep the Mac awake. It does not install a login agent, discover
existing terminal sessions, or automatically restart projects after app restart.

The app uses a separate **`desktop` Keychain profile** and never replaces the
terminal's `render-test` profile. Pair once for this new profile. Subsequent app
launches retain the phone identity; old conversations are history, not live
processes. Resetting pairing or changing relay requires confirmation and stops
this app's sessions. It never stops unrelated CLI/companion profiles.

If a CLI cannot be found, choose its **bin directory** under **Companion settings
-> Additional CLI folder**, then apply/restart. Common Homebrew, `~/.local/bin`,
`~/.npm-global/bin` and Volta locations are included. nvm/custom installations may
need this setting. Authentication stored by the coding tool can be reused, but
terminal-only environment variables are not silently sourced or imported.

### Build and open locally

On macOS 13.5 or later, with Xcode command-line tools and repository dependencies:

```sh
npm ci
npm run companion:build
open "dist/companion/Agent RC Companion.app"
```

The build produces the `.app` and `Agent-RC-Companion-macos-<arch>.zip` under
`dist/companion`. It downloads a checksum-pinned official Node 24 runtime, bundles
the existing host and native Keychain module, includes third-party notices, and
uses the current Mac's architecture. To keep the app beyond a build directory,
copy it into your user Applications folder; do not replace a running copy.
The **macOS companion** GitHub Actions workflow builds and uploads the same
preview archive and exercises its backend independently of a system Node.

**Distribution limit:** this preview is ad-hoc signed for local development,
not Developer ID signed or notarized. It is not yet a frictionless download for
other users. Do not disable Gatekeeper or remove quarantine as a workaround:
normal external distribution requires the owner's Apple Developer signing and
notarization setup. Intel and Apple Silicon require matching build artifacts;
only the architecture actually exercised should be called verified.

## Run from source

Use Node 24 LTS (24.3 or later), npm, and the harness CLI you want to connect.

### One-command wireless testing on your Mac

Once dependencies and `cloudflared` are installed (`npm ci` and
`brew install cloudflared`), start everything in one terminal:

```sh
npm run wireless

# Choose a different project or connect multiple explicitly managed sessions:
npm run wireless -- --session copilot=/absolute/project --session codex=/another/project

# Check public connectivity without starting a harness:
npm run wireless -- --check
```

The launcher selects a supported Node from your PATH or standard Homebrew
locations, starts an isolated relay on a free loopback port, opens a temporary
public Cloudflare Quick Tunnel, verifies HTTPS **and** WSS, and starts the
companion with the correct QR code. With no `--session`, it starts a **new
Copilot session in this repository**; it does not attach to an existing CLI.
Use `--name "My Mac"` to choose the host name.

On your phone, select **Pair host**, scan the fresh QR within five minutes and
open the newly paired host. Wi-Fi or cellular works; USB and shared Wi-Fi are
not required. Keep this one terminal open and your Mac awake. **Ctrl+C stops
only this launcher's services**, not any manually started relay or companion.
If a child service exits, the launcher stops rather than silently creating a
replacement coding session. You can stop the old manual terminals yourself
once any work in them has finished.

This quick-start mode deliberately uses `--ephemeral`: every launch has a new
tunnel URL and requires pairing again, without changing saved Keychain profiles.
Pairing and history are not saved across restarts. The generated URL is public,
but the relay still requires pairing capabilities and routes end-to-end encrypted
messages. This is a development/testing shortcut, not an always-on hosted service.
Background push is opt-in and requires the operator credentials described under
[Dictation and notifications](#dictation-and-notifications); starting the launcher
alone does not enable it.

### Manual startup and native development

```sh
npm ci
npm run typecheck
npm test
npm run build

# Local development relay. Production connections require wss://.
npm run relay

# In another terminal: explicitly launch one or more managed sessions.
npm run host -- --relay ws://127.0.0.1:8787 \
  --session copilot=/absolute/path/to/project

# Native development builds; Xcode or the Android SDK is required.
npm run ios --workspace @agent-rc/mobile
npm run android --workspace @agent-rc/mobile
```

The app requires a **native development build**, not Expo Go, because speech
recognition uses a native module. Scan the companion's fresh QR code, review
the host identity, and select **Pair this computer**. The manual-code field is
available when a camera is unavailable.

For manual iOS dependency installation after prebuild, run
`cd apps/mobile/ios && pod install`. CocoaPods' `--project-directory` flag
alone does not change the working directory used by Expo autolinking in this
monorepo.

For a physical phone, deploy the relay behind HTTPS and supply its `wss://`
address to the companion. Loopback URLs are for local development only.
Android emulators use `ws://10.0.2.2:8787` to reach the development host;
physical devices need the hosted TLS endpoint.
Android's native network policy mirrors the core's four explicit local hosts
(`localhost`, `127.0.0.1`, `::1`, and `10.0.2.2`). It does not allow cleartext
traffic to other hosts or change TLS certificate trust.

Repeat `--session` to connect more harnesses. Session creation is deliberately
local: the mobile app is not a code editor or a general-purpose shell, and it
does not discover or take over unprepared processes.

### Native artifacts

The **Native builds** GitHub Actions workflow builds a standalone ARM64 Android
preview APK and/or an ad-hoc-signed iOS simulator application. It runs on demand,
not on every push. Download artifacts from the selected workflow run.
Xcode supplies the simulator's Keychain entitlements and local ad-hoc signing;
no Apple account or certificate is used. Its startup check inspects the rendered screen for
secure-storage errors instead of checking process liveness alone.

The Android preview uses the template's **public debug signing key** and is
not an app-store release. Physical iPhone installation requires Apple signing
and provisioning; a simulator artifact is not a substitute. The workflow does
not create accounts, upload to stores, or accept release agreements.

### Internal tester installation

Internal testers use the [Google Play invitation](https://play.google.com/apps/internaltest/4701523665871815063).
Open it with a Google account on a selected tester list, accept the invitation,
then follow the Play installation link. Internal testing is not a public search
listing; production remains inactive. Existing selected tester lists are managed
in Play Console, not added automatically by the publishing workflow.

Version **0.2.0 (1101)** is available to internal testers, with smoother streaming,
distinct message roles, grouped sessions and a keyboard-safe icon composer.
Foreground completion/input alerts include haptic feedback; background push
still requires the owner's FCM V1 credential in Expo.
The English store listing, feature graphic and four screenshots are saved, but
Google currently blocks submission for review until the owner completes the
remaining dashboard setup (privacy
policy, app-content declarations, category and contact details). Until setup and
review are complete, Play shows `com.yonifra.agentrc (unreviewed)`. This does not
prevent the active internal release from being installed.

Play App Signing uses a different certificate from downloaded upload-key-signed
APKs. If Android reports a signature conflict after sideloading, switching to
the Play version requires uninstalling that sideloaded copy first; this removes
local pairings and drafts, so pair the computer again afterward.

### Store assets

Store copy and artwork live in `store/google-play`; native icons live in
`apps/mobile/assets`. The original vector artwork is reproducible on macOS:
`xcrun swift scripts/generate-branding.swift`.

Store screenshots use the **real Android release app**, not rendered mockups.
Only the harness adapter supplies synthetic, explicitly labeled example content;
pairing, encryption, session state, drafts and permission responses remain real.
With a fresh disposable emulator and the release APK already installed, run:

```sh
mkdir -p .playwright-mcp
# Terminal 1: short-lived, private invitation; stop with Ctrl+C after capture.
npm exec -- tsx scripts/store-screenshot-host.ts --output .playwright-mcp/store-pairing.json
# Terminal 2: use the dedicated emulator and its ADB server.
python3 scripts/store-screenshots.py --adb-port 5038 --serial emulator-5580 \
  --pairing .playwright-mcp/store-pairing.json --output store/google-play/screenshots
```

The capture script changes only the selected emulator's resolution/density to
1080x1920, forwards the local fixture port, and exercises native controls through
their accessibility labels. No AI provider calls or real code edits occur.
Invitations expire after five minutes; restart the fixture if pairing expires.
Never capture private conversations for store assets.

For the deterministic native interaction exercise, add `--exercise` to **both**
commands and choose a separate output directory. It checks paused-stream reading
position, automatic following after scrolling down, completion/input alerts, and
composer bounds above the portrait and landscape keyboards. The signed 1101 APK
passed this exercise at 360dp width; it does not establish FCM background delivery.

The original icon and feature graphic are labeled as AI-assisted artwork in
Play Console. Screenshots are unmodified native captures, not AI-rendered UI.

### Google Play release builds

The Android package is **`com.yonifra.agentrc`**. The iOS bundle identifier is
unchanged. The separate **Google Play internal release** workflow produces an
upload-key-signed AAB and APK, rather than reusing the debug-signed preview.
It runs only from `main`, is serialized, and uses the `google-play` GitHub
environment. Configure required reviewers on that environment when supported
by the repository's GitHub plan.

For this installation, the upload-key backup is
`~/.agent-rc/signing/com.yonifra.agentrc-upload.p12` (private file permissions).
Its password is in macOS Keychain under service `agent-rc-play-upload`, account
`com.yonifra.agentrc`; it is not in Git or logs. Back up both securely.
The upload certificate's SHA-256 is
`7e84955f7ece0ff18c291325031a889a0f618e6fcf6606fec894c4665f029914`.
The dedicated Google project is `agent-rc-play-726718`, with billing disabled.
The current GitHub plan does not support required reviewers on this private
repository; manual dispatch, the `main` deployment-branch rule, and the
repository/workflow-specific OIDC condition are enforced instead.
This repository uses GitHub's immutable OIDC subject:
`repo:yonifra@726718/agent-rc@1402833769:environment:google-play`.
When configuring another repository, inspect
`gh api repos/OWNER/REPO/actions/oidc/customization/sub` rather than assuming
the older name-only subject format.

The environment needs these secrets:

- `ANDROID_UPLOAD_KEYSTORE_BASE64`: base64 of the private upload keystore.
- `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, and
  `ANDROID_UPLOAD_KEY_PASSWORD`: the keystore's signing credentials.

For automated upload, also configure these environment variables:

- `GOOGLE_WORKLOAD_IDENTITY_PROVIDER`: the full Google OIDC provider resource.
- `GOOGLE_PLAY_SERVICE_ACCOUNT`: the app-specific publisher service account.

The Google project must enable the Google Play Developer and IAM Credentials
APIs. Restrict the provider to this repository's numeric owner/repository IDs,
`refs/heads/main`, and the `google-play` environment subject. Grant the
federated identity `roles/iam.workloadIdentityUser` only on the dedicated
service account. In Play Console, give that account testing-release access
only to Agent RC; do not grant production publishing or account-wide Admin.
No service-account JSON key is needed.

```sh
# Build signed artifacts for the first manual Console upload:
gh workflow run play.yml --ref main -f upload=false

# Later: build, verify, and save the latest internal draft through the API:
gh workflow run play.yml --ref main -f upload=true

# Publish the verified build to the existing internal tester lists:
gh workflow run play.yml --ref main -f upload=true -f rollout=true
```

Upload mode replaces the existing **internal draft**, preserving active releases.
`rollout=true` replaces the active internal release and publishes it only to
existing internal testers; neither mode touches production. If another release is
in review, the edit fails instead of cancelling that review. The API response's
version and SHA-256 must match the uploaded bundle before the edit is committed.
Draft status is the distribution gate; the publisher does not set the
rejected-app-only `changesNotSentForReview` flag on routine commits.
Initial app registration, terms, Play App Signing, and the first manual upload
must be completed in Play Console before API publishing can work.

`versionCode` is `workflow run number * 100 + run attempt`. New workflow runs
therefore use new codes; an old run cannot overwrite a newer internal release.
Manual builds set an unused `ANDROID_VERSION_CODE`. Expo's config plugin
preserves signing across prebuild and reads credentials only from the build
environment. Play builds fail if their upload key or version is missing.

Android SDK Build Tools provide `apksigner` for APK verification:

```sh
sdkmanager --install 'build-tools;37.0.0'
# Accept Google's SDK license only after reviewing it.
/opt/homebrew/share/android-commandlinetools/build-tools/37.0.0/apksigner \
  verify --verbose --print-certs path/to/app-release.apk
```

AABs use JAR signing, not `apksigner`. The workflow checks both formats against
the expected upload certificate and checks the APK's package/version before
offering the artifacts or uploading to Play.

## Companion behavior

The supported integration series are Copilot `1.0.91+` within `1.0.x`, Codex
`0.154.x`, Claude Code `2.1.208+` within `2.1.x`, and Gemini `0.46.x`. Other
series fail explicitly until their protocols are rechecked.

| Harness | Connection | Interaction |
| --- | --- | --- |
| Copilot | Managed ACP process | Conversation/activity, follow-ups when idle, cancellation, permission choices, supported ACP forms |
| Gemini | Managed ACP process | Same ACP controls, subject to working provider authentication |
| Codex | Managed stdio app-server | Conversation/activity, follow-ups, turn interruption, execution/file approvals and structured questions |
| Claude Code | Managed streaming CLI | Conversation/activity, follow-ups, interruption and explicit tool permissions |

ACP forms currently support text, string choices, and booleans. Unsupported
form types/constraints and URL-based authentication fail explicitly; they are
never silently approved. Ordinary conversational questions can be answered
with a follow-up. Codex's app-server remains an upstream experimental interface.

This does **not** claim attachment to an existing ordinary TUI. The companion
provides local controls over the same managed sessions used by the phone:

```text
sessions
show <session-id>
send <session-id> <instruction>
interrupt <session-id>
respond <session-id> <request-id> <choice-id>
answer <session-id> <request-id> {"field":"value"}
```

Local and mobile responses share the same one-use pending request. A stale,
expired, mismatched, or already-answered request is rejected. Follow-ups are
accepted when the harness is idle; unsupported live steering is not emulated.
Interrupts are bound to the specific active turn, so a delayed stop cannot
cancel newer work.

Phone suspension/disconnection does not stop work. Reopening performs a fresh,
authenticated handshake and retrieves host state before enabling controls.
Retries retain the original command identity and deadline; reconnecting does
not relaunch a harness. An unconfirmed instruction is never automatically
resubmitted.

**Stopping the companion stops its managed processes.** After a companion
restart, retained conversations are shown as ended history, not live sessions.
Explicit new `--session` launches receive new identities.

## Pairing, storage, and revocation

The companion keeps its identity, invitation, and bound phone public key in
**macOS Keychain**. The phone keeps its private key, paired identities, and
drafts in **SecureStore** (iOS Keychain / Android encrypted storage). Private
keys never cross the relay or appear in a pairing code.

The five-minute invitation pins the host's public key and binds the first
successful enrollment to the phone's public key. A different phone cannot
reuse an already-consumed invitation. Each host profile accepts one phone;
the app supports up to 16 hosts.

```sh
# Stop that companion profile first, then revoke its old phone and re-pair.
npm run host -- --reset-pairing --relay wss://relay.example \
  --session copilot=/absolute/project
```

Mobile **Revoke this phone** also persists revocation at the host and closes
the relay channel. **Forget saved pairing** only removes the phone's local
entry; it is not remote revocation. Revocation stops future remote access, not
work already submitted. Use local interruption to stop ongoing work.

If saving identity or revocation state fails, remote access is suspended.
Check Keychain and explicitly reset pairing rather than assuming revocation
was confirmed. No plaintext secret-file fallback is used.

Companion history lives in `~/.agent-rc` (directory mode `0700`, files `0600`).
It is endpoint-local plaintext, bounded and atomically replaced. The last
second of streaming history may not be persisted during a crash. Storage
failures are visible and disable new instructions. Mobile history is limited
to 200 messages / approximately 500 KB per session; truncation is displayed.
Initial/reconciliation snapshots are byte-budgeted; normal streaming uses
typed append/update deltas rather than repeatedly transferring the history.
Large pending-request lists are paged visibly to stay inside that budget.
Large drafts that a device's secure store rejects remain in the editor with
an explicit unsaved warning.

`--ephemeral` skips saved trust and history for disposable development. It is
never selected as an automatic fallback.

### Encryption boundary

Payloads use TweetNaCl's authenticated `box` construction
(X25519 / XSalsa20-Poly1305), pinned peer keys, fresh random nonces, explicit
sender/room binding, challenge-bound channels, and ordered sequence checks.
The authenticated handshake supplies host time for short command deadlines.
Mobile keys and nonces use native `getRandomValues`, never Expo's development
`getRandomBytes` fallback. Missing secure randomness fails closed.

The relay can see network addresses, opaque room identifiers, public keys,
traffic size/timing, push tokens and generic event categories. It cannot read
the session content or control payloads. It can still deny service.

This application protocol has **not received an independent security audit**.
Static endpoint keys do not provide forward secrecy against later endpoint-key
compromise. Endpoint compromise and the harness provider's normal processing
are outside relay encryption's protection.

## Dictation and notifications

The conversation uses a fixed composer above the keyboard. Streaming follows
the latest output with coalesced animated scrolling; scrolling up pauses it
until you scroll back to the bottom or tap the down-arrow. User messages have
green borders/backgrounds and `$ YOU` labels; agent output has blue borders
and `> AGENT` labels. Markdown remains selectable and terminal-styled.
Project groups and the session switcher keep navigation stable as job statuses
change. Icon controls retain descriptive accessibility labels; permission and
question choices keep their explanatory text beside the action icon.
The Android editor disables fullscreen IME extraction in landscape, and compact
keyboard layouts reserve space for the composer rather than navigation chrome.

Dictation inserts an editable draft and never sends it. On-device processing
is required by default; if unsupported, it fails without silently using a
cloud service. **Speech** options allow explicit consent to the device's speech
provider for that conversation. Audio is not recorded to a file or sent to the
relay. Language selection remains available because device/language support
varies.

Foreground completion/input alerts use authoritative session transitions and
command acknowledgements, with deduplication across reconnects and notification
sources. Native notification permission is requested on first connection.
Foreground alerts provide haptic feedback; Android's new `agent-activity-v2`
channel enables sound and vibration for background delivery. Device settings,
Do Not Disturb and hardware capabilities still control actual feedback.

Background notifications require configuration owned by the operator:

1. Configure an Expo project and APNs/FCM credentials.
2. Include the Android Firebase `google-services.json` in the native build.
   The Play workflow restores `ANDROID_GOOGLE_SERVICES_JSON` from its protected
   environment and deletes the runner copy afterward.
3. If Expo enhanced push security is enabled, provide the relay's
   `EXPO_ACCESS_TOKEN` through the hosting platform's secret store. Otherwise,
   the standard Expo push API uses the device's opaque push token.
4. In **Computer settings**, enable background alerts and grant native permission.
   Restart an older companion/relay with the updated `npm run wireless` command.

The relay CLI and wireless launcher now share the same push sender. Set
`DISABLE_PUSH=1` to disable remote delivery. Payloads contain only a generic
alert, an opaque room identifier and event category. They are best effort,
rate-limited per category, and never authorize an approval. Foreground alerts
remain usable when remote push is unavailable.

For this installation, Expo project `dd1e6ab4-3cdc-4820-ada5-01c628da75aa`
and Firebase Android app `1:541117046048:android:b11a8278364c5608cc8b45`
are configured; Firebase uses the existing `agent-rc-play-726718` project with
billing disabled. **The owner must still connect that project's FCM V1 server
credential in Expo before background push can be verified.** No server key is
committed to this repository or embedded in the app. Client configuration is
stored privately at `~/.agent-rc/notifications/google-services.json`.

## Host the relay

```sh
docker build -t agent-rc-relay .
docker run --rm -p 8787:8787 agent-rc-relay
```

Deploy that image on a container host supporting long-lived WebSockets. Put
TLS termination in front, route `/relay`, and use `/healthz` for health checks.
`PORT` defaults to `8787`; the image listens on `0.0.0.0`. Native clients
authenticate with first-frame capabilities, not cookies or URL query tokens.

The current relay is **single-instance** with in-memory routing. It admits
128 connections, 256 rooms, 10 registrations/hour per observed source address,
and bounded frames/queues. Idle rooms expire after 24 hours. A restart causes
endpoint rejoin; it does not lose running host work. Push registration is
renewed when the phone reconnects. Do not scale to multiple replicas without
shared message routing or room-based placement of **both** endpoints; ordinary
per-client sticky sessions are insufficient. Reverse-proxy source-address handling,
abuse controls, operating limits, and an independent security review remain
public-release gates.

No cloud subscription, paid deployment, or public endpoint is created by the
source setup. Hosting credentials and store-signing credentials do not belong
in this repository.

### Render Free testing

Render Free is the selected initial host. [`render.yaml`](render.yaml) defines
one Docker web service in Frankfurt, with `/healthz`, a public TLS hostname and
**manual deployments only**. It does not create a database, disk, paid worker,
preview environment or paid compute instance.

The test service is live at **`wss://agent-rc-relay-test.onrender.com`**.
On 2026-10-06, Render confirmed Free compute, Frankfurt, auto-deploy off and
deployed commit `c0809fb`. The public encrypted smoke check passed: health,
WebSocket upgrade, pairing, two synthetic replies, saved-identity reconnect,
command deduplication and revocation, with one harness launch. Physical-phone
acceptance and actual idle-sleep/redeploy recovery remain unverified; this is
not yet the paid-upgrade gate. The steps below also describe recreating the setup.

1. Sign in to [Render](https://dashboard.render.com/), connect only
   `yonifra/agent-rc`, and create a **Blueprint** from `main` and `render.yaml`.
2. Review the proposed resources: just `agent-rc-relay-test`, **Free** compute,
   one instance. Keep its generated `onrender.com` hostname; no domain purchase
   or cloud credentials in the app are needed.
3. Deploy a commit whose GitHub **Checks** succeeded. After the first deployment,
   use **Manual Deploy -> Deploy a specific commit** for tested updates. Do not
   configure a deploy hook or uptime service that repeatedly wakes it.
4. Copy the actual assigned URL from Render and run the bounded check:

   ```sh
   npm run smoke:relay -- --relay wss://agent-rc-relay-test.onrender.com
   ```

   This allows up to three minutes for cold start and reconnection, checks HTTP
   health and WebSocket upgrade, and sends **synthetic** messages through the
   real encrypted phone/companion path. It verifies saved-identity transport
   reconnect, command deduplication and revocation, then closes its clients.
   It makes no AI-provider calls or Keychain writes. It does not certify a
   physical phone, actual Render sleep/redeploy recovery, or background push.
5. Start the real companion using a new, persistent profile:

   ```sh
   npm run host -- --profile render-test \
     --relay wss://agent-rc-relay-test.onrender.com \
     --session "copilot=$HOME/Documents/Projects/neon-byte-blog"
   ```

   Pair once with that profile's QR. Do **not** pass `--ephemeral` or run the
   Cloudflare wireless launcher for this path. Retain the same profile and
   hostname on later launches; an ordinary network reconnect requires no QR.
   Moving from the previous temporary launcher needs one new enrollment.
   The current companion still launches explicitly selected new sessions and
   stops its managed work on exit; automatic discovery/login service are later
   slices of the [persistent connectivity plan](docs/persistent-connectivity-plan.md).

**Accepted Free limitations:** Render can sleep after 15 minutes without
inbound HTTP/WebSocket traffic; waking usually takes about a minute. Its
filesystem and this relay's in-memory routing/push registration are lost on
sleep, restart or deployment. The host must rejoin before the phone can become
authoritative; existing retry loops handle transient disconnects. Keep controls
disabled while reconnecting and do not reset pairing to resolve a cold start.
Push registration returns when the opted-in phone reconnects, not while it
remains suspended. The existing FCM credential requirement still applies.

Free compute is not an unlimited billing guarantee: 750 instance hours are
shared across the workspace, with separate bandwidth/build limits. If a payment
method is present, supplementary usage can be billable. Review usage/spending
controls; do not enable paid overages or add a payment method as part of this
test. Free Postgres expires after 30 days and Free Key Value is nonpersistent,
so neither is provisioned as a misleading durable-state solution.

Before upgrading, verify the synthetic check, a real phone/companion exchange,
and recovery after actual sleep/redeploy without a new QR or duplicated work.
Stop test clients after use and let the service sleep naturally; do not create
keepalive jobs. Record observed wake latency rather than treating the plan's
30-second warm-recovery target as a cold-start guarantee.

The later upgrade changes the **existing service's compute plan**, not its
hostname or device pairing, and keeps one instance. Change the Blueprint's
`plan` at the same time so a sync cannot revert the selection. The owner should
confirm the displayed price before enabling paid compute. Paid compute removes
the idle-sleep restriction; it does **not** by itself persist relay metadata,
solve multi-instance routing or certify production readiness.

References: [Free limits](https://render.com/docs/free),
[Blueprint specification](https://render.com/docs/blueprint-spec),
[manual deployments](https://render.com/docs/deploys#manual-deploys).

## Checks

```sh
npm run typecheck
npm test
npm run build
npm run export --workspace @agent-rc/mobile
python3 -m unittest discover -s spikes -p 'test_*.py'

# Opt-in: consumes provider credits; uses a fresh temporary working directory.
npm run smoke:live -- --harness copilot
```

The live smoke runs the same phone protocol through the real relay and a real
managed harness, including a phone reconnect between two prompts. Normal tests
use controlled harness boundaries and require no provider credentials.
