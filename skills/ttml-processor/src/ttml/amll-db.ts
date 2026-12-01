import type { CheerioAPI } from "cheerio";
import { NON_LATIN } from "../lang";
import type { ValidationResult } from "../types";
import {
	attrOf,
	isSyllableSpan,
	isWhitespaceText,
	lineAgent,
	lineKey,
	loadTtml,
	NAMESPACES,
	type Node$,
	ROLE,
	SELECTOR,
	sungText,
	textOf,
} from "./document";
import { parseTimestampToMs } from "./time";

/**
 * AMLL TTML DB 投稿门禁。
 *
 * The rules mirror the upstream repository checks:
 * - `scripts/lyric_checker_bot/src/validator.rs` (hard CI gate, errors)
 * - wiki 格式规范 / 上传歌词 / 审核歌词 (review criteria, warnings)
 *
 * Wiki: https://github.com/amll-dev/amll-ttml-db/wiki
 */

export type RuleSeverity = "error" | "warning" | "info";

export interface RuleMeta {
	id: string;
	title: string;
	severity: RuleSeverity;
	/** Upstream clause the rule enforces */
	doc: string;
}

export const AMLL_DB_RULES = {
	DB01: {
		id: "DB01",
		title: "Missing song title (musicName)",
		severity: "error",
		doc: "格式规范 §4.2 / lyric_checker_bot",
	},
	DB02: {
		id: "DB02",
		title: "Missing artists metadata",
		severity: "error",
		doc: "格式规范 §4.2 / lyric_checker_bot",
	},
	DB03: {
		id: "DB03",
		title: "Missing album metadata (single: same as title)",
		severity: "error",
		doc: "格式规范 §4.2 / lyric_checker_bot",
	},
	DB04: {
		id: "DB04",
		title: "No platform id (ncmMusicId / qqMusicId / spotifyId / appleMusicId)",
		severity: "error",
		doc: "格式规范 §4.2 / lyric_checker_bot",
	},
	DB05: {
		id: "DB05",
		title: "ttmlAuthorGithub must be the numeric GitHub user id",
		severity: "error",
		doc: "上传歌词 §1.2.1 / lyric_checker_bot",
	},
	DB06: {
		id: "DB06",
		title: "Missing ttmlAuthorGithubLogin",
		severity: "error",
		doc: "上传歌词 §1.2.1 / lyric_checker_bot",
	},
	DB07: {
		id: "DB07",
		title: "No lyric lines, or every timestamp is zero",
		severity: "error",
		doc: "lyric_checker_bot",
	},
	DB08: {
		id: "DB08",
		title: "Empty lyric line",
		severity: "error",
		doc: "上传歌词 §4 / lyric_checker_bot",
	},
	DB09: {
		id: "DB09",
		title: "Line end precedes line begin",
		severity: "error",
		doc: "格式规范 §6 / lyric_checker_bot",
	},
	DB10: {
		id: "DB10",
		title: "Syllable timing inverted or flowing backwards",
		severity: "error",
		doc: "格式规范 §6 / lyric_checker_bot",
	},
	DB11: {
		id: "DB11",
		title: "itunes:key missing or not continuous from L1",
		severity: "warning",
		doc: "格式规范 §7.2",
	},
	DB12: {
		id: "DB12",
		title: "Line without ttm:agent",
		severity: "warning",
		doc: "格式规范 §7.2",
	},
	DB13: {
		id: "DB13",
		title:
			"Same language translated both in <head> and inline (double translation)",
		severity: "warning",
		doc: "格式规范 §5 CAUTION",
	},
	DB14: {
		id: "DB14",
		title: "<translation> missing or invalid type",
		severity: "warning",
		doc: "格式规范 §5",
	},
	DB15: {
		id: "DB15",
		title: "amll:meta duplicate key+value, or a value carrying type noise",
		severity: "warning",
		doc: "上传歌词 §1.2",
	},
	DB16: {
		id: "DB16",
		title: "<ttm:title> duplicates a musicName value",
		severity: "warning",
		doc: "格式规范 §4.1",
	},
	DB17: {
		id: "DB17",
		title: "xml:lang is not a BCP-47 tag",
		severity: "warning",
		doc: "格式规范 §3.2",
	},
	DB18: {
		id: "DB18",
		title: "body@dur is shorter than the last timestamp",
		severity: "warning",
		doc: "格式规范 §2",
	},
	DB19: {
		id: "DB19",
		title: "Non-standard itunes:songPart, or deprecated itunes:song-part",
		severity: "warning",
		doc: "格式规范 §7.1",
	},
	DB20: {
		id: "DB20",
		title: "Line ends with a comma/period, or contains emoji/kaomoji",
		severity: "warning",
		doc: "上传歌词 §2 / §3.1",
	},
	DB21: {
		id: "DB21",
		title:
			"x-bg text is not wrapped in exactly one pair of half-width parentheses",
		severity: "warning",
		doc: "格式规范 §7.3 / 上传歌词 §4",
	},
	DB22: {
		id: "DB22",
		title: "Word space sits inside a syllable span or repeats",
		severity: "warning",
		doc: "上传歌词 §4.1",
	},
	DB23: {
		id: "DB23",
		title: "Several CJK characters merged into one syllable",
		severity: "info",
		doc: "上传歌词 §4.2 / 格式规范 §6.1",
	},
	DB24: {
		id: "DB24",
		title: 'Agent declared without <ttm:name type="full">',
		severity: "info",
		doc: "格式规范 §4.1",
	},
	DB25: {
		id: "DB25",
		title: "<p> without begin/end",
		severity: "warning",
		doc: "格式规范 §6.1",
	},
	DB26: {
		id: "DB26",
		title:
			"Optional declaration differs from the reference file (XML prolog, namespaces, BOM)",
		severity: "info",
		doc: "格式规范 §2",
	},
} as const satisfies Record<string, RuleMeta>;

