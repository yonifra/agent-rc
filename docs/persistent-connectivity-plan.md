# Persistent connectivity and automatic session discovery

Status: architecture proposed, 2026-10-05. The owner selected **Render Free for
testing**, accepting cold-start delays, with paid compute only after verification.
The broader discovery/background-agent work remains separate from this hosting
slice. On 2026-10-06 the owner-created Free service was verified at
`wss://agent-rc-relay-test.onrender.com` (deployed `c0809fb`): the real encrypted
relay path passed synthetic pairing, messages, saved-identity reconnect,
deduplication and revocation. Physical-phone and actual sleep/redeploy
acceptance remain pending; no paid upgrade has been made.

## Outcome and scope

Install the companion once, explicitly enable the desired harness integrations,
pair the phone once, then use the computer's normal coding workflow. Supported
live sessions appear automatically in one mobile inventory grouped by computer,
project/worktree, and harness. Neither a session launch nor an ordinary network
outage requires entering a path, copying a URL, or scanning another QR code.

"All running sessions" means the signed-in OS user's supported harness sessions
on enrolled computers, subject to the sharing policy chosen at setup. It does
not mean other users' processes, arbitrary terminals, containers, SSH machines,
or every historical conversation. Remote machines can enroll their own companion
later; cross-user access and VM/container discovery are outside this increment.

Automatic discovery and permission to control a session are separate:

- **Connected:** a verified live integration exposes particular controls.
- **Detected, not connected:** evidence of a running harness, but no verified
  integration. Show the limitation and the local enablement instructions.
- **History:** retained conversation, not evidence of a running process.
- **Unavailable:** a previously connected runtime is unreachable; controls are
  disabled until a fresh authenticated reconciliation succeeds.

Capability flags remain authoritative: a connected integration can be read-only
or support only a subset of send, interruption, questions, and permissions.
Never relaunch, resume, fork, or clone a session to make it appear attached.

## Why the current launcher needs replacement

The existing `scripts/wireless.ts` deliberately starts a local relay, a new
Cloudflare Quick Tunnel, and an `--ephemeral` companion. It launches new sessions
from explicit `--session` paths and stops its children when a service exits.
The changing URL and discarded pairing identity are independent causes of
re-pairing. Restarting cloudflared alone cannot preserve this workflow.
There is no need to rotate a tunnel on a schedule: a Quick Tunnel gets a new
hostname when recreated. The five-minute QR expiry is an enrollment deadline,
not a five-minute lifetime for an established pairing or connection.

Relevant existing behavior:

- `packages/host/src/cli.ts` requires 1-32 explicitly launched sessions and
  rejects a changed relay URL for a saved profile.
- `profile.ts` already stores host identity and phone trust in Keychain. Its
  missing-entry handling checks only `undefined`; normalize the keyring's
  documented/tested empty result before using it for first-run enrollment.
- `Controller.add()` and `startHarness()` create new managed processes.
  `Controller.stop()` stops them; restoring history marks it ended.
- `HostBridge` reconnects at a fixed three-second interval; the phone already
  has capped exponential retries. Both reconcile through encrypted handshakes.
- The relay is single-process/in-memory. Restart loses routing verifiers and
  push registrations; it is not ready for naive multi-replica deployment.
- Mobile project grouping uses the display name, so unrelated directories with
  the same basename currently collide.

Reuse the encrypted channel, capability model, bounded snapshots/deltas, draft
handling, and request/turn identity checks rather than replacing the protocol.

## Recommended connection architecture

```text
Phone -- outbound WSS -- Stable hosted relay -- outbound WSS -- Companion
                                                            |
                                                    private local IPC
                                                            |
                                              native integrations / workers
                                                            |
                                                 existing live sessions
```

Target an operator-managed, always-on instance of the existing relay container
at one stable TLS hostname. Start with one replica and durable minimal control
metadata; high availability is a later routing/state project.

