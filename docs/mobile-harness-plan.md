# Mobile harness control: planning record

Status: the owner approved the implementation backlog on 2026-10-03 and
authorized work to begin. Runtime feasibility work has started. Approval does
not turn the unselected implementation details below into settled decisions.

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
  - Enrollment, identity, pairing, revocation [open].
  - Connectivity: installed companion and hosted relay [settled: D11].
    - Outbound transport, deployment, and operating limits [open].
  - Content privacy: end-to-end encryption [settled: D10].
    - Pairing, key lifecycle, metadata, and recovery [open].
- Essential workflows [settled: D04-D05].
  - CLI-faithful mobile presentation [settled: D08, D13].
    - Local terminal continuity and cross-harness parity [open].
  - Dictation: microphone, editable draft, explicit send [settled: D09, D15].
    - On-device preference and cloud opt-in [settled: D16].
    - Platform support, languages, and failure behavior [open].
  - Explicitly connected sessions with integration/launcher setup [settled: D14].
    - Per-harness same-runtime integration [requires runtime spikes].
  - New-session creation [open].
  - Local/remote simultaneous interaction [open].
  - Permission handling and interruption semantics [open].
  - Background alert triggers [settled: D12].
    - Reconnection, stale alerts, and notification controls [open].
- Platform scope [settled for first usable slice: D06-D07].
  - Android-first and iOS public-release delivery [implementation approach open].
  - Additional host platforms and public-release scope [open].
- Harness coverage [required: D02].
  - Official capabilities and limitations [documentation research complete;
    runtime verification partially complete; see results below].
  - Minimum supported capabilities and versions [open].
- Architecture, persistence, operational constraints, and acceptance criteria
  [open; depend on the decisions above].
- Implementation backlog [approved 2026-10-03].
- Detailed scope/security/integration decision gate [open:
  GitHub issue #5].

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

## Unselected implementation details

No hosting vendor, cryptographic protocol, exact harness integration mechanism,
dependency set, or release date has been selected. The confirmed topology is a
mobile app, host companion, and hosted relay. Integrations/launchers are allowed;
their detailed architecture remains open.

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

[Issue #5](https://github.com/yonifra/agent-rc/issues/5) remains open. A
Copilot-first managed-session pilot is now a test-backed candidate, but the
enrollment/key lifecycle, E2EE protocol/library, relay hosting, supported
capability floors, and local/remote interaction policy still require decisions.
Claude/Gemini provider failures do not remove either harness from D02's required
coverage, and the four feasibility issues remain open until their acceptance
criteria are met.

Additional probe references:
[ACP initialization](https://agentclientprotocol.com/protocol/initialization),
[ACP session setup](https://agentclientprotocol.com/protocol/session-setup),
[Claude SDK control implementation](https://github.com/anthropics/claude-agent-sdk-python/blob/main/src/claude_agent_sdk/_internal/query.py),
[Copilot extension contract](https://github.com/github/copilot-sdk/blob/main/nodejs/docs/extensions.md).