export type RuleId = keyof typeof AMLL_DB_RULES;

const MAX_PER_RULE = 3;
const RECOMMENDED_PARTS = new Set([
	"Intro",
	"Verse",
	"PreChorus",
	"Pre-Chorus",
	"Chorus",
	"PostChorus",
	"Post-Chorus",
	"Bridge",
	"Outro",
	"Refrain",
	"Instrumental",
	"Hook",
]);
const PLATFORM_KEYS = [
	"ncmMusicId",
	"qqMusicId",
	"spotifyId",
	"appleMusicId",
] as const;
const EMOJI = /[\u{1F300}-\u{1FAFF}]|\p{Extended_Pictographic}/u;
const BCP47 = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

class DbReport {
	private readonly seen = new Map<RuleId, number>();
	readonly errors: string[] = [];
	readonly warnings: string[] = [];
	readonly info: string[] = [];

	add(rule: RuleId, message: string): void {
		const meta = AMLL_DB_RULES[rule] as RuleMeta;
		const count = (this.seen.get(rule) ?? 0) + 1;
		this.seen.set(rule, count);
		if (count > MAX_PER_RULE) return;
		const line = `[${rule}] ${message}`;
		const bucket =
			meta.severity === "error"
				? this.errors
				: meta.severity === "warning"
					? this.warnings
					: this.info;
		bucket.push(line);
	}

	result(): ValidationResult {
		for (const [rule, count] of this.seen) {
			if (count <= MAX_PER_RULE) continue;
			const meta = AMLL_DB_RULES[rule] as RuleMeta;
			const line = `[${rule}] …and ${count - MAX_PER_RULE} more occurrence(s): ${meta.title}`;
			const bucket =
				meta.severity === "error"
					? this.errors
					: meta.severity === "warning"
						? this.warnings
						: this.info;
			bucket.push(line);
		}
		return {
			valid: this.errors.length === 0,
			errors: this.errors,
			warnings: this.warnings,
			info: this.info,
		};
	}
}

/** Ordered AMLL meta entries: key -> values (aliases are legal, repeats are not) */
function readAmllMeta($: CheerioAPI): Map<string, string[]> {
	const meta = new Map<string, string[]>();
	$("head metadata")
		.find(SELECTOR.amllMeta)
		.each((_, el) => {
			const key = $(el).attr("key")?.trim();
			const value = attrOf($(el), "value")?.trim() ?? "";
			if (!key) return;
			const values = meta.get(key) ?? [];
			values.push(value);
			meta.set(key, values);
		});
	return meta;
}

const valuesOf = (meta: Map<string, string[]>, key: string): string[] =>
	(meta.get(key) ?? []).filter((v) => v.length > 0);

