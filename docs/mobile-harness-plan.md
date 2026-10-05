# Mobile harness control: planning record

Status: implementation is underway. On 2026-10-03 the owner instructed
autonomous implementation and technical decisions rather than waiting on the
remaining discovery questions. A pre-release native app, encrypted relay, and
companion are implemented. Public deployment, device certification, and release
approval are separate from the working source implementation.

The next proposed increment is documented in
[Persistent connectivity and automatic session discovery](persistent-connectivity-plan.md)
(2026-10-05): pair-once connectivity, a per-user background companion, and a unified
inventory that distinguishes verified control from detected unintegrated sessions.
The owner selected Render Free for the initial hosting test, accepting cold
starts; paid compute follows successful verification. The remaining architecture
is a plan, not an implemented change to the defaults below.

Confirmed requirements are separate from recommendations and unresolved
decisions. The repository was inspected on 2026-10-01 and contains no existing
application code, project instructions, or documentation to preserve.

## Confirmed requirements

| ID | Decision | Rationale / source |
| --- | --- | --- |
| D01 | Build the mobile app with React Native. | User's initial requirement. |
| D02 | Initial harness coverage includes Claude Code, Codex, Gemini, and GitHub Copilot. | User's initial requirement; exact integration feasibility remains under investigation. |
| D03 | Serve individual developers controlling only their own computers. | Round 1, Q1. Shared access and organization administration are outside the initial scope. |
| D04 | List sessions across computers; display conversation and activity; answer questions and permission requests; send follow-up instructions; interrupt work. | Round 1, Q2. These are the essential away-from-desk workflows. |
| D05 | Exclude a mobile code editor and general-purpose shell from the initial scope. | Round 1, Q2. |
| D06 | Deliver the first usable mobile slice on Android; support iOS before public release. | Round 1, Q3. |
| D07 | The first usable host platform is macOS. | Round 1, Q4. Timing for other host platforms remains undecided. |
| D08 | The mobile conversation should mimic terminal use for developers managing multiple AI sessions on the go. | Round 2, Q5. Exact terminal rendering versus CLI-faithful conversation presentation remains to be clarified. |
| D09 | Include comfortable mobile dictation. | Round 2, Q5. Dictation UX, processing location, and delivery phase remain open. |
| D10 | End-to-end encrypt session content and control messages; exclude sensitive content from push payloads. | Round 2, Q6. The relay must not be able to read this content. Endpoint compromise and harness-provider processing are separate trust boundaries. |
| D11 | Install a companion on the computer and operate a hosted relay. | Round 2, Q7. Users should not need self-hosting or a private VPN. |
| D12 | Send background notifications for input/approval required, task completion, and failure. | Round 2, Q8. Notifications are not authoritative session state. |
| D13 | Use CLI-faithful conversation and controls in a mobile layout, not exact terminal-screen emulation. | Round 3, Q9. Preserve supported harness-specific behavior and make unsupported controls explicit. Resolves D08's presentation ambiguity. |
| D14 | Per-harness integration or a launcher is acceptable. Control explicitly connected sessions; never silently restart or clone an existing session to make it appear attached. | Round 3, Q10. Universal takeover of unprepared processes is not a release promise. |
| D15 | Provide an in-app microphone that inserts an editable draft; sending requires an explicit action. | Round 3, Q11a. Resolves D09's interaction model. |
| D16 | Prefer on-device speech recognition; require explicit opt-in for cloud speech processing. | Round 3, Q11b. Audio privacy is a separate boundary from relay encryption. |

## Design tree

