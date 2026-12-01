---
name: ttml-processor
description: >-
  Apple Music TTML and AMLL synchronized lyrics pipeline with a built-in AMLL TTML DB
  submission gate (lyric_checker_bot rules). Use when creating, editing, validating,
  translating (信达雅), romanizing (Option C), attributing singers, structuring song parts
  (itunes:songPart), or preparing a pull request for amll-dev/amll-ttml-db.
---

# Apple Music TTML & AMLL TTML DB Lyrics Engineering Guide

Author, translate, romanize and validate word-synced TTML lyrics that satisfy both the
Apple Music schema and the **AMLL TTML DB** review rules
(<https://github.com/amll-dev/amll-ttml-db/wiki>). Everything here is enforceable by the
bundled CLI — run the gate instead of eyeballing.

---

## 1. Workflow

```bash
# Phase 0 — dedupe: is the song already in the DB?
#   search https://amlldb.bikonoo.com/search.html first; a hit means 歌词补正, not 歌词提交

# Phase 1 — structure & vocalists (optional, Genius)
bun scripts/fetch_genius_parts.ts "<artist> <title>" --ttml

# Phase 2 — lightweight workspace + platform metadata
bun scripts/ttml_pipeline.ts export song.ttml -o workspace.json
bun scripts/fetch_song_meta.ts "<artist> <title>" --apply workspace.json

# Phase 3 — translate + fill numeric GitHub id/login, platform ids, aliases
#   edit translation / bg_translation in workspace.json, then audit §3

# Phase 4 — build (defaults are AMLL-DB safe)
bun scripts/ttml_pipeline.ts build song.ttml workspace.json -o out.ttml [--segment] [--space trailing] [--aux both] [--single-column]

# Phase 5 — gate: must print "[PASS] AMLL TTML DB submission gate satisfied"
bun scripts/validate_ttml.ts out.ttml --db
bun scripts/validate_ttml.ts out.ttml --rules   # rule table

# Phase 6 — repo checks
bun test && bun run check
```

Run from `skills/ttml-processor/`; `--json` emits machine-readable findings.
`node_modules` is not shipped with the skill — run `bun install` once in the skill directory
before the first command.

---

## 2. Workspace schema (`workspace.json`)

Export strips syllable spans (70–95% smaller) while every millisecond timestamp stays in the
source TTML; `build` merges the text back without touching timing.

```json
{
  "meta": {
    "title": "Song Title",
    "artists": "Official Release Artist",
    "album": "Album Name",
    "author": "50987405",
    "authorLogin": "someone",
    "translationLang": "zh-Hans",
    "romanLang": "ko-Latn",
    "songwriters": ["Lyricist", "Composer"],
    "extraAmllMeta": {
      "ncmMusicId": "2666660478",
      "qqMusicId": "557082683",
      "spotifyId": "5WGoYp5w3ZRnlD8XGctrJq",
      "appleMusicId": "1791675586",
      "isrc": "FR10S2554585"
    },
    "agents": { "v1": "Karina", "v2": "Winter" }
  },
  "lines": [
    {
      "key": "L1",
      "part": "Verse",
      "agent": "v1",
      "text": "꽃을 피워 catwalking",
      "translation": "繁花盛放 步步傲然穿行"
    },
    {
      "key": "L2",
      "part": "Chorus",
      "agent": "v1 v2",
      "text": "Watch how I let it all unfold",
      "translation": "且看我如何让万物全数破晓",
      "bg_text": "(일라)",
      "bg_translation": "(快苏醒吧)"
    }
  ]
}
```

- `author` = **numeric** GitHub user id (`ttmlAuthorGithub`); `authorLogin` = username. The
  upstream checker rejects a login in `ttmlAuthorGithub`.
- `extraAmllMeta` accepts repeated keys (aliases, per-region ids) but never a repeated
  key+value pair; keep values as pure names/ids (no `演唱：` style labels).
- Platform ids are **mandatory** (at least one of ncm/qq/spotify/apple); `album` is mandatory,
  a single uses the song title.

---

## 3. Mandatory audit before building

### 3.1 Metadata gate (hard errors)
- `musicName`, `artists`, `album`, ≥1 platform id, numeric `ttmlAuthorGithub` +
  `ttmlAuthorGithubLogin` — all required by `lyric_checker_bot`.
- Official studio credits only: strip `(Live)`, `(Remix)`, `(Inst.)`; verify aliases and
  per-region ids (Apple `cn/hk/kr/jp/us` + Spotify) rather than inventing them.
- `<songwriters>` (lyricist/composer only, no arrangers/producers) is recommended by Apple
  Music; fill it whenever credits are verifiable.
- Duplicate identity across agents, line keys and meta pairs is a review finding.

### 3.2 Typesetting (the most rejected area)
- One timed syllable per CJK character (`--segment`); Latin splits keep one vowel phoneme per
  syllable (plosives may stand alone) and never exceed dictionary syllable counts.
- Word spaces are **plain text nodes between spans** (AMLL DB canonical, `--space separate`);
  leading spaces inside a span are errors, trailing ones are review findings.
  Use `--space trailing` only when the deliverable is Apple-Music-shaped.
- Background vocals: exactly one `(...)` pair, own line directly after the lead line,
  translations/romans nested inside `x-bg`.
- No blank lines, no emoji/kaomoji, no trailing `。，,`; line breaks follow meaning (keep at
  least a full clause) unless singers alternate or the line overflows the render width.
- Overlaps are allowed for duets, interlocking lines and mixing — never fake timestamps to
  trigger or suppress an interlude.

### 3.3 Translation (信 · 达 · 雅)
- Fresh, direct source→target work; no pivoting through English, no machine/scraped lyrics.
- Localize hooks and lore into one consistent target expression; do not leave a foreign hook
  untranslated. Chants get sensory, singable wording; pure breath fillers are dropped.
- Ban hollow tropes (`浩瀚苍穹`, `涅槃之火`, `宿命羁绊`) and lazy prose; ground images in
  concrete nouns and verbs.
- Do not mix two languages under one language tag; use BCP-47 (`zh-Hans`, `zh-Hant`,
  `ja-Latn`, `ko-Latn`, `zh-Latn-jyutping`).

### 3.4 Transliteration (Option C)
- Pure Latin lines emit no transliteration; mixed lines strip Latin words and romanize only
  non-Latin characters.
- One standard per language tag (`ja-Latn` = Hepburn only; Kunrei/Passport need
  `ja-Latn-x-kunrei`). ん before a vowel takes an apostrophe (`shin'i`); sokuon/ん stay glued
  to their neighbour, otherwise separate syllables with spaces.
- Timed transliterations live in `<transliterations>` (AMLL `word.romanWord`); do not also
  emit `x-roman` for the same language.

### 3.5 Auxiliary tracks (double-translation trap)
One language may appear **either** inline `x-translation` **or** in `<head><translations>`,
never both — AMLL appends the head track to the inline one and the line renders twice.
Defaults: `--aux split` (translations inline, transliterations in the head). `--aux both` is
only for legacy Apple+AMLL dual delivery and is reported by rule `DB13`.

### 3.6 Agents & layout
- AMLL DB convention (格式规范 §4.1): `person` for soloists (`v1`…), `group` for unison /
  `v1000`, `other` for `v2000`. Every `<p>` carries `ttm:agent`, even in a one-vocalist song.
- `--single-column` declares everything as `type="group"` to suppress AMLL's split duet view;
  this is an AMLL Player presentation choice, not a DB requirement.

---

## 4. Submission (歌词提交 / 歌词补正)

1. Title: `[歌词提交] Artist - Song` or `[歌词补正] Artist - Song`; wrong type = rejection.
2. 补正/修正 must not alter existing content except additions/corrections, must cite the
   previous PR number in 备注, and must keep the original author's GitHub id + login.
3. Same song: 7-day cooldown between submissions (exceptions: unparsable TTML, missing
   metadata, forced corrections).
4. Provide a direct TTML URL (the bot fetches it) plus a source/audio link when the track is
   region-locked.
5. HOYO-MiX and IP tracks: per-region metadata is mandatory, word-level timing required,
   stricter grammar/timing/translation review.

---

## 5. References

- **DB compliance rules**: [references/amll_db_compliance.md](references/amll_db_compliance.md)
  (rule IDs `DB01–DB26`, upstream clauses, submission checklist)
- **Schema**: [references/ttml_spec.md](references/ttml_spec.md) (namespaces, metadata tree, aux tracks)
- **Copy standards**: [references/translation_and_style.md](references/translation_and_style.md)
  (信达雅, punctuation, spacing, timing guardrails)
- **Agents**: [references/agents_and_duet.md](references/agents_and_duet.md) (agent typing, duet layout)