function checkMetadataGate(
	$: CheerioAPI,
	meta: Map<string, string[]>,
	report: DbReport,
): void {
	const title = textOf($("head metadata").find(SELECTOR.title).first());

	if (valuesOf(meta, "musicName").length === 0 && !title) {
		report.add("DB01", 'Add <amll:meta key="musicName"/> (or a <ttm:title>)');
	}
	if (valuesOf(meta, "artists").length === 0) {
		report.add("DB02", 'Add <amll:meta key="artists"/>');
	}
	if (valuesOf(meta, "album").length === 0) {
		report.add(
			"DB03",
			'Add <amll:meta key="album"/>; a single release uses the song title',
		);
	}
	if (!PLATFORM_KEYS.some((key) => valuesOf(meta, key).length > 0)) {
		report.add("DB04", `Add at least one of ${PLATFORM_KEYS.join(", ")}`);
	}

	const githubIds = valuesOf(meta, "ttmlAuthorGithub");
	if (githubIds.length === 0 || githubIds.some((id) => !/^\d+$/.test(id))) {
		report.add(
			"DB05",
			"ttmlAuthorGithub must hold the numeric GitHub user id (not the login)",
		);
	}
	if (valuesOf(meta, "ttmlAuthorGithubLogin").length === 0) {
		report.add("DB06", "Add ttmlAuthorGithubLogin alongside ttmlAuthorGithub");
	}
}

function checkLineGate($: CheerioAPI, lines: Node$, report: DbReport): void {
	if (lines.length === 0) {
		report.add("DB07", "No <p> lyric lines found");
		return;
	}

	const anyNonZero = lines.toArray().some((p) =>
		[
			$(p),
			...$(p)
				.find("span")
				.toArray()
				.map((s) => $(s)),
		].some(
			(el) =>
				(parseTimestampToMs(el.attr("begin")) ?? 0) > 0 ||
				(parseTimestampToMs(el.attr("end")) ?? 0) > 0,
		),
	);
	if (!anyNonZero) report.add("DB07", "Every timestamp is 0");

	lines.each((i, p) => {
		const el = $(p);
		const label = `Line #${i + 1}`;
		if (!sungText(el, $).trim() && el.find("span[begin]").length === 0) {
			report.add("DB08", `${label} has no content`);
			return;
		}

		const begin = parseTimestampToMs(el.attr("begin"));
		const end = parseTimestampToMs(el.attr("end"));
		if (begin !== null && end !== null && end < begin) {
			report.add(
				"DB09",
				`${label} ends (${end}ms) before it begins (${begin}ms)`,
			);
		}

		// Only lead syllables must be monotonic: background vocals legitimately overlap
		let prevEnd = 0;
		el.children("span[begin]")
			.not(
				`[ttm\\:role='${ROLE.translation}'], [ttm\\:role='${ROLE.roman}'], [ttm\\:role='${ROLE.bg}']`,
			)
			.each((j, s) => {
				const span = $(s);
				const sBegin = parseTimestampToMs(span.attr("begin"));
				const sEnd = parseTimestampToMs(span.attr("end"));
				if (sBegin === null && sEnd === null) return;
				if (sBegin !== null && sEnd !== null && sEnd < sBegin) {
					report.add(
						"DB10",
						`${label} syllable #${j + 1} ('${textOf(span)}') ends before it begins`,
					);
				}
				if (sBegin !== null && sBegin < prevEnd) {
					report.add(
						"DB10",
						`${label} syllable #${j + 1} ('${textOf(span)}') starts before the previous syllable ends`,
					);
				}
				prevEnd = Math.max(prevEnd, sEnd ?? sBegin ?? prevEnd);
			});
	});
}

function checkLineKeys(lines: Node$, $: CheerioAPI, report: DbReport): void {
	lines.each((i, p) => {
		const key = lineKey($(p));
		const expected = `L${i + 1}`;
		if (!key) {
			report.add(
				"DB11",
				`Line #${i + 1} has no itunes:key (expected '${expected}')`,
			);
			return;
		}
		if (key !== expected) {
			report.add(
				"DB11",
				`Line #${i + 1} uses key '${key}' but keys must run continuously as '${expected}'`,
			);
		}
	});
}

function checkAgents(lines: Node$, $: CheerioAPI, report: DbReport): void {
	lines.each((i, p) => {
		if (!lineAgent($(p))) {
			report.add("DB12", `Line #${i + 1} has no ttm:agent`);
		}
	});
}

function checkDoubleTranslation($: CheerioAPI, report: DbReport): void {
	const headLangs = new Set<string>();
	$("head metadata")
		.find("translation, itunes\\:translation")
		.each((_, el) => {
			const lang = attrOf($(el), "xml:lang");
			if (lang) headLangs.add(lang);
			const type = attrOf($(el), "type");
			if (!type) {
				report.add(
					"DB14",
					`<translation xml:lang="${lang ?? "?"}"> has no type attribute`,
				);
			} else if (type !== "subtitle" && type !== "replacement") {
				report.add(
					"DB14",
					`<translation> type='${type}' is not subtitle/replacement`,
				);
			}
		});

	const inlineLangs = new Set<string>();
	$("body p span").each((_, el) => {
		const span = $(el);
		if (attrOf(span, "ttm:role") !== ROLE.translation) return;
		const lang = attrOf(span, "xml:lang");
		if (lang) inlineLangs.add(lang);
	});

	for (const lang of inlineLangs) {
		if (headLangs.has(lang)) {
			report.add(
				"DB13",
				`xml:lang="${lang}" is translated in both <translations> and inline x-translation; the parser shows both (double translation)`,
			);
		}
	}
}

