"""One private socket per scan. systemd tears down the worker on disconnect."""
import json
import os
import re
import select
import subprocess
import sys

request = json.loads(sys.stdin.readline(2048))
folder = request["folder"]
if not re.fullmatch(r"notetool-omr-[a-zA-Z0-9]+", folder):
    raise ValueError("Invalid job folder")
work = "/work/" + folder
os.environ["MAX_PAGES"] = str(int(request["limit"]))
os.environ["CHOIR_LANGUAGE"] = request["language"]
command = ["python3", "/opt/omr/preprocess_and_omr.py",
           "--input", work + "/input.pdf", "--output-dir", work + "/out",
           "--pages", request["pages"], "--remove-highlighter", request["filter"],
           "--dpi", str(int(request["dpi"])), "--deskew", request["deskew"]]
child = subprocess.Popen(command, cwd=work, stdin=subprocess.DEVNULL,
                         stderr=subprocess.STDOUT)
while child.poll() is None:
    if select.select([sys.stdin], [], [], 0.25)[0]:
        child.kill()
        sys.exit(1)
print("EXIT", child.returncode, flush=True)
