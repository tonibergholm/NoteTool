# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.5.5","scipy==1.18.1","onnxruntime==1.32.0"]
# ///
"""Prepare English voices locally for an immutable rehearsal edition."""

import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

scripts = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "edition", type=Path, help="directory containing base.musicxml and meta.json"
)
parser.add_argument(
    "--bank",
    type=Path,
    default=Path.home() / "Library/Application Support/NoteTool/Chiaki-1.8.1",
)
parser.add_argument("--speed", type=float, default=0.75)
parser.add_argument(
    "--part", action="append", help="MusicXML part ID (repeat for multiple parts)"
)
args = parser.parse_args()
if not (args.bank / "files/acoustic.onnx").is_file():
    parser.error("Pass --bank pointing to your extracted CHiAKi v1.8.1 folder.")
if not json.loads((args.edition / "meta.json").read_text()).get("edition"):
    parser.error("Select a prepared rehearsal edition, not a draft.")
score = args.edition / "base.musicxml"
command = ["node", "--experimental-strip-types", scripts / "guide-events.mts", score]
parts = args.part or json.loads(subprocess.check_output(command))
with tempfile.TemporaryDirectory() as folder:
    paths = []
    for i, part in enumerate(parts):
        path = Path(folder) / f"part-{i}.json"
        path.write_bytes(subprocess.check_output([*command, part, str(args.speed)]))
        paths.append(path)
    subprocess.run(
        [sys.executable, scripts / "render-guide.py", args.bank, *paths], check=True
    )
    target = args.edition / "singing-guide.json"
    subprocess.run(
        [sys.executable, scripts / "pack-guide.py", target, *paths], check=True
    )
    print(f"Prepared {target}. Reload the edition after restarting the server.")