function checkMetaHygiene(
	$: CheerioAPI,
	meta: Map<string, string[]>,
	report: DbReport,
): void {
	const seen = new Set<string>();
	for (const [key, values] of meta) {
		for (const value of values) {
			if (!value) {
				report.add("DB15", `<amll:meta key="${key}"> has an empty value`);
				continue;
			}
			const id = `${key}\u0000${value}`;
			if (seen.has(id)) {
				report.add("DB15", `Duplicate value '${value}' for key '${key}'`);
			}
			seen.add(id);
			if (/^[^：:]{1,6}[：:]/.test(value)) {
				report.add(
					"DB15",
					`Value '${value}' looks like a label; put only the name/id in the value`,
				);
			}
		}
	}

	const title = textOf($("head metadata").find(SELECTOR.title).first());
	if (title && valuesOf(meta, "musicName").includes(title)) {
		report.add(
			"DB16",
			`'<ttm:title>' and musicName both carry '${title}'; keep only one`,
		);
	}
}

function checkLanguageTags($: CheerioAPI, report: DbReport): void {
	const check = (el: Node$, where: string) => {
		const lang = attrOf(el, "xml:lang");
		if (lang && !BCP47.test(lang)) {
			report.add("DB17", `${where} uses '${lang}', which is not BCP-47`);
		}
	};

	check($("tt"), "<tt>");
	$("body p span").each((_, el) => {
		const span = $(el);
		const role = attrOf(span, "ttm:role");
		if (role === ROLE.translation || role === ROLE.roman) {
			check(span, `<span ttm:role="${role}">`);
		}
	});
	$("head metadata")
		.find(
			"translation, itunes\\:translation, transliteration, itunes\\:transliteration",
		)
		.each((_, el) => check($(el), "head auxiliary track"));
}

function lastTimestampMs(lines: Node$, $: CheerioAPI): number {
	let last = 0;
	lines.each((_, p) => {
		last = Math.max(last, parseTimestampToMs($(p).attr("end")) ?? 0);
	});
	return last;
}

function checkDuration($: CheerioAPI, lines: Node$, report: DbReport): void {
	const dur = $("body").attr("dur");
	if (!dur) return;
	const durMs = parseTimestampToMs(dur);
	if (durMs === null) {
		report.add("DB18", `body@dur='${dur}' is not a valid timestamp`);
		return;
	}
	const last = lastTimestampMs(lines, $);
	if (last > durMs) {
		report.add(
			"DB18",
			`body@dur='${dur}' is shorter than the last timestamp (${last}ms)`,
		);
	}
}

function checkSongParts($: CheerioAPI, report: DbReport): void {
	$("body div").each((_, el) => {
		const div = $(el);
		if (div.attr("itunes:song-part") !== undefined) {
			report.add("DB19", "Use itunes:songPart; itunes:song-part is deprecated");
		}
		const part = attrOf(div, "itunes:songPart");
		if (part && !RECOMMENDED_PARTS.has(part)) {
			report.add(
				"DB19",
				`itunes:songPart="${part}" is not a recommended value`,
			);
		}
	});
}

function checkCopy(lines: Node$, $: CheerioAPI, report: DbReport): void {
	lines.each((i, p) => {
		const text = sungText($(p), $);
		if (/[。，,]$/.test(text) || /[^.]\.$/.test(text)) {
			report.add(
				"DB20",
				`Line #${i + 1} ends with punctuation: "...${text.slice(-12)}"`,
			);
		}
		if (EMOJI.test(text)) {
			report.add("DB20", `Line #${i + 1} contains emoji/kaomoji glyphs`);
		}
	});
}

function checkBackground($: CheerioAPI, report: DbReport): void {
	$("body p").each((i, p) => {
		$(p)
			.find(SELECTOR.bg)
			.each((_, bg) => {
				const text = textOf($(bg));
				if (!text) return;
				const opens = text.startsWith("(");
				const closes = text.endsWith(")");
				if (!opens || !closes || text.startsWith("((") || text.endsWith("))")) {
					report.add(
						"DB21",
						`Line #${i + 1} background vocal needs exactly one '(...)' pair: "${text}"`,
					);
				}
			});
	});
}

