# Remote harness control

Developers continue working with their coding harnesses while away from the
computers running them.

## Language

**Harness**:
A coding-assistant product through which a developer directs AI development
work, such as Claude Code, Codex, Gemini CLI, or GitHub Copilot CLI.
_Avoid_: Model, session

**Host**:
A developer-owned computer on which their harnesses run.
_Avoid_: Cloud worker, phone, relay

**Session**:
A conversation and associated development work managed by one harness on a host.
Saved conversation history alone does not establish that a session is running.
_Avoid_: Process, terminal window

**Connected session**:
A session explicitly enabled for this product's remote interaction.
Discovering saved history or a running harness does not by itself make a session
connected.
_Avoid_: Imported session, any running process

**Draft**:
An instruction the developer is composing but has not sent to a session.
Dictation changes a draft; it does not authorize sending it.
_Avoid_: Submitted instruction
