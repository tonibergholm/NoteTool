# Choir Noter · NoteTool

Choir Noter turns scores into a private, searchable rehearsal library. Singers can listen to their own line, rehearse a few bars slowly, then mute their part and sing with the others. A director prepares each edition once.

## Rehearse a cappella

Songs without a prepared guide start with **Choir · Classical** and no reverb. Choose **Choir · Pop** for shorter attacks. Both use recorded vowels from [VocalSet](THIRD_PARTY.md), licensed separately under CC BY 4.0. Choose **Rehearsal room**, **Concert hall** or **Cathedral** to hear reflections. New sessions with a prepared guide default to **Concert hall**. **Sing lyrics** layers a clear central voice with quieter, independently timed voices on either side. The same phrasing and room are mixed down to mono in practice downloads. Each song remembers these choices on this device. Both sampled sounds work offline in rehearsal books and WAV mixes.

Try **Only me** to learn your line, then **Without me** to sing it against the other parts. Synthesized Ah and Ooh, piano, piano on your part with the choir behind you, and pure tones remain available.

- On the rehearsal home screen, choose **Suomi** for Finnish practice controls.
- Choose **Hear pitch**, then **Check my tuning**. On HTTPS or localhost, grant microphone access to compare a sustained solo note with the entrance. The tuner runs locally for up to 30 seconds. It saves and uploads no audio.
- Pause in lyrics view to hear the current bar spoken in English, Finnish, Swedish, French, German, Italian or Spanish. This needs lyrics in the score and a local voice installed for the language. Choose **Sing lyrics** for a pitched guide in the same language.

### Sing the words

In the sound menu, choose **Sing lyrics** and the score's language. Select **Only me**, slow the passage to 70% and open the lyrics view. For songs with numbered verses, the verse selector controls both the displayed words and playback. With the choir enabled each staff sings its own syllables. WAV mixes and offline books use the same voices as the player.

When **Use natural voices** appears, tap it to restore the prepared English voices at their recorded tempo and original octave. The guide follows the mixer, bar selection and loops. Other speeds stretch the recording. Extreme speeds can blur consonants. See [preparing voices](docs/natural-voices.md) to render an edition locally.

Unprepared notes, other languages, additional verses and shifted octaves use recorded vowels with synthesized consonants. The player estimates pronunciation from spelling. Short syllables, names, irregular words and high notes can be hard to understand. Check the lyrics against the score after scanning. A part without lyrics uses an open vowel. Choose **Choir · Classical** or **Choir · Pop** to return to the recorded vowel sounds.

## Start locally

Use Node.js 24 and npm. From the project root run

```sh
npm ci
npm run build
HOST=127.0.0.1 node backend/dist/server.js
```

Open [Songs](http://localhost:3001/?library=1). Choose **Add song → Import MusicXML** to try a bundled example or select one or more MusicXML, XML or MXL files. For development, run `npm run dev` and use localhost port 5173.

For scans, start Docker and run `npm run omr:build`. The worker targets Linux amd64. On Apple silicon, enable x86 emulation. No OpenAI account or API credits are required.

## Prepare a song

1. Choose **Songs → Add song → PDF or photos**. Select one PDF or several page photos. Drag-free controls let you rotate, reorder or remove photos. A browser that cannot decode a camera format needs JPEG or PNG instead.
2. Select English, Finnish, Swedish, French, German, Italian or Spanish for lyric recognition. The defaults allow 20 pages and 50 MiB. Test a page before scanning the whole arrangement.
3. Compare the draft with the original. Check entrances, divisions, repeats, words and any bars flagged for review. Recognition can miss notes even when the measure adds up. Use the note editor for small fixes or export to a notation editor and reimport for structural changes.
4. Save a rehearsal edition after review. Use the **…** menu in Songs to rename, archive, restore, export or plan a rehearsal. **This week** sets the order, date and director’s message. All active editions are visible to singers.

## Invite singers on a hosted site

Sign in with the director key. Open **Songs → Singers**, enter a short name and choose **Create key**. Copy the invitation while it is visible and share it privately. Use one key per person. If a key is lost, revoke it and create another. Revocation ends online access on all of that singer’s devices. Previously downloaded files and offline copies stay on those devices.

## Practice

Open Songs, search by title and tap an edition. Select a part, try solo and then mute it. Tap a bar to start there, set a loop, adjust speed or follow lyrics. Notes and practice choices stay in that browser. Save an edition for offline practice on HTTPS or localhost and check it in airplane mode before leaving home. Downloaded copies can outlive an archived edition. Only share music you have permission to distribute.

## Hosting and maintenance

The default server supports a trusted LAN. Loopback with a localhost host header has editor access. LAN visitors can read published editions and send reports. Keep the port private. Use [the hosted setup](deploy/README.md) for private HTTPS access with choir keys.

Completed drafts and editions live in `backend/data` by default. Back up the library while edits are paused. Keep a second copy off the server. Restore into an empty location, verify it and point `DATA_DIR` at that directory. Back up credentials separately.

```sh
npm run library -- check backend/data
npm run library -- backup backend/data ../choir-backup
npm run library -- restore ../choir-backup ../choir-restored
```

Run `npm test`, `npm run typecheck`, `npm run build` and `npm run test:browser` with Google Chrome installed. See the [score support matrix](docs/score-support.md), [design decisions](docs/decisions.md) and [original assessment](docs/choir-overhaul.md).

## License

[MIT](LICENSE) covers NoteTool. Third-party dependencies and separately installed tools retain their own licenses, including Audiveris and PyMuPDF under their respective AGPL terms. The repository contains two small music fixtures. Imported arrangements, recordings and private libraries are outside the software license.
