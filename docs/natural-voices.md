# Prepare a sung rehearsal guide

Use this optional, local workflow for English rehearsal editions. The browser can already play a song without it. It renders a single singer on each staff, so split overlapping lines first. Check the lyrics, octave and ties before rendering. The first marked verse supplies the words.

1. Install Node 24, uv and the project dependencies. Run `npm run build` in the project root.
2. Get the [CHiAKi v1.8.1 voicebank](https://huggingface.co/chiakic/chiaki-diffsinger) separately, review its [terms](https://chiaki.ch/character/chiaki), verify the archive against the published SHA256SUMS and extract it. The bank directory contains `files/acoustic.onnx` and `terms.txt`. The default on Mac is `~/Library/Application Support/NoteTool/Chiaki-1.8.1`.
3. Work on a private copy of the edition directory from `DATA_DIR/jobs`. Keep the original file and note IDs intact. Render from the repository root.

```sh
uv run scripts/prepare-guide.py /path/to/edition --bank /path/to/Chiaki --speed 0.75
```

The first run installs Python dependencies. Audio inference runs on the CPU. No score or recording goes to a model API. Allow several minutes per song. To prepare only selected lines append one or more options such as `--part A2` using MusicXML part IDs. Each successful run replaces the complete pack. For the available IDs run `node --experimental-strip-types scripts/guide-events.mts /path/to/edition/base.musicxml`.

4. Place the resulting `singing-guide.json` next to the identical `base.musicxml` in the private edition directory. Keep it out of public assets. Restart the backend to clear cached editions. Hosted sessions may need to sign in again.
5. Open the edition and choose **Use natural voices**. Select **Only me** to review each entrance. Replace previous offline downloads and export a fresh HTML book. Audio adds about 1.8 MB per minute of singing per part. Preserve the credit **Vocal: CHiAKi (DiffSinger) v1.8.1**.

The recorded tempo gives the clearest sound. Other speeds use pitch-preserving time stretching. English pronunciation is approximate and the single voicebank can sound less convincing in low bass passages. Other verses, languages, unprepared lines and octave overrides use local vowel samples and synthesized consonants. New editions need their own render.
