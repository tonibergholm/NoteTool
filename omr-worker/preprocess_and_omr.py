#!/usr/bin/env python3
"""
Preprocess scanned choir sheet music PDFs and run headless Audiveris OMR.

Key preprocessing for real choir rehearsal scans (e.g., yellow highlighter across A2):
1. Rasterize PDF pages at 300 DPI using PyMuPDF.
2. Extract the Red channel so yellow/orange/pink highlighter becomes near-white
   while black notation ink stays crisp black.
3. Gently normalize off-white paper illumination toward white without crushing anti-aliasing.
4. Estimate small-angle skew (-2.5°..+2.5°) from horizontal staff-line projections and deskew.
5. Rebuild a single multi-page PDF so Audiveris retains cross-page part/system context.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import time
from typing import List

import fitz  # PyMuPDF
import numpy as np
from PIL import Image

MAX_PAGES = int(os.environ.get("MAX_PAGES", "20"))


def parse_page_range(spec: str, total_pages: int) -> List[int]:
    spec_clean = (spec or "all").strip().lower()
    if spec_clean in ("", "all"):
        return list(range(total_pages))

    indices: List[int] = []
    seen = set()
    for part in spec_clean.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            pieces = part.split("-", 1)
            start = max(1, int(pieces[0].strip()))
            end = min(total_pages, int(pieces[1].strip()))
            if start > end:
                raise ValueError(f"Invalid page range '{part}': start > end")
            for p in range(start, end + 1):
                if (p - 1) not in seen:
                    seen.add(p - 1)
                    indices.append(p - 1)
        else:
            p = int(part)
            if p < 1 or p > total_pages:
                raise ValueError(f"Page {p} out of bounds (1..{total_pages})")
            if (p - 1) not in seen:
                seen.add(p - 1)
                indices.append(p - 1)

    if not indices:
        raise ValueError("No valid pages selected.")
    return indices


def estimate_skew_angle(gray_arr: np.ndarray) -> float:
    """Estimate small skew angle (-2.5..+2.5 deg) by maximizing horizontal row variance."""
    h, w = gray_arr.shape
    target_w = 720
    if w > target_w:
        scale = target_w / float(w)
        small_img = Image.fromarray(gray_arr).resize(
            (target_w, max(1, int(h * scale))), Image.Resampling.BILINEAR
        )
    else:
        small_img = Image.fromarray(gray_arr)

    small_arr = np.asarray(small_img, dtype=np.uint8)
    # Dark ink mask (1 for ink, 0 for paper)
    ink = (small_arr < 165).astype(np.float32)

    best_angle = 0.0
    best_score = -1.0
    for angle in np.linspace(-2.5, 2.5, 21):
        rotated = Image.fromarray((ink * 255).astype(np.uint8)).rotate(
            float(angle), resample=Image.Resampling.BILINEAR, fillcolor=0
        )
        rot_arr = np.asarray(rotated, dtype=np.float32)
        row_sums = rot_arr.sum(axis=1)
        score = float(np.var(row_sums))
        if score > best_score:
            best_score = score
            best_angle = float(angle)

    return best_angle if abs(best_angle) >= 0.25 else 0.0


def preprocess_page_array(
    rgb_arr: np.ndarray,
    remove_highlighter: bool,
    deskew: bool,
) -> tuple[np.ndarray, float]:
    if remove_highlighter:
        # Yellow/orange/pink highlighter sits in high R values (~220-255), while black ink stays low (~10-50).
        gray = rgb_arr[:, :, 0].astype(np.float32)
    else:
        gray = (
            0.299 * rgb_arr[:, :, 0]
            + 0.587 * rgb_arr[:, :, 1]
            + 0.114 * rgb_arr[:, :, 2]
        ).astype(np.float32)

    # Gentle paper normalization preserving anti-aliased staff lines for Audiveris
    black_pt = float(np.percentile(gray, 1))
    white_pt = float(np.percentile(gray, 88))
    if white_pt > black_pt + 24.0:
        gray = np.clip((gray - black_pt) * (255.0 / (white_pt - black_pt)), 0.0, 255.0)

    out_u8 = gray.astype(np.uint8)
    angle = 0.0
    if deskew:
        angle = estimate_skew_angle(out_u8)
        if angle != 0.0:
            pil_gray = Image.fromarray(out_u8, mode="L").rotate(
                angle, resample=Image.Resampling.BICUBIC, fillcolor=255
            )
            out_u8 = np.asarray(pil_gray, dtype=np.uint8)

    return out_u8, angle


def find_audiveris_binary() -> str:
    candidates = [
        shutil.which("Audiveris"),
        shutil.which("audiveris"),
        "/opt/audiveris/bin/Audiveris",
        "/opt/Audiveris/bin/Audiveris",
        "/usr/bin/Audiveris",
        "/usr/bin/audiveris",
    ]
    for c in candidates:
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    raise FileNotFoundError("Audiveris executable not found in container.")


def str2bool(val: str) -> bool:
    return val.strip().lower() in ("1", "true", "yes", "on")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--pages", default="all")
    parser.add_argument("--remove-highlighter", default="true")
    parser.add_argument("--dpi", type=int, default=300)
    parser.add_argument("--deskew", default="true")
    args = parser.parse_args()

    t0 = time.monotonic()
    os.makedirs(args.output_dir, exist_ok=True)
    audiveris_out = os.path.join(args.output_dir, "audiveris")
    os.makedirs(audiveris_out, exist_ok=True)

    remove_hl = str2bool(args.remove_highlighter)
    deskew = str2bool(args.deskew)
    warnings: List[str] = []

    doc = fitz.open(args.input)
    page_count = doc.page_count
    if page_count == 0:
        raise ValueError("Uploaded PDF contains 0 pages.")
    if page_count > MAX_PAGES:
        raise ValueError(
            f"PDF has {page_count} pages, exceeding the {MAX_PAGES}-page safety limit."
        )

    selected_indices = parse_page_range(args.pages, page_count)
    print(
        f"[preprocess] PDF pages={page_count}, processing indices={[i + 1 for i in selected_indices]}, "
        f"dpi={args.dpi}, remove_highlighter={remove_hl}, deskew={deskew}",
        flush=True,
    )

    cleaned_pdf = fitz.open()
    for idx_pos, page_idx in enumerate(selected_indices):
        page = doc.load_page(page_idx)
        pix = page.get_pixmap(dpi=args.dpi, colorspace=fitz.csRGB, alpha=False)
        rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)

        cleaned_u8, angle = preprocess_page_array(rgb, remove_hl, deskew)
        pil_img = Image.fromarray(cleaned_u8, mode="L")

        if idx_pos == 0:
            preview_path = os.path.join(args.output_dir, "preview_page1.png")
            pil_img.save(preview_path, format="PNG")

        png_path = os.path.join(args.output_dir, f"page_{page_idx + 1:03d}.png")
        pil_img.save(png_path, format="PNG", dpi=(args.dpi, args.dpi))

        # Embed cleaned PNG into cleaned.pdf preserving physical page dimensions in points
        w_pt = pix.width * 72.0 / float(args.dpi)
        h_pt = pix.height * 72.0 / float(args.dpi)
        pdf_page = cleaned_pdf.new_page(width=w_pt, height=h_pt)
        pdf_page.insert_image(fitz.Rect(0, 0, w_pt, h_pt), filename=png_path)
        print(
            f"[preprocess] Page {idx_pos + 1}/{len(selected_indices)} (PDF p{page_idx + 1}): "
            f"{pix.width}x{pix.height}px, deskew={angle:.2f}deg",
            flush=True,
        )

    cleaned_pdf_path = os.path.join(args.output_dir, "cleaned.pdf")
    cleaned_pdf.save(cleaned_pdf_path)
    cleaned_pdf.close()
    doc.close()

    audiveris_bin = find_audiveris_binary()
    language = os.environ.get("CHOIR_LANGUAGE", "eng")
    if language not in {"eng", "fin", "swe", "fra", "deu", "ita", "spa"}:
        raise ValueError("Unsupported lyric language")
    cmd = [
        audiveris_bin,
        "-constant",
        f"org.audiveris.omr.text.Language.defaultSpecification={language}",
        "-batch",
        "-transcribe",
        "-export",
        "-output",
        audiveris_out,
        cleaned_pdf_path,
    ]
    print(f"[omr] Running: {' '.join(cmd)}", flush=True)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    for raw_line in proc.stdout:
        line = raw_line.rstrip("\r\n")
        if line:
            print(f"[audiveris] {line}", flush=True)
    proc.wait()

    def natural_key(path_str: str) -> List[object]:
        return [
            int(tok) if tok.isdigit() else tok.lower()
            for tok in re.split(r"(\d+)", path_str)
        ]

    found_files: List[str] = []
    for ext in ("*.mxl", "*.musicxml", "*.xml"):
        found_files.extend(
            glob.glob(os.path.join(audiveris_out, "**", ext), recursive=True)
        )
    found_files = sorted(set(found_files), key=natural_key)

    if proc.returncode != 0 and not found_files:
        raise RuntimeError(f"Audiveris exited with code {proc.returncode}")

    if proc.returncode != 0 and found_files:
        warnings.append(
            f"Audiveris exited with code {proc.returncode} after producing partial export."
        )

    if not found_files:
        raise RuntimeError("Audiveris finished without exporting any MusicXML (.mxl/.xml) file.")

    duration_ms = int((time.monotonic() - t0) * 1000)
    summary = {
        "ok": True,
        "engine": "audiveris-5.11.0",
        "pageCount": page_count,
        "processedPages": ",".join(str(i + 1) for i in selected_indices),
        "removeHighlighter": remove_hl,
        "preprocessed": True,
        "musicXmlFiles": found_files,
        "warnings": warnings,
        "durationMs": duration_ms,
    }
    with open(os.path.join(args.output_dir, "summary.json"), "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2)

    print(f"[omr] Exported {len(found_files)} file(s) in {duration_ms}ms", flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(f"[omr:fatal] {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
