import { TTMLParser, toAmllLyrics } from "@applemusic-like-lyrics/ttml";
import { DOMParser } from "@xmldom/xmldom";
import type { CheerioAPI } from "cheerio";
import { NON_LATIN } from "../lang";
import type { ValidationOptions, ValidationResult } from "../types";
import { lintAmllDb } from "./amll-db";
import {
	attrOf,
	childrenWithRole,
	lineAgent,
	lineKey,
	loadTtml,
	NAMESPACES,
	type Node$,
	ROLE,
	SELECTOR,
	splitAgentIds,
	sungText,
	textOf,
} from "./document";
import { isReversed, parseTimestampToMs } from "./time";

export { parseTimestampToMs };

class Report {
	readonly errors: string[] = [];
	readonly warnings: string[] = [];
	readonly info: string[] = [];

	error(msg: string) {
		this.errors.push(msg);
	}
	warn(msg: string) {
		this.warnings.push(msg);
	}
	note(msg: string) {
		this.info.push(msg);
	}
	result(): ValidationResult {
		return {
			valid: this.errors.length === 0,
			errors: this.errors,
			warnings: this.warnings,
			info: this.info,
		};
	}
}

/** Counts occurrences of keys and warns on duplicate entries */
function warnDuplicates<T>(
	items: Iterable<T>,
	getKey: (item: T) => string | undefined | null,
	formatMsg: (key: string, count: number) => string,
	report: Report,
	caseInsensitive = false,
): Map<string, number> {
	const counts = new Map<string, number>();
	for (const item of items) {
		const raw = getKey(item)?.trim();
		if (!raw) continue;
		const key = caseInsensitive ? raw.toLowerCase() : raw;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	for (const [key, count] of counts.entries()) {
		if (count > 1) {
			report.warn(formatMsg(key, count));
		}
	}
	return counts;
}

function checkAmllEngine(xml: string, report: Report): void {
	try {
		const amll = toAmllLyrics(
			TTMLParser.parse(xml, { domParser: new DOMParser() }),
		);
		report.note(
			`AMLL engine: ${amll.lines.length} lines, ${amll.metadata.length} metadata entries`,
		);
		if (amll.lines.some((l) => l.isDuet)) {
			report.note(
				'AMLL shows isDuet=true (split layout) because agents use type="person"; this is the AMLL DB convention, pass { singleColumnAgents: true } for single-column scroll',
			);
		} else {
			report.note("AMLL duet guard: single-column layout (isDuet=false)");
		}
		if (amll.lines.some((l) => l.words?.some((w) => Boolean(w.romanWord)))) {
			report.note(
				"AMLL transliteration: syllable-synced (word.romanWord populated)",
			);
		}
	} catch (e) {
		report.warn(
			`AMLL engine parser note: ${e instanceof Error ? e.message : String(e)}`,
		);
	}
}

function checkNamespaces($: CheerioAPI, report: Report): void {
	const tt = $("tt");
	for (const [attr, uri] of Object.entries(NAMESPACES)) {
		if (tt.attr(attr) !== uri) {
			report.note(
				`Optional namespace on <tt> is absent or differs: ${attr}='${uri}'`,
			);
		}
	}
}

function checkMetadata($: CheerioAPI, report: Report): void {
	const head = $("head");
	if (head.length === 0) {
		report.error("Missing <head> element");
		return;
	}
	const metadata = head.children("metadata");
	if (metadata.length === 0) {
		report.error("Missing <metadata> element under <head>");
		return;
	}

	// AMLL metadata checks (one key may repeat for aliases, an identical value may not)
	const amllEls = metadata.find(SELECTOR.amllMeta).toArray();
	const amllCounts = new Map<string, number>();
	const pairCounts = new Map<string, number>();
	for (const el of amllEls) {
		const key = $(el).attr("key")?.trim();
		if (!key) continue;
		const value = attrOf($(el), "value")?.trim() ?? "";
		if (!value) {
			report.warn(`Empty value for <amll:meta key="${key}">`);
		}
		amllCounts.set(key, (amllCounts.get(key) ?? 0) + 1);
		const pair = `${key}\u0000${value}`;
		pairCounts.set(pair, (pairCounts.get(pair) ?? 0) + 1);
	}
	for (const [pair, count] of pairCounts) {
		if (count < 2) continue;
		const [key, value] = pair.split("\u0000");
		report.warn(
			`Duplicate <amll:meta> key='${key}' value='${value}' (${count} times)`,
		);
	}

	// Title validation (musicName may carry it instead)
	const titleEl = metadata.find(SELECTOR.title).first();
	const titleText = textOf(titleEl).trim();
	if (titleEl.length === 0 || !titleText) {
		if (amllCounts.has("musicName")) {
			report.note("<ttm:title> omitted; AMLL uses the musicName metadata");
		} else {
			report.warn("Missing or empty <ttm:title> in metadata");
		}
	}

	if (!amllCounts.has("musicName")) {
		report.warn('Missing essential <amll:meta key="musicName"> in metadata');
	}
	if (!amllCounts.has("artists")) {
		report.warn('Missing essential <amll:meta key="artists"> in metadata');
	}
	if (!amllCounts.has("album")) {
		report.warn(
			'Missing essential <amll:meta key="album"> in metadata (single releases use the song title)',
		);
	}

	// AMLL vocals duplicate key detection
	warnDuplicates(
		metadata.find("amll\\:vocals vocal, vocals vocal").toArray(),
		(el) => $(el).attr("key"),
		(key) => `Duplicate vocal key='${key}' in <amll:vocals>`,
		report,
	);
}

function checkSongwriters($: CheerioAPI, report: Report): void {
	const itunes = $("head metadata").find(SELECTOR.itunesMeta);
	if (itunes.length === 0) {
		report.note(
			"No <iTunesMetadata> block; <songwriters> is recommended by Apple Music but not enforced by the DB gate",
		);
		return;
	}

	const songwritersBlock = itunes.find("songwriters, itunes\\:songwriters");
	if (songwritersBlock.length === 0) {
		report.warn(
			"Missing <songwriters> block in <iTunesMetadata>; lyricist and composer credits are required by Apple Music specification",
		);
		return;
	}

	const writers = songwritersBlock
		.find("songwriter, itunes\\:songwriter")
		.toArray();
	if (writers.length === 0) {
		report.warn(
			"Empty <songwriters> block in <iTunesMetadata>; at least one <songwriter> is required",
		);
		return;
	}

	let validCount = 0;
	for (const el of writers) {
		if (!textOf($(el)).trim()) {
			report.warn("Empty <songwriter> entry in <songwriters>");
		} else {
			validCount++;
		}
	}

	if (validCount === 0) {
		report.warn("No valid songwriter names found in <songwriters>");
	}

	warnDuplicates(
		writers,
		(el) => textOf($(el)),
		(name) => `Duplicate songwriter '${name}' in <songwriters>`,
		report,
		true,
	);
}

function checkSections($: CheerioAPI, report: Report): void {
	const divs = $("body div");
	if (divs.length === 0) {
		report.warn(
			"No <div> under <body>; lines lack itunes:songPart organization",
		);
		return;
	}

	divs.each((i, el) => {
		const div = $(el);
		const label = `Section <div> #${i + 1}`;
		const begin = div.attr("begin");
		const end = div.attr("end");

		if (!div.attr("itunes:songPart")) {
			report.note(
				`${label} has no itunes:songPart (optional per format spec §7.1)`,
			);
		}
		if (!begin || !end) {
			report.warn(`${label} missing begin or end`);
		} else if (isReversed(begin, end)) {
			report.warn(
				`${label} timestamp error: begin ('${begin}') > end ('${end}')`,
			);
		}

		const lines = div.find("p");
		if (lines.length === 0) return;
		const firstBegin = lines.first().attr("begin");
		const lastEnd = lines.last().attr("end");
		if (begin && firstBegin && begin !== firstBegin) {
			report.warn(
				`${label} begin ('${begin}') mismatches first line begin ('${firstBegin}')`,
			);
		}
		if (end && lastEnd && end !== lastEnd) {
			report.warn(
				`${label} end ('${end}') mismatches last line end ('${lastEnd}')`,
			);
		}
	});
}

function checkAgents($: CheerioAPI, lines: Node$[], report: Report): void {
	const agentEls = $("head metadata").find(SELECTOR.agent).toArray();
	const declared = new Set<string>();
	let soloists = 0;
	let groups = 0;

	for (const el of agentEls) {
		const id = attrOf($(el), "xml:id", "id");
		if (!id) continue;
		declared.add(id);
		const type = $(el).attr("type");
		if (type === "person") soloists++;
		if (type === "group") groups++;
	}

	if (soloists > 0) {
		report.note(
			`Agents: ${soloists} soloist(s) as type="person", ${groups} unison/group agent(s); pass { singleColumnAgents: true } to force type="group" everywhere (suppresses AMLL's split duet view)`,
		);
	}

	warnDuplicates(
		agentEls,
		(el) => attrOf($(el), "xml:id", "id"),
		(id, count) =>
			`Duplicate agent declaration with xml:id='${id}' (${count} times)`,
		report,
	);

	lines.forEach((p, i) => {
		const agent = lineAgent(p);
		if (!agent || declared.has(agent)) return;
		const ids = splitAgentIds(agent);
		if (ids.length > 1 && ids.every((id) => declared.has(id))) {
			report.warn(
				`Line #${i + 1} uses compound agent '${agent}'; declaring <ttm:agent type="group" xml:id="${agent}"> is recommended`,
			);
		} else {
			report.error(`Line #${i + 1} references undeclared agent '${agent}'`);
		}
	});
}

const normalizedWords = (text: string) =>
	text
		.toLowerCase()
		.split(/\s+/)
		.map((w) => w.replace(/^\W+|\W+$/g, ""));

/** Option C forbids transliterating pure Latin lines or copying Latin words into x-roman */
function findOptionCViolation(sung: string, roman: string): string | null {
	if (!NON_LATIN.test(sung)) {
		return "pure Latin line should omit transliteration";
	}
	const romanWords = new Set(normalizedWords(roman));
	const leaked = normalizedWords(sung).filter(
		(w) => w.length >= 3 && /^[a-z0-9_-]+$/.test(w) && romanWords.has(w),
	);
	return leaked.length > 0
		? `unstripped words [${leaked.join(", ")}] in "${roman}"`
		: null;
}

function summarizeKeys(keys: string[]): string {
	return keys.length <= 4
		? keys.join(", ")
		: `${keys.slice(0, 3).join(", ")} ... ${keys.at(-1)}`;
}

/** Checks per-line timing, background vocals, Track A coverage and Option C; returns the Track A count */
function checkLines($: CheerioAPI, lines: Node$[], report: Report): number {
	const missingInline: string[] = [];
	const optionC: string[] = [];
	const seenLineKeys = new Map<string, number>();

	lines.forEach((p, i) => {
		const key = lineKey(p) ?? `line-${i + 1}`;
		const rawKey = lineKey(p);
		if (rawKey) {
			if (seenLineKeys.has(rawKey)) {
				report.warn(
					`Duplicate line key '${rawKey}' on line #${i + 1} (already used on line #${seenLineKeys.get(rawKey)})`,
				);
			} else {
				seenLineKeys.set(rawKey, i + 1);
			}
		}
		const label = `Line #${i + 1} (${key})`;
		const begin = p.attr("begin");
		const end = p.attr("end");

		if (isReversed(begin, end)) {
			report.warn(
				`${label} timestamp error: begin ('${begin}') > end ('${end}')`,
			);
		}
		p.find(SELECTOR.bg).each((_, bg) => {
			if (!textOf($(bg))) report.warn(`${label} has empty x-bg span`);
		});

		if (childrenWithRole(p, ROLE.translation).length === 0) {
			missingInline.push(key);
		}

		const roman = childrenWithRole(p, ROLE.roman);
		if (roman.length > 0) {
			const violation = findOptionCViolation(sungText(p, $), textOf(roman));
			if (violation) optionC.push(`${key}: ${violation}`);
		}
	});

	if (missingInline.length > 0) {
		report.warn(
			`Track A: ${missingInline.length} lines missing inline translation (${summarizeKeys(missingInline)})`,
		);
	}
	if (optionC.length > 0) {
		report.warn(
			`Option C: ${optionC.length} lines violate transliteration rules (${optionC[0]})`,
		);
	}
	return lines.length - missingInline.length;
}

/** Checks Track B coverage and returns the number of centralized translations */
function checkCentralTranslations(
	$: CheerioAPI,
	totalLines: number,
	report: Report,
): number {
	const transEls = $("head metadata")
		.find(SELECTOR.centralTranslation)
		.toArray();
	const counts = warnDuplicates(
		transEls,
		(el) => $(el).attr("for"),
		(key, count) =>
			`Duplicate centralized translation entry for line '${key}' (${count} times)`,
		report,
	);

	if (transEls.length === 0) {
		report.note(
			"Track B: no centralized <translations> block (inline x-translation only)",
		);
	} else if (counts.size < totalLines) {
		report.warn(
			`Track B centralized translations (${counts.size}) < total lines (${totalLines})`,
		);
	}
	return counts.size;
}

function checkCentralTransliterations(
	$: CheerioAPI,
	lines: Node$[],
	report: Report,
): void {
	const sungMap = new Map<string, string>();
	lines.forEach((p, i) => {
		const key = lineKey(p) ?? `L${i + 1}`;
		sungMap.set(key, sungText(p, $));
	});

	const transEls = $(
		"head metadata transliterations transliteration text, head metadata itunes\\:transliterations itunes\\:transliteration itunes\\:text",
	).toArray();

	for (const el of transEls) {
		const key = $(el).attr("for");
		if (!key) continue;
		const sung = sungMap.get(key);
		if (!sung) continue;
		// A pure-Latin lead line may still carry a background-vocal transliteration
		const leadText = sungText($(el), $);
		if (!leadText.trim()) continue;
		const violation = findOptionCViolation(sung, leadText);
		if (violation) {
			report.warn(`Option C: ${violation} in transliteration '${key}'`);
		}
	}

	warnDuplicates(
		transEls,
		(el) => $(el).attr("for"),
		(key, count) =>
			`Duplicate centralized transliteration entry for line '${key}' (${count} times)`,
		report,
	);
}

export function validateTtml(
	xml: string,
	{ profile = "spec" }: ValidationOptions = {},
): ValidationResult {
	const report = new Report();
	const finish = (r: Report): ValidationResult => {
		const base = r.result();
		if (profile !== "amll-db") return base;
		const db = lintAmllDb(xml);
		const merge = (a: string[], b: string[]) => [...new Set([...a, ...b])];
		return {
			valid: base.valid && db.valid,
			errors: merge(db.errors, base.errors),
			warnings: merge(db.warnings, base.warnings),
			info: merge(db.info, base.info),
		};
	};
	checkAmllEngine(xml, report);

	let $: CheerioAPI;
	try {
		$ = loadTtml(xml);
	} catch (e) {
		report.error(
			`XML syntax parsing failed: ${e instanceof Error ? e.message : String(e)}`,
		);
		return finish(report);
	}

	checkNamespaces($, report);
	checkMetadata($, report);
	checkSongwriters($, report);

	if ($("body").length === 0) {
		report.error("Missing <body> element");
		return finish(report);
	}
	checkSections($, report);

	const lines = $("body p")
		.toArray()
		.map((p) => $(p));
	checkAgents($, lines, report);
	const trackA = checkLines($, lines, report);
	const trackB = checkCentralTranslations($, lines.length, report);
	checkCentralTransliterations($, lines, report);

	report.note(
		`Sections: ${$("body div").length} | Lines: ${lines.length} | Track A: ${trackA} | Track B: ${trackB}`,
	);
	return finish(report);
}