**Accepted testing exception:** use Render Free first, with its generated TLS
hostname and idle sleeping. `render.yaml` pins free, single-instance compute
and manual deployment; no database/disk or paid resource is included. Free sleep
and redeploy discard relay memory; endpoint identities remain in Keychain and
mobile secure storage, but background push registration requires phone rejoin.
The testing runbook is in [README](../README.md#render-free-testing).
Paid compute and durable metadata are separate follow-up steps, not outcomes
of merely selecting Render.

Users do not need a Cloudflare account, their own domain, an inbound port,
router changes, a VPN, or a per-computer public endpoint. The relay forwards
end-to-end encrypted application messages; native harness endpoints and local
management APIs must never be exposed through it.

| Option | Benefit | Cost/limitation | Decision |
| --- | --- | --- | --- |
| Hosted relay, both endpoints outbound | One endpoint for all computers; best end-user setup; reuses current relay | Operator hosting, TLS, abuse controls, monitoring and maintenance | Recommended product path |
| Named Cloudflare Tunnel to local relay | Stable hostname across connector restarts; smaller personal-installation change | Public-hostname setup requires operator Cloudflare account/domain; relay availability tied to that computer | Optional self-hosted alternative, not another MVP dependency |
| Auto-restarting Quick Tunnels | No domain/account for a demo | New hostname needs a separate trusted discovery service; no uptime guarantee | Keep existing development shortcut only |
| Direct peer-to-peer/VPN | Can bypass a central message relay | NAT traversal, fallback relays or user VPN setup; greater mobile complexity | Defer |

Cloudflare can still front a hosted relay. A Workers/Durable Objects relay is
also possible, but requires a transport/state port rather than deploying the
existing Node `ws` server unchanged. Do not rewrite the relay just to remove
Quick Tunnel URL churn.

Stable address does not mean an immortal socket. Use heartbeat detection,
capped exponential backoff with jitter, and immediate reconnect on foreground
or network restoration. Network failures restart only transport, never the
harness. A sleeping/offline computer cannot run work; show "computer unavailable"
and last-seen time rather than promising remote wake or a reliable sleep reason.

## Companion and discovery

### A per-user background agent

Install an idempotent macOS LaunchAgent, not a root daemon. It starts at user
login, owns one stable Keychain identity, aggregates session registrations, and
maintains its outbound relay connection even with no sessions. A terminal
window is not required. Cold boot before login and a locked Keychain can prevent
access: show an actionable state without a plaintext credential fallback.

Proposed CLI surface (not existing commands): `agentrc setup`, `agentrc status`,
`agentrc pair`, `agentrc doctor`, and explicit start/stop/uninstall operations.
Setup selects the integrations and auto-sharing policy and shows a local QR.
An expiring unused invitation can be reissued locally without rotating an
already trusted host. Revocation/reset is explicit, never outage recovery.
A native SwiftUI/menu-bar companion preview was added on 2026-10-06 to replace
the long startup command with project selection and QR pairing. It bundles Node
and uses a separate `desktop` profile, but still owns its managed subprocesses:
quitting stops them, and reopening does not relaunch them. This is not yet the
LaunchAgent, automatic discovery, or isolated-worker lifecycle described below.
Developer ID/notarized distribution and interactive native acceptance remain
separate gates; see [the native preview](../README.md#native-macos-companion-preview).

Separate the agent's network lifecycle from session ownership:

- Native integration: the user's harness owns its session; Agent RC detaches
  without terminating it.
- Managed ACP/stdio fallback: a per-session worker owns the process, pending
  requests and command outcomes independently of the aggregating agent.
- Agent restart: surviving integrations/workers re-register with the same
  runtime identity. No new model process or prompt is launched.
- Worker/harness death or computer reboot: mark the runtime ended; retain
  history. Never claim the same process survived or automatically resume work.
- Stop sharing/stop agent does not mean stop work. Stopping owned workloads is
  a separate explicit operation; uninstall must explain any remaining workers.

### Registration first; scanning only as a bounded fallback

Use a versioned local registration interface over a user-private Unix socket.
Integrations register on session start/change, stream events, refresh a lease,
and unregister on exit. Rescan registrations on agent restart and filesystem
watch overflow; reconcile periodically with a bounded scan.

For unintegrated sessions, an opt-in, same-user process inventory may identify
harness candidates. Validate executable/process identity; scripts, shims and
helpers are not each a session. Store PID plus process-start identity, not PID
alone. Do not read command arguments, environments, transcripts or arbitrary
home directories to infer details. If identity or liveness is uncertain, label
it as a candidate, not an authoritative session. PID scans cannot enumerate
every conversation inside a multi-session process.

Provider metadata/history indexes can supply session identity only where their
documented scope is understood and the user has enabled that access. A history
file or recent mtime alone never proves a session is live. Detecting a process
does not authorize injecting keys into its terminal or opening its endpoints.

### Per-harness feasibility and order

Current upstream documentation is an investigation lead, not proof that the
versions pinned in this repository implement every feature.

| Harness | Preferred integration to prove | Explicit boundary |
| --- | --- | --- |
| Copilot | Opted-in user extension using `joinSession()`; registers the current foreground session and follows replacement events | Earlier probe proved same-session attachment and an assistant event, not full interactive TUI control/approvals/reconnect. Integration loading in an already running CLI must be tested; no assumed hot injection. |
| Codex | Discover an existing supported local app-server/daemon; enumerate live threads and attach on that same server, including TUI coexistence | Historical thread listing/resumption is not live discovery. Daemon and remote APIs are experimental/version-dependent; discovery must not run bootstrap/restart or change vendor remote-control settings. |
| Claude Code | Opted-in hooks for identity/lifecycle; evaluate Channels for supported messages and permission relay | Custom Channels are preview and currently require development-channel flags. Hooks are not a bidirectional control/transcript API. Keep this experimental, not an automatically enabled production integration. |
| Gemini | Existing managed ACP sessions register automatically; investigate a documented ordinary-TUI bridge separately | ACP is a dedicated stdio mode. Loading a session is not attachment to an already-running ordinary TUI. Show unsupported candidates honestly. |

Prioritize Copilot and Codex for native workflow parity. Keep Claude/Gemini in
the inventory and integration setup, with accurate capabilities; do not remove
them from the original product scope or advertise all-provider takeover.
Where a native bridge cannot be proven, offer an explicit compatible launch
path for future sessions, with the UX difference explained.

## Contracts, privacy and safety

- Keep stable host identity separate from a connection/agent boot epoch. Use
  opaque local-to-mobile session IDs mapped to provider session ID and runtime
  incarnation. A new foreground session, PID reuse or resumed process must not
  inherit stale controls or pending approvals.
- Give projects opaque IDs derived/allocated from normalized project/worktree
  identity, not display basenames. Repository names and paths travel only
  inside the encrypted channel; avoid exposing full paths by default.
- Inventory records distinguish discovery source, liveness evidence, sharing
  policy and capability availability. Preserve a separate activity status.
  Revalidate runtime incarnation and capabilities on every control, not only
  when the mobile button was enabled.
- Existing Zod objects are strict: simply sending new optional fields breaks
  old receivers. Define a negotiated/versioned extension and legacy projection
  before adding wire fields; an unrecognized version needs a clear update
  message, not guessed parsing. Test both upgrade orders.
- Protect the socket and its directory with user-only permissions; validate
  schema/size, handshake capability and ownership. Keep tokens out of process
  arguments/logs. This is not a sandbox against malicious code running as the
  same OS user. Reject arbitrary filesystem paths or network endpoints supplied
  by an untrusted registration.
- Once-only setup can authorize automatic sharing for selected providers and
  project roots, with exclusions and a visible pause control. Detection alone
  must not export a private session. No silent shell aliases, provider config
  replacement, extra cloud credentials, or organization-policy bypass.
- Native local and phone responses share the provider's authoritative state.
  First valid answer wins; expired/duplicate responses and stale turn IDs are
  rejected. Never automatically resubmit unconfirmed prompts after reconnect.
  Worker/native authoritative ownership, not aggregator memory alone, must
  preserve command deduplication across aggregator restarts.
- Persist only necessary relay control metadata: authenticated enrollment
  verifiers, revocation state and opted-in push routing. Protect push tokens at
  rest; do not persist plaintext conversations. Establish authenticated recovery
  when metadata is unavailable, rather than accepting first-claim takeover.
  Retention/deletion must follow unpairing. Account sign-in is not required for
  this phase; public onboarding/abuse policy remains a deployment gate.
- Set explicit session/connection limits and visible overflow. Preserve the
  current 32 connected sessions per host / 16 hosts per phone for the first
  slice; larger automatic inventories require pagination, not silent omission.
- Persist push opt-in across relay restarts if supported. Mobile backgrounding
  still closes sockets and relies on generic push; it is not solved by a daemon.
  The existing Expo FCM V1 owner credential remains a separate delivery gate.

## Implementation backlog

Proposed tasks, not created GitHub issues. Each row is a bounded implementation
slice with an observable completion condition. Split further if a row grows
beyond roughly five touched files.

| ID | Slice / likely surfaces | Acceptance and verification | Depends on |
| --- | --- | --- | --- |
| P1 | Copilot same-runtime probe (`spikes/copilot-extension.mjs`, probe driver) | A normal opted-in CLI session registers; local and phone-origin synthetic prompts target the same native session. Record event, permission, question, interruption and reconnect support separately; unsupported controls stay off. Run only in disposable projects with explicit provider access. | None |
| P2 | Codex same-server probe (`spikes/probe_codex.mjs`, new daemon probe) | Existing server's live thread is distinguishable from history; another client can observe/control it without restart/fork; local-vs-remote approval ownership is measured. Pin supported version/transport or record a blocked capability. | None |
| P3 | Persistent enrollment (`profile.ts`, profile tests, host CLI) | Empty Keychain entry enrolls once; paired identity survives restarts and zero-session operation. Missing/locked/corrupt/revoked storage gives explicit states, never new identity fallback. Unit tests and a disposable Keychain round-trip. | None |
| P4 | Stable relay deployment profile (relay deployment config/runbook) | One chosen always-on instance answers HTTPS and WSS at a fixed name; private IPC/native APIs are unreachable publicly. Test proxy timeouts, trusted source-address handling, limits, readiness and rollback in staging. Requires approved provider/budget/domain. | None |
| P5 | Relay restart continuity (`server.ts`, metadata store, relay tests) | Authenticated hosts reclaim the same enrollment after restart; unauthorized claim fails; revoked peers remain revoked and opted-in push routing survives. Test durable-store failure and restore without plaintext payload storage. | P3 |
| P6 | Network-only recovery (`bridge.ts`, `phone.ts`, connection tests) | Simulated relay restart/half-open connection/network return reconciles automatically with unchanged host/session identity, no duplicate command or new harness. Unit-test jitter/backoff and a real encrypted-path integration. | P3 |
| P7 | Session identity/compatibility contract (`protocol.ts`, state reducers, contract tests) | Discovery vs connectivity vs activity and project/runtime IDs round-trip; stale epochs fail closed; old/new app-host combinations produce defined behavior without losing current sessions. | P1, P2 |
| P8 | Private registration and inventory (`packages/host` registry/IPC, tests) | Leases register/update/remove two sessions from one provider and deduplicate repeat registration; same-basename projects remain distinct; malformed/foreign/stale registrations rejected. Start with fixture registrations. | P3, P7 |
| P9 | Copilot automatic inventory-to-phone slice (extension, adapter, controller seam, tests) | Normally started opted-in sessions appear without paths or per-session pairing; same-runtime supported controls work; `/clear`/exit cannot leave controls targeting the old session. | P1, P6, P8 |
| P10 | Codex automatic inventory-to-phone slice (discovery adapter, transport, tests) | Existing supported local server threads appear once, history stays separate, and native TUI work continues through agent/phone reconnect. No implicit daemon setup or restart. | P2, P6, P8 |
| P11 | Managed worker isolation (worker entrypoint, controller/RPC seam, tests) | Current managed adapters register dynamically; killing/restarting the aggregator preserves a live worker and dedup state. Worker death marks ended and rejects stale approvals; explicit shutdown affects only owned processes. | P6, P8 |
| P12 | Honest fallback discovery (bounded process/provider discovery, policy, tests) | Supported unintegrated processes appear as unconnected candidates, not controllable/history; duplicates, PID reuse, denied projects and scan failures have defined visible outcomes. Confirm Claude/Gemini discovery separately from control. | P8 |
| P13 | Unified mobile inventory (`navigation.ts`, `SessionBrowser.tsx`, `useHosts.ts`, tests) | Hosts/projects/worktrees are stable; connected/candidate/history/offline states are clear; only advertised controls are enabled; capacity overflow and integration requirements are visible. | P7, P8 |
| P14 | One-time setup and sharing policy (CLI setup/status/doctor, policy config, tests) | Setup records explicit provider/project opt-in and exclusions, exposes a pairing QR, and diagnoses unavailable integrations without changing unrelated configuration. Repeat setup preserves identity and choices; test enable/disable and denied-project registration. | P3, P8, P9, P10, P12 |
| P15 | Packaged login service (service entrypoint/definition, packaging, lifecycle tests) | Clean Mac install starts one per-user agent without a terminal kept open; repeat install is idempotent; login/restart retains pairing. Verify native Keychain/runtime packaging, noninteractive PATH, and explicit stop/uninstall without killing unrelated or native sessions. | P5, P6, P11, P14 |
| P16 | Migration and release (`wireless` guidance, mobile onboarding, runbook) | One deliberate enrollment moves legacy ephemeral users to the stable service; drafts/history are not silently discarded. Existing trusted fixed-relay profiles survive updates. Native acceptance journeys pass; publish only the approved test track. | P4, P13, P15 |

Checkpoints:

1. **Feasibility:** P1/P2 produce evidence before committing to native control
   promises. Failed provider probes narrow capabilities, not user safety rules.
2. **Persistent connection:** P3-P6 prove pair-once/network recovery independently
   of new discovery. No cloud purchase/deployment before provider approval.
3. **Discovery:** P7-P13 demonstrate real inventory and same-runtime behavior;
   no terminal scraping, false-live history, or implicit model calls.
4. **Usability:** P14-P16 prove setup, migration and everyday use on a real Mac
   and a physical phone before another internal release.

## Verification and measurable release criteria

Timing figures below are proposed acceptance targets, not current measurements.
Keep deterministic CI tests on fake clocks/fixture providers. Provider/runtime
qualification and network timing measurements are separate manual/staging runs,
not paid or authenticated external calls on every CI run.

- Registered sessions reach an online foreground phone within 5 seconds;
  bounded fallback candidates within 30 seconds. A 30-second stale lease loses
  controls until reconciled. Exercise 32 sessions and visible overflow.
- Pair exactly once during a journey containing an agent restart, relay restart,
  phone app restart, Wi-Fi/cellular change and Mac sleep/wake. Restore usable
  state within 30 seconds of both endpoints and the relay becoming reachable.
  Render Free cold starts are an accepted exception to the 30-second target:
  allow up to three minutes in the smoke check and record actual wake latency.
  Reboot preserves pairing, not the identity/liveness of dead processes.
- Two repositories with identical directory names and multiple worktrees never
  merge; multiple sessions in one process are not collapsed into one PID.
- Reconnect must never increase harness launch count. Simultaneous local/phone
  responses resolve a request once; stale input cannot approve the next request.
  In-flight commands across aggregator death remain confirmed or explicitly
  uncertain, never invisibly replayed.
- Denied/unshared projects do not enter the remote inventory. Revoked keys stay
  revoked across restart; logs/diagnostics contain no tokens or conversation.
  A relay outage does not break local terminal work.

Test budget: unit/contract coverage for the policies; up to three focused
integration cases per feature (registration, reconciliation, command ownership);
two final native E2E journeys: (1) setup -> discover -> interact with the same
session and (2) disconnect/restart -> recover unchanged trust and safe state.
Integration tests use real internal components, mocking only providers/OS/cloud
boundaries. New tests include AC, behavior, category, dependency, complexity and
ROI annotations. Use existing `npm test`, `npm run typecheck`, `npm run build`
and mobile export checks as applicable.

## Migration, tradeoffs and decisions before implementation

The recommended product path removes Quick Tunnels, not just their refresh
button. Keep `npm run wireless` as an explicitly temporary development command;
do not silently change its cleanup/ownership contract.

Current ephemeral phone profiles embed their old URL and keys. A one-time new
trusted QR is the simplest safe migration; thereafter routine re-pairing should
stop. Do not redirect an existing phone to an arbitrary replacement URL or
forget old drafts automatically. A future live, authenticated endpoint-migration
message could reduce this one-time friction, but is not needed for this phase.

Tradeoffs: always-on relay operations cost money; a macOS user service depends
on login/Keychain; vendor integrations can be preview/version-sensitive; detecting
all supported candidates is easier than controlling every native session.
Background delivery, other OS installers, multi-phone sharing, account recovery,
menu-bar UI, P2P acceleration and horizontal relay scaling remain separate work.

Selected hosting: Render Free, generated `onrender.com` hostname, no paid compute
until the testing path works and is verified. A later paid upgrade uses the same
service and requires confirmation of its displayed price.
Remaining proposed defaults: macOS user agent; pair-once device trust; one-time
provider/project sharing consent; Copilot/Codex first for native control, honest
inventory/managed paths for Claude/Gemini. Provider integrations, login-service
installation, durable relay metadata and GitHub backlog creation are not
implemented by the initial Render deployment configuration.

## Sources checked on 2026-10-05

- [Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/quick-tunnels/):
  random hostname per creation; development constraints and no uptime guarantee.
- [Named tunnel creation](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/create-local-tunnel/):
  persistent tunnel identity/public hostname setup.
- [Cloudflare WebSockets](https://developers.cloudflare.com/network/websockets/):
  network deployments and idle timeouts can close sockets; keepalive/reconnect needed.
- [Copilot SDK extensions](https://github.com/github/copilot-sdk/blob/main/nodejs/docs/extensions.md):
  `joinSession()` joins the foreground session; replacement/exit affects lifecycle.
- [Codex app-server](https://developers.openai.com/codex/app-server/) and
  [daemon lifecycle](https://github.com/openai/codex/blob/main/codex-rs/app-server-daemon/README.md):
  shared transports/TUI and experimental/version-dependent lifecycle.
- [Claude Channels reference](https://code.claude.com/docs/en/channels-reference):
  opted-in event/reply/permission bridge, with preview restrictions.
- [Gemini ACP mode](https://geminicli.com/docs/cli/acp-mode/):
  programmatic stdio mode; session loading does not establish live TUI attachment.
