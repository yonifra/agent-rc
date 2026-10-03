"""Verify two CLI streaming turns share a fresh Claude process and session."""

import argparse
import asyncio
import json
import subprocess
import tempfile
import uuid

from rpc import harness


async def probe():
    version = subprocess.check_output(["claude", "--version"], text=True).strip()
    session_id = str(uuid.uuid4())
    command = [
        "claude", "--print", "--safe-mode", "--tools", "",
        "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
        "--input-format", "stream-json", "--output-format", "stream-json",
        "--verbose", "--no-session-persistence", "--session-id", session_id,
    ]
    report = {"harness": "claude", "version": version, "mode": "managed CLI stream",
              "verified": [], "ordinary_tui_attachment": "not tested"}
    with tempfile.TemporaryDirectory(prefix="agent-rc-claude-") as cwd:
        async with harness(command, cwd) as (process, peer):
            try:
                await peer.send({
                    "type": "control_request", "request_id": "initialize",
                    "request": {"subtype": "initialize", "hooks": None},
                })
                async with asyncio.timeout(30):
                    while True:
                        initialized = await peer.receive()
                        if initialized.get("type") == "control_response":
                            response = initialized["response"]
                            assert response["request_id"] == "initialize"
                            assert response["subtype"] == "success"
                            break
                report["verified"].append("SDK control initialization")
                for word in ("ONE", "TWO"):
                    await peer.send({
                        "type": "user", "session_id": session_id,
                        "message": {"role": "user", "content":
                                    f"Reply with exactly {word}. Do not use tools."},
                        "parent_tool_use_id": None,
                    })
                    async with asyncio.timeout(120):
                        while True:
                            message = await peer.receive()
                            if message.get("subtype") == "api_retry":
                                report["last_api_retry"] = {
                                    key: message.get(key) for key in
                                    ("attempt", "max_retries", "error_status")
                                }
                            if message.get("type") == "result":
                                assert not message.get("is_error"), "Harness reported failure"
                                assert message["session_id"] == session_id
                                assert word in message["result"]
                                break
                    assert process.returncode is None
                    report["verified"].append(f"turn {word}: same process/session; result received")
            except (TimeoutError, EOFError, AssertionError) as error:
                report["blocker"] = {"error": type(error).__name__}
                print(json.dumps(report, indent=2))
                return 1
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True,
                        help="Explicitly send two synthetic model prompts")
    parser.parse_args()
    raise SystemExit(asyncio.run(probe()))
