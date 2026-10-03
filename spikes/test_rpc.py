import asyncio
import json
import sys
import tempfile
import unittest

from rpc import Peer, RpcError, harness


class Writer:
    def __init__(self):
        self.messages = []

    def write(self, data):
        self.messages.append(json.loads(data))

    async def drain(self):
        pass


class ProtocolCheck(unittest.IsolatedAsyncioTestCase):
    # AC: Unavailable operations are explicit, not simulated successes.
    # Behavior: Events and tool requests precede a failed reply -> retain events,
    # refuse tool access, and surface the actual RPC failure.
    # @category: integration
    # @dependency: none
    # @complexity: low
    # ROI: 5
    async def test_interleaved_failure_is_not_reported_as_success(self):
        reader = asyncio.StreamReader()
        writer = Writer()
        for message in [
            {"method": "session/update", "params": {"state": "busy"}},
            {"id": 99, "method": "fs/write_text_file", "params": {}},
            {"id": 1, "error": {"code": -32000, "message": "Authentication required"}},
        ]:
            reader.feed_data((json.dumps(message) + "\n").encode())
        reader.feed_eof()
        peer = Peer(reader, writer)
        with self.assertRaises(RpcError) as failure:
            await peer.call("session/new", {})
        self.assertEqual(failure.exception.code, -32000)
        self.assertEqual(peer.events[0]["method"], "session/update")
        self.assertEqual(writer.messages[1]["error"]["code"], -32601)
        with self.assertRaises(EOFError):
            await peer.receive()

    # AC: Probes terminate only the processes they launch.
    # Behavior: A child exits before cleanup -> preserve its exit without signaling stale PIDs.
    # @category: integration
    # @dependency: local Python subprocess
    # @complexity: low
    # ROI: 5
    async def test_already_exited_child_is_cleaned_up(self):
        with tempfile.TemporaryDirectory(prefix="agent-rc-test-") as cwd:
            async with harness([sys.executable, "-c", "pass"], cwd) as (process, peer):
                with self.assertRaises(EOFError):
                    await peer.receive()
                await process.wait()
                self.assertEqual(process.returncode, 0)


if __name__ == "__main__":
    unittest.main()
