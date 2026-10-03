"""Bounded JSONL transport for opt-in, local harness probes; not product code."""

import asyncio
from contextlib import asynccontextmanager
import json
import os
import signal


class RpcError(RuntimeError):
    def __init__(self, method, error):
        self.code = error.get("code")
        super().__init__(f"{method} failed (RPC code {self.code}): {error.get('message')}")


class Peer:
    # ponytail: one outstanding call; add response dispatch only for concurrent probes.
    def __init__(self, reader, writer):
        self.reader = reader
        self.writer = writer
        self.next_id = 0
        self.events = []

    async def send(self, message):
        self.writer.write((json.dumps(message) + "\n").encode())
        await self.writer.drain()

    async def receive(self):
        line = await self.reader.readline()
        if not line:
            raise EOFError("Harness closed its protocol stream")
        message = json.loads(line)
        if not isinstance(message, dict):
            raise ValueError("Expected a JSON object from the harness")
        return message

    async def call(self, method, params, *, jsonrpc=True, timeout=30):
        self.next_id += 1
        request = {"id": self.next_id, "method": method, "params": params}
        if jsonrpc:
            request["jsonrpc"] = "2.0"
        await self.send(request)
        async with asyncio.timeout(timeout):
            while True:
                message = await self.receive()
                if "method" in message and "id" in message:
                    await self.send({
                        "jsonrpc": "2.0", "id": message["id"],
                        "error": {"code": -32601, "message": "Probe does not grant tool access"},
                    })
                elif message.get("id") == request["id"]:
                    if "error" in message:
                        raise RpcError(method, message["error"])
                    return message["result"]
                else:
                    self.events.append(message)


@asynccontextmanager
async def harness(command, cwd, env=None):
    process = await asyncio.create_subprocess_exec(
        *command, cwd=cwd, env=env, start_new_session=True,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        limit=4 * 1024 * 1024,
    )
    try:
        yield process, Peer(process.stdout, process.stdin)
    finally:
        # Only terminate the process group created for this probe.
        if process.returncode is None:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                await asyncio.wait_for(process.wait(), 5)
            except TimeoutError:
                os.killpg(process.pid, signal.SIGKILL)
                await process.wait()
