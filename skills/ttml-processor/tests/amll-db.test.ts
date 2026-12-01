import { describe, expect, it } from "bun:test";
import {
	AMLL_DB_RULES,
	formatRuleTable,
	lintAmllDb,
} from "../src/ttml/amll-db";
import { validateTtml } from "../src/ttml/validate";

const META = `
<amll:meta key="musicName" value="Song"/>
<amll:meta key="artists" value="Artist"/>
<amll:meta key="album" value="Album"/>
<amll:meta key="ncmMusicId" value="123456"/>
<amll:meta key="ttmlAuthorGithub" value="50987405"/>
<amll:meta key="ttmlAuthorGithubLogin" value="someone"/>
`;

const AGENT =
	'<ttm:agent type="person" xml:id="v1"><ttm:name type="full">Singer</ttm:name></ttm:agent>';

const LINE = (key: string, begin: string, end: string, inner: string) =>
	`<p begin="${begin}" end="${end}" itunes:key="${key}" ttm:agent="v1">${inner}</p>`;

const SPANS = (begin: string, end: string) => {
	const beginMs = Number.parseFloat(begin) * 1000;
	const endMs = Number.parseFloat(end) * 1000;
	const mid = (beginMs + endMs) / 2000;
	return `<span begin="${begin}" end="${mid.toFixed(3)}">雨</span> <span begin="${mid.toFixed(3)}" end="${end}">上</span>`;
};

/** Builds a namespaced TTML document with an explicit body duration */
function dbTtml({
	meta = META,
	agents = AGENT,
	itunes = "",
	body = `<div itunes:songPart="Verse" begin="0.000" end="5.000">${LINE("L1", "0.000", "5.000", `${SPANS("0.000", "2.500")}<span ttm:role="x-translation" xml:lang="zh-Hans">雨中</span>`)}</div>`,
	dur = "00:30.000",
} = {}): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:tts="http://www.w3.org/ns/ttml#styling" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:amll="http://www.example.com/ns/amll" xml:lang="ja" itunes:timing="Word">
  <head><metadata>${agents}${meta}${itunes}</metadata></head>
  <body dur="${dur}">${body}</body>
</tt>`;
}

const hasError = (res: { errors: string[] }, rule: string) =>
	res.errors.some((e) => e.startsWith(`[${rule}]`));
const hasWarning = (res: { warnings: string[] }, rule: string) =>
	res.warnings.some((w) => w.startsWith(`[${rule}]`));

describe("lintAmllDb", () => {
	it("passes a DB-compliant document", () => {
		const res = lintAmllDb(dbTtml());
		expect(res.errors).toEqual([]);
		expect(res.valid).toBe(true);
	});

	it("enforces the upstream CI gate: album, platform id, numeric author, login", () => {
		const res = lintAmllDb(
			dbTtml({
				meta: `
