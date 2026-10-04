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
parser.add_argument("--exercise", action="store_true", help="Validate streaming, scrolling, keyboard and alerts with an --exercise host")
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


def wait(label, timeout=30, clickable=False, reveal=False):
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
            if matches and (not clickable or (node.get("enabled") == "true" and node.get("clickable") == "true")):
                return node
        if reveal:
            views = [node for node in root.iter("node") if node.get("class") == "android.widget.ScrollView"
                     and node.get("scrollable") == "true"]
            if views:
                x1, y1, x2, y2 = rect(max(views, key=lambda node: rect(node)[3] - rect(node)[1]))
                adb("shell", "input", "swipe", str((x1 + x2) // 2), str(y2 - 100),
                    str((x1 + x2) // 2), str(y1 + 100), "350")
        time.sleep(0.2)
    visible = [node.get("text") for node in root.iter("node") if node.get("text")]
    raise RuntimeError(f"Missing enabled control {label!r}; visible text: {visible}")


def tap(label, reveal=False):
    node = wait(label, clickable=True, reveal=reveal)
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.attrib["bounds"]))
    adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))


def enter(label, value):
    tap(label)
    for offset in range(0, len(value), 48):
        adb("shell", "input", "text", shlex.quote(value[offset:offset + 48].replace(" ", "%s")))
    if len(value) > 128:
        actual = wait(label).get("text", "")
        if len(actual) != len(value):
            raise RuntimeError(f"Android text injection was truncated: expected {len(value)} characters, received {len(actual)}")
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


def rect(node):
    return tuple(map(int, re.findall(r"\d+", node.attrib["bounds"])))


def conversation_rect():
    candidates = [node for node in tree().iter("node")
                  if node.get("class") == "android.widget.ScrollView" and node.get("scrollable") == "true"
                  and rect(node)[3] - rect(node)[1] > 200]
    if not candidates:
        raise RuntimeError("No native conversation viewport found")
    return rect(max(candidates, key=lambda node: rect(node)[3] - rect(node)[1]))


def scroll_history(direction):
    x1, y1, x2, y2 = conversation_rect()
    start, end = (y1 + (y2 - y1) // 4, y2 - (y2 - y1) // 4)
    if direction == "down":
        start, end = end, start
    adb("shell", "input", "swipe", str((x1 + x2) // 2), str(start),
        str((x1 + x2) // 2), str(end), "450")


def keyboard_top():
    window = adb("shell", "dumpsys", "window", "windows").decode()
    ime = re.search(r"Window #\d+ Window\{[^\n]* InputMethod\}:([\s\S]*?)(?=\n  Window #|\Z)", window)
    region = re.search(r"touchable region=SkRegion\(\((\d+),(\d+),(\d+),(\d+)\)\)", ime.group(1) if ime else "")
    if not region:
        raise RuntimeError("IME touchable bounds unavailable; cannot verify keyboard avoidance")
    return int(region.group(2))


def exercise():
    control = Path(str(args.pairing) + ".advance")
    if not control.is_file():
        raise RuntimeError("Start the screenshot host with --exercise to enable burst control")

    def advance(value):
        temporary = Path(str(control) + ".next")
        temporary.write_text(str(value))
        temporary.chmod(0o600)
        temporary.replace(control)

    tap("Back to projects")
    tap("Open example-tools with copilot")
    enter("Instruction draft", "history")
    tap("Send")
    wait("History 20")
    tap("Instruction draft")
    adb("shell", "input", "text", "stream")
    top = keyboard_top()
    for label in ["Instruction draft", "Dictate", "Speech options", "Send"]:
        bounds = rect(wait(label))
        assert bounds[3] <= top, f"{label} is obscured by the IME: {bounds} vs {top}"
    screenshot("keyboard-composer.png", "Send")
    tap("Send")
    tap("Hide keyboard")
    wait("working")
    scroll_history("up")
    wait("Jump to latest output")
    root = tree()
    anchors = [node for node in root.iter("node")
               if (node.get("text", "").startswith("History ") or node.get("text", "").startswith("LIVE STEP"))
               and rect(node)[1] > 300 and rect(node)[3] < 1300]
    if not anchors:
        raise RuntimeError("No visible message anchor available for scroll stability measurement")
    anchor = anchors[0]
    label, before = anchor.get("text"), rect(anchor)
    # Several independent native snapshots span incoming stream updates, without a fixed timing assertion.
    positions = []
    for step in range(1, 5):
        advance(step)
        current = wait(label)
        positions.append(rect(current)[1])
        wait("Jump to latest output")
    assert max(abs(y - before[1]) for y in positions) <= 4, f"Reading position jumped during streaming: {positions}"
    screenshot("paused-stream.png", "Jump to latest output")
    for _ in range(12):
        root = tree()
        if not any(node.get("content-desc") == "Jump to latest output" for node in root.iter("node")):
            break
        scroll_history("down")
    else:
        raise RuntimeError("Auto-follow did not resume after scrolling back to the bottom")
    advance(100)
    wait("ready", timeout=45)
    wait("LIVE STEP 80: synthetic streaming output remains stable.")
    screenshot("completed-stream.png", "Send")
    notification_dump = adb("shell", "dumpsys", "notification", "--noredact").decode()
    assert "agent-activity-v2" in notification_dump, "Activity notification channel was not registered"
    assert "A session finished." in notification_dump, "Completion notification was not posted"
    assert "A session needs your input." in notification_dump, "Input-required notification was not posted"
    tap("Instruction draft")
    adb("shell", "input", "text", "landscape")
    adb("shell", "settings", "put", "system", "user_rotation", "1")
    wait("Hide keyboard")
    landscape_top = keyboard_top()
    for label in ["Instruction draft", "Dictate", "Speech options", "Send"]:
        bounds = rect(wait(label))
        assert bounds[3] <= landscape_top, f"{label} is obscured by landscape IME: {bounds} vs {landscape_top}"
    screenshot("landscape-composer.png", "Send")
    tap("Hide keyboard")
    adb("shell", "settings", "put", "system", "user_rotation", "0")
    (args.output / "native-checks.json").write_text(json.dumps({
        "keyboardTop": top, "pausedAnchorY": before[1], "streamAnchorSamples": positions,
        "autoFollowResumed": True, "completionAndInputNotifications": True, "landscapeKeyboardTop": landscape_top,
    }, indent=2))
    print("Verified keyboard-safe composer, stable paused streaming, automatic tail resume and native notifications.")


fixture = json.loads(args.pairing.read_text())
adb("shell", "am", "start", "-n", "com.yonifra.agentrc/.MainActivity")
wait("No computers paired")
adb("reverse", "--no-rebind", f"tcp:{fixture['port']}", f"tcp:{fixture['port']}")
try:
    adb("shell", "wm", "size", "1080x1920")
    adb("shell", "wm", "density", "480" if args.exercise else "320")
    adb("shell", "settings", "put", "system", "accelerometer_rotation", "0")
    adb("shell", "settings", "put", "system", "user_rotation", "0")
    tap("Pair host")
    screenshot("04-pair-your-computer.png", "Scan pairing code")
    enter("Paste pairing code", json.dumps(fixture["pairing"], separators=(",", ":")))
    tap("Inspect pasted code")
    tap("Pair this computer", reveal=True)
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
    if args.exercise:
        exercise()
finally:
    adb("reverse", "--remove", f"tcp:{fixture['port']}")