function checkSyllableSpacing(
	$: CheerioAPI,
	lines: Node$,
	report: DbReport,
): void {
	lines.each((i, p) => {
		const containers = [
			$(p),
			...$(p)
				.find(SELECTOR.bg)
				.toArray()
				.map((el) => $(el)),
		];
		for (const container of containers) {
			for (const span of container
				.children("span")
				.toArray()
				.filter(isSyllableSpan)) {
				const raw = textOf($(span));
				const text = $(span).text();
				if (/^\s/.test(text) && text.trim()) {
					report.add(
						"DB22",
						`Line #${i + 1} syllable '${raw}' starts with a space`,
					);
				}
				if (/\s$/.test(text) && text.trim()) {
					report.add(
						"DB22",
						`Line #${i + 1} syllable '${raw}' ends with a space; make the space its own text node`,
					);
				}
				if (/\s{2,}/.test(text)) {
					report.add("DB22", `Line #${i + 1} syllable '${raw}' repeats spaces`);
				}
			}
			for (const node of container.contents().toArray()) {
				if (
					isWhitespaceText(node) &&
					(node as { data: string }).data.length > 1
				) {
					report.add(
						"DB22",
						`Line #${i + 1} uses more than one space between words`,
					);
				}
			}
		}
	});
}

function checkCjkGranularity(
	lines: Node$,
	$: CheerioAPI,
	report: DbReport,
): void {
	lines.each((i, p) => {
		for (const span of $(p).children("span").toArray().filter(isSyllableSpan)) {
			const text = textOf($(span));
			const chars = text.match(new RegExp(NON_LATIN.source, "g")) ?? [];
			if (chars.length >= 2 && !/\s/.test(text)) {
				report.add(
					"DB23",
					`Line #${i + 1} syllable '${text}' merges ${chars.length} CJK characters; use --segment`,
				);
			}
		}
	});
}

function checkAgentNames($: CheerioAPI, report: DbReport): void {
	$("head metadata")
		.find(SELECTOR.agent)
		.each((_, el) => {
			const id = attrOf($(el), "xml:id", "id") ?? "?";
			const name = $(el).find("ttm\\:name, name").first();
			if (name.length === 0 || !textOf(name)) {
				report.add("DB24", `Agent '${id}' has no <ttm:name type="full">`);
			}
		});
}

function checkLineBounds(lines: Node$, $: CheerioAPI, report: DbReport): void {
	lines.each((i, p) => {
		const el = $(p);
		if (!el.attr("begin") || !el.attr("end")) {
			report.add("DB25", `Line #${i + 1} is missing begin or end`);
		}
	});
}

/** Runs every AMLL TTML DB submission rule against a TTML document */
export function lintAmllDb(xml: string): ValidationResult {
	const report = new DbReport();

	let $: CheerioAPI;
	try {
		$ = loadTtml(xml);
	} catch (e) {
		report.add(
			"DB07",
			`XML parsing failed: ${e instanceof Error ? e.message : String(e)}`,
		);
		return report.result();
	}

	if (xml.includes("\uFEFF")) {
		report.add(
			"DB26",
			"File starts with a byte order mark; save as UTF-8 without BOM",
		);
	}
	if (!/^\s*<\?xml/.test(xml)) {
		report.add(
			"DB26",
			"No <?xml ...?> prolog; accepted upstream, add it for Apple Music tooling",
		);
	}
	for (const [attr, uri] of Object.entries(NAMESPACES)) {
		if (!$("tt").attr(attr)) {
			report.add(
				"DB26",
				`Namespace ${attr} is not declared (reference file declares '${uri}')`,
			);
		}
	}

	const meta = readAmllMeta($);
	const lines = $("body p");

	checkMetadataGate($, meta, report);
	checkLineGate($, lines, report);
	checkLineKeys(lines, $, report);
	checkAgents(lines, $, report);
	checkDoubleTranslation($, report);
	checkMetaHygiene($, meta, report);
	checkLanguageTags($, report);
	checkDuration($, lines, report);
	checkSongParts($, report);
	checkCopy(lines, $, report);
	checkBackground($, report);
	checkSyllableSpacing($, lines, report);
	checkCjkGranularity(lines, $, report);
	checkAgentNames($, report);
	checkLineBounds(lines, $, report);

	return report.result();
}

/** Human-readable rule table, used by the CLI help output */
export function formatRuleTable(): string {
	return Object.values(AMLL_DB_RULES)
		.map(
			(rule) =>
				`${rule.id}  ${rule.severity.padEnd(7)} ${rule.title}  (${rule.doc})`,
		)
		.join("\n");
}
