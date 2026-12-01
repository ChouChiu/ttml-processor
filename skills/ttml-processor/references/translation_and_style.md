# Lyric Translation, Typesetting & Timing Standards (信 · 达 · 雅)

Literary and review standards for AMLL TTML DB submissions: the translation must read like a
lyric, and the file must survive the reviewer's line-by-line pass.

---

## 1. Concept alignment

1. **Persona**: match the artist's register (girl-crush, dark cyberpunk, retro disco, ballad…).
2. **Lore**: keep album/worldview imagery consistent across the whole file.
3. **Groove**: BPM and genre dictate diction — clipped defiance for trap/drill, airy phrasing
   for R&B, clipped consonants for dance-pop.

---

## 2. Translation directives

1. **Zero copy**: never reuse machine output, web lyric sheets or someone else's translation.
   If a translation must quote a video-platform work, credit the source.
2. **Direct**: source language → target language, no English pivot for Korean/Japanese.
3. **Hook localization**: recurring foreign hooks and titles get one fixed target expression;
   never leave a hook in English just because it is singable.
4. **Chants vs fillers**: rhythm chants get sensory, four-character-friendly wording; pure
   breaths, sighs and `la-la` padding are dropped from the subtitle.
5. **Consistency**: a term is translated the same way every time it recurs (names, places,
   invented vocabulary), and kept consistent with `musicName`/`album` aliases.

---

## 3. Diction guardrails

- **No AI tropes**: 浩瀚苍穹, 涅槃之火, 宿命羁绊, 浴火重生, 绝世容颜.
- **No lazy prose**: 我好难过, 再喝一杯酒吧, 赶紧结束这一切.
- **Concrete nouns and verbs**: mirrors, neon, asphalt, petals, static, teeth.
- **Meter**: syllable count and caesura follow the beat; repeated choruses must rhyme the same
  way each time.
- **Slang**: read it in context (`crash out` → 彻底爆发, `tap out` → 认输, `catwalking` → 步步傲然),
  never transliterate it into nonsense.

---

## 4. Copy & punctuation (uploads §2, §3)

- No credits, emoji, kaomoji or stage directions inside lyric lines.
- Line endings: no `。`/`，`/`,`/`.`; `!`, `?` and quotes are fine. Translations should not
  end with `，`/`。` either.
- English: first word capitalized, proper nouns/brands capitalized, acronyms as used, religious
  pronouns capitalized in worship songs. Japanese: prefer `「」『』`; never write readings in
  parentheses (`あの時（とき）` ❌).
- Use half-width punctuation for Latin text and full-width for CJK; one space between words,
  never leading/trailing spaces inside a syllable.
- NSFW translations may stay faithful but should keep the register reviewable.
- Political/humanitarian-offensive tracks: do not translate (and do not submit domestic tracks
  of that kind at all).

---

## 5. Structure & timing guardrails

1. **Never touch timing** while translating: `begin`/`end` of `<p>`, `<div>` and syllables are
   read-only.
2. **Aux tracks**: one language lives in exactly one container (inline `x-translation` or head
   `<translations>`), otherwise AMLL renders the line twice.
3. **Line splitting**: keep at least one semantic clause; split only for alternating singers,
   long pauses (≥1 s), breath points, chanted delivery, or overflow at 1080p/100%/default font.
4. **Overlap**: duets, interlocking lines and mix bleed may overlap; never overlap two
   consecutive lines of the same singer.
5. **Interludes**: let real gaps create them; do not stretch or shrink timings to force one.
6. **Background vocals**: own line(s) after the lead line, one `(...)` pair, translation and
   romanization nested inside `x-bg`.
7. **Transliteration**: pure Latin lines emit none; mixed lines romanize only non-Latin runs;
   one standard per language tag (Hepburn `ja-Latn`, `ja-Latn-x-kunrei` for others); ん before a
   vowel takes an apostrophe; sokuon/ん stay glued.
