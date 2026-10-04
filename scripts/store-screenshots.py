"""Capture the real release app with the synthetic host. Requires a task-owned emulator."""
import argparse
import json
from pathlib import Path
import re
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--adb", default="adb")
parser.add_argument("--adb-port", required=True)
parser.add_argument("--serial", required=True)
parser.add_argument("--pairing", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args()
if not args.serial.startswith("emulator-"):
    raise SystemExit("Use a disposable emulator, not a personal device")
prefix = [args.adb, "-P", args.adb_port, "-s", args.serial]
args.output.mkdir(parents=True, exist_ok=True)


def adb(*command):
    return subprocess.run(prefix + list(command), check=True, capture_output=True, timeout=30).stdout


def tree():
    adb("shell", "uiautomator", "dump", "/sdcard/agent-rc-screenshot.xml")
    return ET.fromstring(adb("exec-out", "cat", "/sdcard/agent-rc-screenshot.xml"))


def wait(label, timeout=30, clickable=False):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        root = tree()
        if any("notifications" in node.get("text", "").lower() for node in root.iter("node")):
            allow = next((node for node in root.iter("node")
                          if node.get("resource-id", "").endswith(":id/permission_allow_button")), None)
            if allow is not None:
                x1, y1, x2, y2 = map(int, re.findall(r"\d+", allow.attrib["bounds"]))
                adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
                continue
        for node in root.iter("node"):
            matches = label in (node.get("content-desc"), node.get("text"))
            if label.startswith("Open example-"):
                matches = node.get("content-desc", "").startswith(label)
            if matches and node.get("enabled") == "true" and (not clickable or node.get("clickable") == "true"):
                return node
        time.sleep(0.2)
    visible = [node.get("text") for node in root.iter("node") if node.get("text")]
    raise RuntimeError(f"Missing enabled control {label!r}; visible text: {visible}")


def tap(label):
    node = wait(label, clickable=True)
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.attrib["bounds"]))
    adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))


def enter(label, value):
    tap(label)
    adb("shell", "input", "text", shlex.quote(value.replace(" ", "%s")))
    adb("shell", "input", "keyevent", "KEYCODE_BACK")


def screenshot(filename, expected):
    wait(expected)
    # Two matching frames avoid capturing an in-flight native transition.
    previous = adb("exec-out", "screencap", "-p")
    for _ in range(12):
        current = adb("exec-out", "screencap", "-p")
        if current == previous:
            (args.output / filename).write_bytes(current)
            print(f"Captured {filename}")
            return
        previous = current
        time.sleep(0.25)
    raise RuntimeError(f"The screen did not settle for {filename}")


fixture = json.loads(args.pairing.read_text())
adb("shell", "am", "start", "-n", "com.yonifra.agentrc/.MainActivity")
wait("No computers paired")
adb("reverse", "--no-rebind", f"tcp:{fixture['port']}", f"tcp:{fixture['port']}")
try:
    adb("shell", "wm", "size", "1080x1920")
    adb("shell", "wm", "density", "320")
    tap("Pair host")
    screenshot("04-pair-your-computer.png", "Scan pairing code")
    enter("Paste pairing code", json.dumps(fixture["pairing"], separators=(",", ":")))
    tap("Inspect pasted code")
    tap("Pair this computer")
    wait("Encrypted and verified / projects")
    screenshot("01-connected-sessions.png", "Open example-app with copilot")
    tap("Open example-app with copilot")
    enter("Instruction draft", "Add a short note explaining the reconnect behavior.")
    screenshot("02-conversation-and-draft.png", "Send")
    tap("Back to projects")
    tap("Open example-app with codex")
    enter("Instruction draft", "Update the example README.")
    tap("Send")
    screenshot("03-review-permission.png", "Allow once")
    tap("Deny")
    wait("Example edit declined. No files were changed.")
    print("Encrypted native pairing, draft editing and permission response completed.")
finally:
    adb("reverse", "--remove", f"tcp:{fixture['port']}")
