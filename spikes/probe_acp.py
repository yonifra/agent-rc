"""Inspect managed ACP sessions, never attach to unrelated or saved sessions."""

import argparse
import asyncio
import json
import subprocess
import tempfile

from rpc import RpcError, harness


async def probe(name, live):
    version = subprocess.check_output([name, "--version"], text=True).splitlines()[0]
    command = [name, "--acp"]
    if name == "copilot":
        command += ["--disable-builtin-mcps", "--no-remote", "--no-remote-export",
                    "--deny-tool", "shell", "--deny-tool", "write", "--deny-tool", "url"]
    report = {"harness": name, "version": version, "mode": "managed ACP",
              "verified": [], "ordinary_tui_attachment": "not tested"}
    with tempfile.TemporaryDirectory(prefix="agent-rc-acp-") as cwd:
        async with harness(command, cwd) as (process, peer):
            stage = "initialize"
            try:
                initialized = await peer.call("initialize", {
                    "protocolVersion": 1, "clientCapabilities": {},
                    "clientInfo": {"name": "agent-rc-spike", "version": "0.1.0"},
                })
                assert initialized["protocolVersion"] == 1
                report["advertised_capabilities"] = initialized["agentCapabilities"]
                report["auth_methods"] = [
                    method["id"] for method in initialized.get("authMethods", [])
                ]
                report["verified"].append("initialize")
                stage = "session/new"
                session = await peer.call(stage, {"cwd": cwd, "mcpServers": []})
                session_id = session["sessionId"]
                assert isinstance(session_id, str) and session_id
                report["verified"].append("new session in this process")
                if live:
                    for word in ("ONE", "TWO"):
                        stage = f"session/prompt {word}"
                        peer.events.clear()
                        result = await peer.call("session/prompt", {
                            "sessionId": session_id,
                            "prompt": [{"type": "text", "text":
                                        f"Reply with exactly {word}. Do not use tools."}],
                        }, timeout=120)
                        assert result["stopReason"] == "end_turn"
                        updates = [event["params"] for event in peer.events
                                   if event.get("method") == "session/update"]
                        assert any(update["sessionId"] == session_id and
                                   update["update"]["sessionUpdate"] == "agent_message_chunk"
                                   for update in updates)
                        assert process.returncode is None
                        report["verified"].append(f"turn {word}: same process/session; streamed reply")
            except (RpcError, TimeoutError, EOFError, AssertionError) as error:
                report["blocker"] = {"stage": stage, "error": type(error).__name__}
                if isinstance(error, RpcError):
                    report["blocker"]["rpc_code"] = error.code
                    report["blocker"]["message"] = str(error)
                print(json.dumps(report, indent=2))
                return 1
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("harness", choices=["gemini", "copilot"])
    parser.add_argument("--live", action="store_true", help="Send two synthetic model prompts")
    args = parser.parse_args()
    raise SystemExit(asyncio.run(probe(args.harness, args.live)))
