# TTML Schema Quick Reference (Apple Music + AMLL DB)

What the parser, the AMLL engine and the DB reviewers actually read. Anything not listed here
is ignored or optional.

---

## 1. Document skeleton

```xml
<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml"
    xmlns:ttm="http://www.w3.org/ns/ttml#metadata"
    xmlns:tts="http://www.w3.org/ns/ttml#styling"
    xmlns:itunes="http://music.apple.com/lyric-ttml-internal"
    xmlns:amll="http://www.example.com/ns/amll"
    xml:lang="ko" itunes:timing="Word">
  <head>
    <metadata>
      <ttm:agent type="person" xml:id="v1"><ttm:name type="full">Karina</ttm:name></ttm:agent>
      <ttm:agent type="group" xml:id="v1000"><ttm:name type="full">aespa</ttm:name></ttm:agent>

      <amll:meta key="musicName" value="Supernova"/>
      <amll:meta key="artists" value="aespa"/>
      <amll:meta key="album" value="Armageddon - The 1st Album"/>
      <amll:meta key="ncmMusicId" value="2666660478"/>
      <amll:meta key="qqMusicId" value="557082683"/>
      <amll:meta key="ttmlAuthorGithub" value="50987405"/>
      <amll:meta key="ttmlAuthorGithubLogin" value="someone"/>

      <amll:vocals>
        <vocal key="1" value="Karina"/>
        <vocal key="2" value="Winter"/>
      </amll:vocals>

      <iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal">
        <songwriters><songwriter>KENZIE</songwriter></songwriters>
        <transliterations>
          <transliteration xml:lang="ko-Latn"><text for="L1">kkocheul piwo</text></transliteration>
        </transliterations>
      </iTunesMetadata>
    </metadata>
  </head>
  <body dur="03:15.000">
    <div itunes:songPart="Verse" begin="0:10.200" end="0:13.400">
      <p begin="0:10.200" end="0:13.400" itunes:key="L1" ttm:agent="v1">
        <span begin="0:10.200" end="0:11.100">꽃을</span> <span begin="0:11.100" end="0:12.000">피워</span>
        <span ttm:role="x-translation" xml:lang="zh-Hans">繁花盛放</span>
      </p>
    </div>
  </body>
</tt>
```

- The `itunes` namespace URI appears in the wild as both `http://music.apple.com/lyric-ttml-internal`
  and `http://itunes.apple.com/lyric-ttml-extensions`; parsers match the prefix, not the URI.
- `xmlns:tts` is only needed for ruby; `<?xml ?>` prolog is optional upstream.
- `itunes:timing="Word|Line"` is decorative; the parser detects word timing from the spans.

---

## 2. Timing

| Value | Meaning |
| :--- | :--- |
| `ss`, `mm:ss`, `hh:mm:ss` (+ `.xxx`) | half-width colons, ≤ 3 segments, no unit letters |
| Nesting | child timestamps must stay inside the parent (`span` ⊆ `p` ⊆ `div` ⊆ `body@dur`) |
| Monotonic | lead syllables of one line never start before the previous one ends |
| Overlap | allowed across agents, duets and mixes; background vocals may cross the lead line |

---

## 3. Lines, syllables and spaces

- One line per `<p>`, `itunes:key="L1…LN"` continuous across the whole document.
- Word timing: one `<span begin end>` per syllable; line timing mode puts text directly in `<p>`.
- **Spaces**: AMLL DB stores the word space as plain text between spans
  (`</span> <span …>` = `--space separate`, the default). Apple Music instead keeps the space
  inside the span (`<span>You </span>` = `--space trailing`). Never both, never leading.
- Ruby: `<span tts:ruby="container"><span tts:ruby="base">所</span><span tts:ruby="textContainer"><span tts:ruby="text" begin end>しょ</span></span></span>`;
  the base has no timing.

---

## 4. Metadata

- `<ttm:title>` and `amll:meta key="musicName"` both map to the title — emit only one
  (`--ttm-title` restores the tag for Apple-only pipelines).
- `amll:meta` keys may repeat for aliases and per-region ids; values must stay clean.
- Required for the DB: `musicName`, `artists`, `album`, ≥1 platform id, numeric
  `ttmlAuthorGithub` + `ttmlAuthorGithubLogin`.
- Agents: `person` (soloist, `v1…`), `group` (unison / `v1000`), `other` (`v2000`); compound
  ids such as `v1 v2` describe two singers on one line and are declared as `group`.

---

## 5. Auxiliary tracks

Two legal containers, one language each:

| Track | Container | Consumed by |
| :--- | :--- | :--- |
| Translation | inline `<span ttm:role="x-translation" xml:lang="zh-Hans">` | AMLL line subtitle |
| Translation | head `<translations><translation type="subtitle" xml:lang="zh-Hans"><text for="L1">` | Apple Music |
| Transliteration | head `<transliterations><transliteration xml:lang="ko-Latn"><text for="L1">` (timed spans give AMLL `word.romanWord`) | Apple + AMLL |
| Transliteration | inline `<span ttm:role="x-roman">` | AMLL fallback |

`--aux split` (default) = translations inline + transliterations in head, no duplication.
`--aux both` = legacy dual emission (triggers `DB13`). `--aux head` = Apple-native only.
Background vocals: wrap children in `<span ttm:role="x-bg">`, one `(...)` pair around the text.
