# AMLL TTML DB Compliance Reference

Condensed from the upstream wiki and the repository checker, so a submission passes both the
automated gate and human review.

- Wiki: <https://github.com/amll-dev/amll-ttml-db/wiki>
  - [格式规范](https://github.com/amll-dev/amll-ttml-db/wiki/%E6%A0%BC%E5%BC%8F%E8%A7%84%E8%8C%83) — file format
  - [上传歌词](https://github.com/amll-dev/amll-ttml-db/wiki/%E4%B8%8A%E4%BC%A0%E6%AD%8C%E8%AF%8D) — content rules
  - [审核歌词](https://github.com/amll-dev/amll-ttml-db/wiki/%E5%AE%A1%E6%A0%B8%E6%AD%8C%E8%AF%8D) — reviewer criteria
- Gate: `scripts/lyric_checker_bot/src/validator.rs` (hard CI errors)

---

## 1. Hard gate (`bun scripts/validate_ttml.ts file.ttml --db`)

| ID | Rule | Upstream |
| :--- | :--- | :--- |
| DB01 | `musicName` (or `<ttm:title>`) present | bot: 未包含歌曲名称信息 |
| DB02 | `artists` present | bot |
| DB03 | `album` present; a single uses the song title | bot |
| DB04 | ≥1 platform id (`ncmMusicId`/`qqMusicId`/`spotifyId`/`appleMusicId`) | bot |
| DB05 | `ttmlAuthorGithub` non-empty **and all digits** | bot |
| DB06 | `ttmlAuthorGithubLogin` non-empty | bot |
| DB07 | ≥1 line, not every timestamp 0 | bot: 歌词内容为空 / 时间戳均为 0 |
| DB08 | Every line has content | bot |
| DB09 | Line `end ≥ begin` | bot |
| DB10 | Syllable `end ≥ begin`; lead syllables strictly monotonic (start ≥ previous end) | bot: 时间倒流 |

Background vocals are excluded from DB10: a background line may legitimately overlap the lead
line. Only direct lead children of `<p>` are checked.

---

## 2. Review findings (warnings/info)

| ID | Rule | Upstream |
| :--- | :--- | :--- |
| DB11 | `itunes:key` continuous `L1…LN` across the whole document | 格式规范 §7.2 |
| DB12 | Every `<p>` has `ttm:agent` (even solo songs) | 格式规范 §7.2 |
| DB13 | One language must not appear in both `<translations>` and inline `x-translation` | 格式规范 §5 |
| DB14 | `<translation>` carries `type="subtitle"` or `"replacement"` | 格式规范 §5 |
| DB15 | No duplicate key+value in `amll:meta`; values hold only names/ids | 上传歌词 §1.2 |
| DB16 | `<ttm:title>` must not repeat a `musicName` value | 格式规范 §4.1 |
| DB17 | `xml:lang` is BCP-47 | 格式规范 §3.2 |
| DB18 | `body@dur` ≥ last timestamp | 格式规范 §2 |
| DB19 | `itunes:songPart` from the recommended set; `itunes:song-part` deprecated | 格式规范 §7.1 |
| DB20 | No trailing `。，,`, no emoji/kaomoji | 上传歌词 §2 / §3.1 |
| DB21 | `x-bg` wrapped in exactly one half-width `(...)` pair | 格式规范 §7.3 |
| DB22 | No leading space inside a syllable span, no repeated spaces, no trailing space (prefer a text-node space) | 上传歌词 §4.1 |
| DB23 | One CJK character per timed syllable (`--segment`) | 上传歌词 §4.2 |
| DB24 | Declared agents carry `<ttm:name type="full">` | 格式规范 §4.1 |
| DB25 | `<p>` carries `begin`/`end` | 格式规范 §6.1 |
| DB26 | Optional declarations (XML prolog, `xmlns:tts`, BOM) — informational only | 格式规范 §2 |

`bun scripts/validate_ttml.ts --rules` prints the live table.

---

## 3. File-level format rules

- Root `<tt>`; namespaces `tt`, `ttm`, `itunes`, `amll` are what matter; `tts` only when ruby
  is used. Real DB files ship without an XML prolog and without `xmlns:tts`.
- Timestamps: `ss`, `mm:ss[.xxx]`, `hh:mm:ss[.xxx]`; half-width colons only, ≤ 3 segments,
  no unit letters.
- `<p>` holds one line; `<span begin end>` holds one syllable; never `<br>`.
- `<div itunes:songPart>` sections are optional but recommended
  (`Intro`, `Verse`, `PreChorus`, `Chorus`, `PostChorus`, `Bridge`, `Outro`, `Refrain`,
  `Instrumental`); their bounds must contain every child line.
- Ruby (furigana/pinyin) uses the TTML2 four-layer model:
  `tts:ruby="container" > "base" + "textContainer" > "text"`; the base carries no timing.
- Do not reformat a submitted file: formatting may eat spaces that follow `</span>`.

---

## 4. Metadata rules

Preset keys (exact spelling): `musicName`, `artists`, `album`, `songwriter`, `ncmMusicId`,
`qqMusicId`, `spotifyId`, `appleMusicId`, `isrc`, `ttmlAuthorGithub`, `ttmlAuthorGithubLogin`.
Custom keys are allowed (e.g. `biliId`, instrument roles) but still need clean values.

- A key may repeat for aliases, translations of the title, per-region ids, or multiple ISRCs;
  an identical key+value pair may not repeat.
- Platform ids describe **the versions this TTML actually times**: one file per platform when
  each platform needs its own timing.
- Region sweep for Apple/Spotify: `cn` (Apple only), `hk|mo|tw`, `kr`, `jp`, `us`.
- `ttmlAuthorGithub` is the numeric id, `ttmlAuthorGithubLogin` the username; both are
  required, and co-authors add both pairs.

---

## 5. Content & typesetting rules

- Line text only; no credits, emoji, kaomoji or stage directions inside lyrics.
- Japanese: prefer `「」『』` over Western quotes; never annotate kanji readings in parentheses.
- English: sentence case for the first word, proper nouns and brands capitalized, acronyms as
  used, no trailing period/comma.
- Translations avoid trailing `，。`; no emoji unless the source does.
- Splitting: keep at least a semantic clause per line; split only when singers alternate or the
  line overflows a 1080p / 100% / default-font window. Long pauses (≥1 s), breath points and
  chanted/virtual-singer delivery justify extra splits.
- Blank lines (lead or background) are forbidden; background lines follow their lead line.
- No fabricated timings: let `end`/`begin` gaps create interludes naturally.

---

## 6. Submission checklist

```
[ ] searched https://amlldb.bikonoo.com/search.html — new song or 补正?
[ ] title: "[歌词提交] Artist - Song" / "[歌词补正] Artist - Song"
[ ] 补正 cites the previous PR and keeps the original author id + login
[ ] no submission for the same song within 7 days
[ ] direct TTML URL + source/audio link for locked tracks
[ ] --db gate passes; DB13/DB16/DB20–DB22 clean
[ ] per-region Apple/Spotify ids collected (mandatory for HOYO-MiX)
```
