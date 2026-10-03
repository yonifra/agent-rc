# Mobile harness control: planning record

Status: discovery in progress. Implementation is not authorized by this plan yet.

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
    runtime verification pending].
  - Minimum supported capabilities and versions [open].
- Architecture, persistence, operational constraints, and acceptance criteria
  [open; depend on the decisions above].
- Final shared-understanding confirmation [pending].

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