<amll:meta key="musicName" value="Song"/>
<amll:meta key="artists" value="Artist"/>
<amll:meta key="ttmlAuthorGithub" value="someone"/>
`,
			}),
		);
		expect(hasError(res, "DB03")).toBe(true);
		expect(hasError(res, "DB04")).toBe(true);
		expect(hasError(res, "DB05")).toBe(true);
		expect(hasError(res, "DB06")).toBe(true);
	});

	it("flags keys that are not continuous from L1", () => {
		const line = (key: string, i: number) =>
			LINE(key, `${i}.000`, `${i + 1}.000`, SPANS(`${i}.000`, `${i}.500`));
		const res = lintAmllDb(
			dbTtml({
				body: `<div begin="0.000" end="3.000">${line("L1", 0)}${line("L3", 1)}</div>`,
			}),
		);
		expect(hasWarning(res, "DB11")).toBe(true);
	});

	it("flags double translation when a language lives in both tracks", () => {
		const res = lintAmllDb(
			dbTtml({
				itunes:
					'<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal"><translations><translation type="subtitle" xml:lang="zh-Hans"><text for="L1">雨中</text></translation></translations></iTunesMetadata>',
			}),
		);
		expect(hasWarning(res, "DB13")).toBe(true);
	});

	it("requires a type on <translation>", () => {
		const res = lintAmllDb(
			dbTtml({
				itunes:
					'<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal"><translations><translation xml:lang="zh-Hant"><text for="L1">雨中</text></translation></translations></iTunesMetadata>',
			}),
		);
		expect(hasWarning(res, "DB14")).toBe(true);
	});

	it("flags word spaces inside syllable spans and repeated spaces", () => {
		const res = lintAmllDb(
			dbTtml({
				body: `<div begin="0.000" end="5.000">${LINE("L1", "0.000", "5.000", '<span begin="0.000" end="1.000"> 雨 </span><span begin="1.000" end="2.000">上</span><span ttm:role="x-translation" xml:lang="zh-Hans">雨中</span>')}</div>`,
			}),
		);
		expect(hasWarning(res, "DB22")).toBe(true);
	});

	it("flags background vocals without exactly one parenthesis pair", () => {
		const res = lintAmllDb(
			dbTtml({
				body: `<div begin="0.000" end="5.000">${LINE("L1", "0.000", "5.000", '<span begin="0.000" end="2.000">雨</span><span ttm:role="x-bg"><span begin="2.000" end="3.000">((上</span></span><span ttm:role="x-translation" xml:lang="zh-Hans">雨中</span>')}</div>`,
			}),
		);
		expect(hasWarning(res, "DB21")).toBe(true);
	});

	it("fails on syllable timing that flows backwards", () => {
		const res = lintAmllDb(
			dbTtml({
				body: `<div begin="0.000" end="5.000">${LINE("L1", "0.000", "5.000", '<span begin="2.000" end="3.000">雨</span><span begin="1.000" end="4.000">上</span><span ttm:role="x-translation" xml:lang="zh-Hans">雨中</span>')}</div>`,
			}),
		);
		expect(hasError(res, "DB10")).toBe(true);
	});

	it("allows background vocals to overlap the lead line", () => {
		const res = lintAmllDb(
			dbTtml({
				body: `<div begin="0.000" end="5.000">${LINE("L1", "0.000", "5.000", '<span begin="0.000" end="5.000">Watch how I let it all unfold</span><span ttm:role="x-bg"><span begin="2.000" end="5.000">(oh</span> <span begin="3.000" end="4.000">yeah)</span></span><span ttm:role="x-translation" xml:lang="zh-Hans">且看</span>')}</div>`,
			}),
		);
		expect(hasError(res, "DB10")).toBe(false);
	});

	it("flags lines ending with a comma or period", () => {
		const res = lintAmllDb(
			dbTtml({
				body: `<div begin="0.000" end="5.000">${LINE("L1", "0.000", "5.000", '<span begin="0.000" end="2.000">雨，</span><span ttm:role="x-translation" xml:lang="zh-Hans">雨</span>')}</div>`,
			}),
		);
		expect(hasWarning(res, "DB20")).toBe(true);
	});

	it("merges DB findings into the amll-db validation profile", () => {
		const res = validateTtml(dbTtml({ meta: "" }), { profile: "amll-db" });
		expect(res.valid).toBe(false);
		expect(hasError(res, "DB01")).toBe(true);
		expect(
			res.warnings.some((w) => w.includes("Missing or empty <ttm:title>")),
		).toBe(true);
	});
});

describe("AMLL_DB_RULES", () => {
	it("documents every rule with a severity and an upstream clause", () => {
		const rules = Object.values(AMLL_DB_RULES);
		expect(rules.length).toBeGreaterThanOrEqual(20);
		for (const rule of rules) {
			expect(rule.id).toMatch(/^DB\d{2}$/);
			expect(["error", "warning", "info"]).toContain(rule.severity);
			expect(rule.doc.length).toBeGreaterThan(0);
		}
		expect(formatRuleTable()).toContain("DB05");
	});
});
