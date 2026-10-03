"""Load the attachment fixture only into a fresh, disposable Copilot project."""

import argparse
import asyncio
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

from rpc import harness


async def probe():
    version = subprocess.check_output(["copilot", "--version"], text=True).splitlines()[0]
    with tempfile.TemporaryDirectory(prefix="agent-rc-copilot-") as cwd:
        subprocess.run(["git", "init", "--quiet", cwd], check=True)
        extension = Path(cwd) / ".github/extensions/attachment-probe/extension.mjs"
        extension.parent.mkdir(parents=True)
        shutil.copyfile(Path(__file__).with_name("copilot-extension.mjs"), extension)
        command = [
            "copilot", "-p", "Reply with exactly ONE. Do not use tools.",
            "--disable-builtin-mcps", "--no-remote", "--no-remote-export",
            "--deny-tool", "shell", "--deny-tool", "write", "--deny-tool", "url",
        ]
        async with harness(command, cwd) as (process, _peer):
            async with asyncio.timeout(120):
                await process.stdout.read()
                await process.wait()
            if process.returncode != 0:
                raise RuntimeError(f"Copilot exited with code {process.returncode}")
            receipt = Path(cwd) / "attachment.json"
            if not receipt.exists():
                raise RuntimeError(
                    "No attachment receipt: this headless run did not verify extension loading"
                )
            evidence = json.loads(receipt.read_text())
            assert evidence["joinedSessionId"]
            assert evidence["promptSessionId"] == evidence["joinedSessionId"]
            assert evidence["assistantEvents"] > 0
            print(json.dumps({
                "harness": "copilot", "version": version,
                "verified": [
                    "joinSession attached to the same foreground prompt session",
                    "attached extension received an assistant event",
                ],
                "not_tested": ["interactive TUI", "permissions", "interruption", "reconnect"],
            }, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True,
                        help="Run one synthetic prompt with a temporary extension")
    parser.parse_args()
    asyncio.run(probe())
