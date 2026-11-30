# Devya on YouTube

Educational videos for Devya's channel (`@DevyaSolutions`), narrated in the developer's own cloned voice, planned as one upload a day at 19:00 Cairo and staged as Private until the developer approves each one. The channel is **in English** (developer, 2026-11-30): new episodes are written and narrated in English, and an episode's `lang` (`en` or `ar`) picks the voice, the spellings, Whisper's language and the captions file. The Arabic uploads made before that stay Private, and the registry keeps their ids under `youtube.arabic`. The editorial plan (series, backlog, calendar, how it pays) is [`docs/youtube/plan.md`](../../docs/youtube/plan.md).

| File | What it is |
|---|---|
| [`episodes.json`](episodes.json) | **Registry**: every upload, long-form and Short. Holds the title, keywords, tags, hashtags, description lead, the project and devya.dev page it links, its 19:00 slot, its playlist and its YouTube id once uploaded |
| `scripts/<slug>.json` | A long-form's script. **Slides** are the screens; **beats** are the narration, one take each, with the keys each beat reveals and lights, and `marks` that move the screen on the word that names a thing |
| [`lexicon.json`](lexicon.json) | How a script word is spelled for the voice (`CLAUDE.md` → "Claude dot md", `443` → "four forty-three"), on top of the Catalyst kit's shared lexicon. Captions keep the word as written |
| `youtube.mjs` | Metadata composer and rules: the description (hook, the project's link, the devya.dev link, contact, chapters, music credit, hashtags), title, tag and chapter limits, the link rule, one upload a day. `render/validate.mjs` runs it, so the calendar gate and CI cover YouTube |
| `voice.mjs` | The cloned voice: ElevenLabs on the Devya Solutions account, one voice per language (English by default), `eleven_v4`, the settings the developer approved (stability 0.5, similarity 0.85, speaker boost, clone strength 0.3). Checks the quota before sending anything |
| `voicecheck.mjs` | The narration checks from the lesson kit's review gate: **words** (Whisper against the script, in the episode's language, compared by consonant skeleton), **tone** (each take's pitch and brightness against the episode's other takes; held heavy stretches) and **listen** (beats cut from the finished video's own sound, heard by Whisper with no prompt) |
| `timeline.mjs` | Where every take sits, what the screen shows when, chapters, and SRT captions from the voice's own character timings |
| `slides.mjs` | Slides in the www.devya.dev theme (black and silver, the official wordmark), 1920×1080 and 1080×1920 for Shorts (title on top, burned-in captions), and the 1280×720 thumbnail |
| `mix.mjs` | The narration on its timeline with a CC0 bed from `social/music/` looped under it, ducked to −38 LUFS under speech, mixed to −14 LUFS, true peak ≤ −1 dBTP. Refuses a silent narration track, and measures the voice in the finished file for the gate |
| `produce.mjs` | The pipeline, one stage at a time (below), and the **review gate** |
| `out/<slug>/` | What goes up with each video and stays as the record: `metadata.json` (title, description, tags, chapters, playlist, schedule), `captions.<lang>.srt`, `thumbnail.png`, `review.md` (the gate's report) |
| `build/` | Takes, clips, frames and the MP4s (git-ignored) |
| `covers.mjs` | Playlist covers: one 1280×720 template, in English, drawn from `playlists.<key>.cover` in `episodes.json`, brand-checked, written to `out/playlists/<key>.png` |

## Playlists and covers

Every playlist on the channel is in `episodes.json` → `playlists`, with its YouTube id, an English title and description, the lead video (`lead`), and its cover. The two product playlists (Moving Systems · Product Demos, Product Pitches) are listed too, though the pipeline makes no episodes for them. The channel carries **no frontend topics**: `youtube.mjs` refuses a frontend term in an episode's title, tags, keywords, hook, screen title or thumbnail, and in a playlist or its cover (the developer, 2026-11-30).

```bash
cd social/youtube
node covers.mjs --check     # the playlist rules only
node covers.mjs             # every cover → out/playlists/<key>.png
node covers.mjs ship-it     # one cover
```

YouTube takes a playlist's cover from a video's thumbnail. So in Studio, open the lead video, choose Thumbnail → Upload file → `out/playlists/<key>.png`, and Save. Every playlist is set to "Manually sorted", so its lead stays first and keeps the cover. When a lead video is replaced (for example by a re-upload), set the cover on the new lead and update `lead`.

## Making an episode

```bash
cd social/youtube
node produce.mjs quota                       # credits left on the voice account (never the key)
node produce.mjs narrate <slug> --dry-run    # what it would cost; refuses (exit 8) if it would need paying for
node produce.mjs narrate <slug>              # takes for every beat whose text or spelling changed
node produce.mjs check <slug>                # word and tone check of every take
node produce.mjs narrate <slug> --only B21   # retake a flagged beat; reword a phrase that fails twice
node produce.mjs narrate <slug> --only B01 --reserve 1400   # spend into the 5,000 reserve, for this run only (the developer's call)
node produce.mjs render <slug>               # slides, sound, video, captions, chapters, thumbnail, metadata; its Shorts too
node produce.mjs gate <slug>                 # the review gate, written to out/<slug>/review.md
node produce.mjs status                      # every episode, its gate and its YouTube id
```

First run in a fresh checkout: `cd social/render && pnpm install` (Playwright's cached Chromium), plus `ffmpeg` and `whisper-cli` with `~/.cache/whisper-cpp/ggml-large-v3-turbo-q5_0.bin`.

**The voice.** The key is read from `ELEVENLABS_API_KEY` if it is set, else the macOS Keychain (service "Devya Solutions ElevenLabs"). It is never printed, logged or written to a file. Check `node produce.mjs quota` names the Devya account before narrating: a shell that exports `ELEVENLABS_API_KEY` for other work bills that account instead (run with `env -u ELEVENLABS_API_KEY`). The voice id comes from a voice state file per language, outside this public repo, so no id lives here:
- English, `VOICE_STATE_EN`, default `~/.config/devya-social/youtube/voice.en.json`;
- Arabic, `VOICE_STATE_AR` or `VOICE_STATE`, default the lesson kit's `~/Projects/catalyst/_internal/video/voice/voice.constra.json`.

English takes skip lexicon spellings written in Arabic letters (all of the kit's lexicon, and entries like `200` → مِيتِين here). The Catalyst lessons use the same account, so `voice.mjs` keeps 5,000 credits in reserve. Every take sent is logged with its character count in `build/credits.jsonl`.

**The review gate** fails an episode (and each of its Shorts) on any of these:
- a take whose words Whisper does not hear as written (under 85%);
- a take off the episode's register (3 st, 4 dB darker), or with a held heavy stretch;
- a mark that fires on no word;
- a screen that holds still for more than 16 s while the voice talks;
- a picture that has not moved to the new state just after a change (frames sampled from the MP4);
- loudness off −14 ±1 LUFS, true peak over −1 dBTP, or a silent end screen;
- a voice that is buried or missing, **measured in the finished MP4**: inside the speech spans the sound sits more than 6 LU under −14, or less than 15 LU over the music the mixer laid under it, or the sentences stand less than 10 LU over the pauses between them (about 20 LU in a good mix, about 0 when the voice is gone or drowned). Loudness alone cannot tell: a video with no voice is still gained up to −14 LUFS, and the mixer's own sums say nothing about the file that comes out. A narration track that is silent is refused before mixing;
- a voice Whisper cannot hear in the finished video: four beats (two in a Short), spread over it and cut from its own sound with the music, must each be heard at 70% of their words or more, unprompted (a prompt can be echoed back over music alone);
- captions that overlap, run past three lines or leave a beat uncovered;
- chapters YouTube would refuse;
- a thumbnail that is not 1280×720 or fails the brand check;
- a video over 10 MB (the Studio upload step's limit; slides keep long-forms well under it);
- any metadata or link rule.

## Publishing

Uploads are staged in YouTube Studio from the ceo seat's Chrome, one at a time, from `out/<slug>/metadata.json`. The Devya channel's login lives only there. Each upload gets:
- the video;
- title and description;
- the playlist (Private);
- tags;
- category Education;
- language English (Arabic for an `ar` episode);
- not made for kids;
- the captions file in the episode's language;
- the thumbnail and an end screen (long-forms);
- visibility **Private**.

Nothing goes public, unlisted or scheduled until the developer approves it (their rule, 2026-11-28). `publishAt` is the proposed go-live slot. Once a video is approved, set it to Scheduled at that slot in Studio.

Once Studio gives the video its id, record it in `episodes.json` (`youtube.id`, `youtube.status`). After a video is public, add it to `social/videos.json` so social posts can link it. `validate.mjs --live` checks registered videos through oEmbed, which only answers for public videos.

**Channel limits until YouTube's one-time verification is done.** It needs the owner's phone or ID, so only the developer can do it.
- Description links are not clickable.
- A Short cannot link its full video ("Related video").
- Studio takes 10 uploads a day.

Nothing here posts to any other network.