- Product audience: individual developer, own computers [settled: D03].
  - Enrollment, identity, pairing, revocation [implemented: trusted-screen
    invitation, pinned endpoint keys, one phone per host profile, persisted
    revocation].
  - Connectivity: installed companion and hosted relay [settled: D11].
    - Outbound transport and operating limits [selected: WSS, bounded
      single-instance relay, deployable container].
    - Operator-owned hosted endpoint [not provisioned].
  - Content privacy: end-to-end encryption [settled: D10].
    - Pairing, key lifecycle, metadata, and recovery [selected; see adopted
      defaults and the README's security boundary].
- Essential workflows [settled: D04-D05].
  - CLI-faithful mobile presentation [settled: D08, D13].
    - Local terminal continuity [companion commands share the same managed
      session controller; ordinary TUI takeover remains unpromised].
    - Cross-harness parity [capability-specific, with explicit limitations].
  - Dictation: microphone, editable draft, explicit send [settled: D09, D15].
    - On-device preference and cloud opt-in [settled: D16].
    - Platform support, languages, and failure behavior [implemented with
      native speech modules, editable language, fail-closed on-device mode,
      and explicit cloud consent; physical-device certification pending].
  - Explicitly connected sessions with integration/launcher setup [settled: D14].
    - Per-harness same-runtime integration [requires runtime spikes].
  - New-session creation [local launcher only in the first release].
  - Local/remote simultaneous interaction [one authoritative controller].
  - Permission handling and interruption semantics [request identity, expiry,
    one-use resolution, and active-turn-bound interruption].
  - Background alert triggers [settled: D12].
    - Reconnection, stale alerts, and notification controls [implemented;
      APNs/FCM/Expo operator configuration still required].
- Platform scope [settled for first usable slice: D06-D07].
  - Android-first and iOS public-release delivery [Expo native implementation;
    signing and device certification remain release work].
  - Additional host platforms and public-release scope [open].
- Harness coverage [required: D02].
  - Official capabilities and limitations [documentation research complete;
    runtime verification partially complete; see results below].
  - Minimum supported capabilities and versions [pinned implementation series
    and explicit limitations documented in README; full runtime matrix still
    gates public release].
- Architecture, persistence, and baseline operating limits [implemented and
  documented; production validation remains release work].
- Implementation backlog [approved 2026-10-03].
- Detailed implementation choices [selected under the owner's autonomous
  implementation instruction; see below].
- Independent security review and public release approval [pending:
  GitHub issue #18].

## Research questions

1. For each harness, can a third-party client control the exact running process,
   or only resume its history in a different process?
2. Which official interfaces expose messages, activity, permissions, interruption,
   session enumeration, and local/remote coexistence?
3. Which restrictions affect mobile background operation and host availability?

## Documentation-backed feasibility

Reviewed 2026-10-01. These findings are documentation-backed, not runtime-tested.
An API that resumes saved history does not, by itself, prove attachment to the
original live process. Likewise, a stored-session list does not prove liveness.

| Harness | Candidate custom-client integration | Important limitation |
| --- | --- | --- |
| Claude Code | Agent SDK for managed execution; Channels and hooks for opted-in CLI interaction. | Native Remote Control supports vendor clients; a public replacement-client API is not verified. Channels are preview and do not establish full transcript mirroring or all approval types. |
| Codex | Shared app-server: structured events, turns, steering, interruption, and approvals; local TUI can connect to the same server. | Same-server live rejoin differs from restoring history into a new server. Arbitrary independently launched TUI attachment is not verified. Some remote transports/daemon features are experimental. |
| Gemini | ACP mode for managed execution, session loading, prompting, cancellation, and permissions. | ACP starts a dedicated mode; loading saved history is not evidence of live attachment to an ordinary TUI. Machine-wide live-session discovery is not verified. |
| GitHub Copilot | In-session SDK extension `joinSession()` or documented TUI+server integration. | Foreground-session attachment and ordinary persisted-session resumption differ. Attaching to any unprepared process is not verified. Exact supported versions must be pinned. |

Native vendor remote-control products are not assumed to be reusable APIs, and
their privacy models are not assumed to meet D10.

React Native supports foreground networking, but neither Android nor iOS
guarantees a persistent background socket. Work and approval state must survive
phone suspension. Push alerts are best effort; reopening requires reconciliation
with authoritative host state.

### Sources

- Claude: [Remote Control](https://code.claude.com/docs/en/remote-control),
  [Channels](https://code.claude.com/docs/en/channels-reference),
  [SDK sessions](https://code.claude.com/docs/en/agent-sdk/sessions),
  [hooks](https://code.claude.com/docs/en/hooks).
- Codex: [app-server](https://developers.openai.com/codex/app-server/),
  [daemon lifecycle](https://github.com/openai/codex/blob/main/codex-rs/app-server-daemon/README.md),
  [thread processor source](https://github.com/openai/codex/blob/main/codex-rs/app-server/src/request_processors/thread_processor.rs).
- Gemini: [ACP](https://geminicli.com/docs/cli/acp-mode/),
  [headless mode](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/headless.md),
  [session management](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/session-management.md),
  [policy engine](https://geminicli.com/docs/reference/policy-engine/).
- Copilot: [remote control](https://docs.github.com/en/copilot/concepts/agents/copilot-cli/about-remote-control),
  [SDK extensions](https://github.com/github/copilot-sdk/blob/main/nodejs/docs/extensions.md),
  [Node SDK](https://github.com/github/copilot-sdk/blob/main/nodejs/README.md),
  [persistence](https://github.com/github/copilot-sdk/blob/main/docs/features/session-persistence.md).
- Mobile: [React Native networking](https://reactnative.dev/docs/network),
  [AppState](https://reactnative.dev/docs/appstate),
  [iOS background execution](https://developer.apple.com/documentation/uikit/extending-your-app-s-background-execution-time),
  [background pushes](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app),
  [Android Doze](https://developer.android.com/training/monitoring-device-state/doze-standby).

## Adopted implementation defaults

- Expo SDK 57 / React Native on Android and iOS; Node 24 LTS for the companion
  and relay. Copilot is the first test-backed pilot; all four harnesses remain
  represented in the managed adapters and required release scope.
- Explicit local launch into ACP (Copilot/Gemini), stdio app-server (Codex),
  or streaming CLI control (Claude). Phone reconnect never starts or resumes
  another harness process.
- A five-minute QR invitation pins the host key. The phone generates its own
  key and the host binds successful enrollment to that public key. Secrets
  are stored in macOS Keychain and native mobile secure storage.
- TweetNaCl authenticated boxes, fresh channel challenges, sender/room binding,
  ordered messages, command IDs, and deadlines. Static-key forward secrecy is
  not claimed; an independent review remains a release gate.
- Authoritative host snapshots followed by typed, bounded deltas. History
  restored after a companion restart is explicitly ended, not presented as
  live attachment. Control retries retain the original identity and deadline.
- One phone per host profile, up to 16 hosts per phone, and up to 32 managed
  sessions per companion. No shared-user administration, mobile shell, editor,
  or remote new-session creation.
- A provider-neutral relay container with an HTTPS health check and documented
  single-instance limits. No paid hosting resources or accounts are created
  automatically. A live operator-owned TLS endpoint is still required.
- Native dictation edits only drafts; cloud speech requires explicit consent.
  Push alerts contain only generic text and an opaque routing identifier, and
  require the operator's Expo/APNs/FCM setup.

See [README](../README.md) for the runnable commands, exact limits, privacy
boundary, and native build workflows. No public-release date is selected.

## Runtime probes: 2026-10-03

These are local, opt-in experiments, **not production adapters or a usable
mobile app**. A passing narrow probe does not complete the corresponding
feasibility issue. Question/permission types, active-turn interruption,
conflict handling, and native local-TUI coexistence still need verification.

| Harness / issue | Tested version | Runtime evidence | Remaining limitation / blocker |
| --- | --- | --- | --- |
| [Gemini #1](https://github.com/yonifra/agent-rc/issues/1) | CLI 0.46.0 | ACP v1 initialization succeeds and advertises session loading, rich prompts, and HTTP/SSE MCP. | `session/new` returns RPC -32000. The configured provider login rejects this client with `UNSUPPORTED_CLIENT`. A supported authentication/provider setup is needed; no live conversation or ordinary-TUI attachment was verified. |
| [Copilot #2](https://github.com/yonifra/agent-rc/issues/2) | CLI 1.0.91 | ACP initialization, a fresh managed session, and two sequential synthetic prompts succeed; both replies stream through the same process and session ID. ACP also advertises session listing and closing. | This proves managed ACP execution, not native TUI attachment. A separate `joinSession()` fixture produced no attachment receipt in the tested headless invocation, so the extension route remains unverified. |
| [Claude #3](https://github.com/yonifra/agent-rc/issues/3) | CLI 2.1.208 | Streaming SDK control initialization succeeds in safe mode with tools and MCP disabled. | The first prompt emits repeated `api_retry` events and no result within 120 seconds. The retry status is null, so no particular HTTP failure or root cause is established. Follow-ups, permissions, Channels, and TUI coexistence remain unverified. |
| [Codex #4](https://github.com/yonifra/agent-rc/issues/4) | CLI 0.154.0 | After a successful first model turn, a second WebSocket client enumerates/resumes the loaded thread ID; its name change streams to the original client. A third connection rejoins while the original server process and client remain alive. | Rejoining a fresh thread before its first turn fails with `no rollout found`, for both tested persistent and ephemeral cases. The successful path used a persistent thread with history; this is not proof that every resume path preserves the live runtime. The configured model-catalog endpoint also emits a schema warning, although the model turn succeeds. |

The Codex documentation explicitly labels the app-server/WebSocket integration
experimental and unsupported for production. It is a feasibility candidate,
not a production-support guarantee. No session was silently restarted or
cloned to make a failing attachment test pass.

### Reproduce

Prerequisites: Python 3.11+, Node.js 20 with its experimental WebSocket flag,
and the respective installed/authenticated CLI. No Python or npm dependencies
are required. Run from the repository root:

```sh
python3 -m unittest discover -s spikes -p 'test_*.py' -v

# Initialization and session creation; no model prompt:
python3 spikes/probe_acp.py gemini
python3 spikes/probe_acp.py copilot

# These explicitly send synthetic prompts and can consume provider credits:
python3 spikes/probe_acp.py copilot --live
python3 spikes/probe_acp.py gemini --live
python3 spikes/probe_claude.py --live
node --experimental-websocket spikes/probe_codex.mjs --live

# Reproduce the pre-turn Codex attachment limitation without model prompts:
node --experimental-websocket spikes/probe_codex.mjs
node --experimental-websocket spikes/probe_codex.mjs --ephemeral

# Separate, currently unverified foreground-extension route:
python3 spikes/probe_copilot_extension.py --live
```

The scripts create fresh temporary working directories and terminate only the
processes they launch. They do not attach to existing user sessions. Live runs
use the existing CLI authentication/configuration; the CLIs may retain synthetic
session history or logs in their own state directories. The no-prompt Codex
experiment uses a separate temporary state directory.

Failures return nonzero rather than implying unsupported controls worked.
CLI diagnostics remain on stderr; summaries contain capability/status evidence,
not conversation contents. Do not publish raw CLI diagnostics without review.
The Copilot extension fixture is copied into a disposable project only when its
probe runs; it is not installed into this repository or the current session.

### Decision gate

The later autonomous implementation instruction supersedes waiting at
[issue #5](https://github.com/yonifra/agent-rc/issues/5) for technical defaults.
The choices above are implemented, not merely proposed. Provider failures do
not remove Claude or Gemini from D02; incomplete runtime checks remain release
work rather than a reason to leave the application unimplemented.

### Application-level evidence

The shared phone protocol has passed a real encrypted path through the relay
and companion with Copilot 1.0.91 and Codex 0.154.0: two streamed replies with a
phone reconnect and only one managed runtime launch. A real macOS Keychain
write/read/delete round-trip also passed.

Normal-mode Claude was tried through the same complete path, not just the
earlier safe-mode spike. The provider returned
`Unable to connect to API (ConnectionRefused)`; the app surfaced rejection
rather than claiming completion. Gemini's configured authentication remains
blocked as recorded above.

The Android and iOS JavaScript/Hermes bundles and native project generation
pass. CI builds standalone preview artifacts separately; this does not by
itself certify a physical device, configure push credentials, provision a
hosted relay, or authorize a public production release.

The separately authorized Google Play internal test is now active for
`com.yonifra.agentrc`, version **0.2.0 (1101)**, with the original app icon. Signed build
[37242769617](https://github.com/yonifra/agent-rc/actions/runs/37242769617)
and same-source CI
[37242769867](https://github.com/yonifra/agent-rc/actions/runs/37242769867)
passed. The release APK also completed native Android pairing, conversation,
editable-draft and permission-response flows over the real encrypted
relay/controller path; only the harness supplied synthetic screenshot content.
The earlier native exercise fixed Android's missing local-relay exception
without permitting cleartext hosted relays or changing TLS trust.

The 1101 native exercise at 360dp width confirmed that scrolling up keeps the
reading anchor fixed across four controlled stream bursts (325px in every
sample), scrolling down resumes following, and input/action controls stay above
both portrait and landscape keyboards. Android fullscreen IME extraction is
disabled. The UI differentiates user/agent messages, groups sessions by project,
and retains terminal-style Markdown, editable drafts and explicit send actions.
Native local completion/input notifications appeared, and Android's vibrator
service recorded completed app haptic effects. These checks use a task-owned
AOSP emulator, not physical-device or background FCM certification.

Expo project linkage, Firebase Android client configuration and a shared
push-capable relay/launcher are configured. **The owner must connect the FCM V1
server credential in Expo before real background delivery can be verified.**
The app requires per-host opt-in; provider failures remain explicit. No server
credential is embedded in the app or committed to the repository.

Four genuine screenshots and original Play artwork are saved with the English
listing. Submission is blocked on the owner's remaining app setup and policy
declarations; Google still displays a temporary unreviewed listing. The existing
internal tester lists were preserved, production is inactive, and the
[tester invitation](https://play.google.com/apps/internaltest/4701523665871815063)
is available. This is not certification of hosted infrastructure, push delivery,
all four upstream providers, physical-device coverage, or public-release readiness.

Additional probe references:
[ACP initialization](https://agentclientprotocol.com/protocol/initialization),
[ACP session setup](https://agentclientprotocol.com/protocol/session-setup),
[Claude SDK control implementation](https://github.com/anthropics/claude-agent-sdk-python/blob/main/src/claude_agent_sdk/_internal/query.py),
[Copilot extension contract](https://github.com/github/copilot-sdk/blob/main/nodejs/docs/extensions.md).
