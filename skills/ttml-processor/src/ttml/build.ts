import type { CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import { detectSongLanguage, getTtmlLangTag } from "../lang";
import { dedupeCaseInsensitive } from "../metadata/credits";
import { romanizeOptionC } from "../romanizer";
import type {
	AuxTrackFlags,
	AuxTrackMode,
	BuildOptions,
	SpaceMode,
	SyllableSpan,
	WorkspaceData,
	WorkspaceLine,
	WorkspaceMeta,
} from "../types";
import {
	AMLL_META_FIELDS,
	agentElement,
	agentTypeOf,
	DEFAULT_PART,
	DEFAULT_TRANSLATION_LANG,
	isSyllableSpan,
	isWhitespaceText,
	lineKey,
	loadTtml,
	NAMESPACES,
	type Node$,
	ROLE,
	removeAnnotations,
	SELECTOR,
	splitAgentIds,
} from "./document";
import { extractRawTransliterations, rebuildSegmentedLine } from "./segment";
import { escapeXml, formatTtml, unescapeXml } from "./xml";

export type { BuildOptions };

interface LineContext {
	translationLang: string;
	romanLang: string;
	romanize: boolean;
	segment: boolean;
	spaceMode: SpaceMode;
	aux: AuxTrackFlags;
	rawTrans: Record<string, { lead: SyllableSpan[]; bg: SyllableSpan[] }>;
}

/** Resolves where auxiliary tracks go, avoiding the double-translation trap */
function auxTrackFlags(mode: AuxTrackMode = "split"): AuxTrackFlags {
	if (mode === "both") {
		return {
			inlineTranslation: true,
			inlineRoman: true,
			headTranslation: true,
			headRoman: true,
		};
	}
	if (mode === "head") {
		return {
			inlineTranslation: false,
			inlineRoman: false,
			headTranslation: true,
			headRoman: true,
		};
	}
	return {
		inlineTranslation: true,
		inlineRoman: false,
		headTranslation: false,
		headRoman: true,
	};
}

/** Central Track B entries, collected per line in document order */
interface CentralTracks {
	translations: string[];
	transliterations: string[];
}

function ensureMetadata($: CheerioAPI): Node$ {
	const tt = $("tt");
	for (const [attr, uri] of Object.entries(NAMESPACES)) {
		if (!tt.attr(attr)) tt.attr(attr, uri);
	}
	if (tt.children("head").length === 0) tt.prepend("<head></head>");
	const head = tt.children("head");
	if (head.children("metadata").length === 0)
		head.append("<metadata></metadata>");
	return head.children("metadata");
}

/** Declared agents plus a combined agent for every compound id such as "v1 v2" */
function withCompoundAgents(
	declared: Record<string, string>,
	lines: WorkspaceLine[],
): Record<string, string> {
	const agents = { ...declared };
	for (const { agent } of lines) {
		const ids = splitAgentIds(agent);
		if (agent && ids.length > 0 && !agents[agent]) {
			agents[agent] = ids.map((id) => agents[id] || id).join(", ");
		}
	}
	return agents;
}

function headerElements(
	meta: Partial<WorkspaceMeta>,
	lines: WorkspaceLine[],
	singleColumn = false,
): string[] {
	const agents = Object.entries(
		withCompoundAgents(meta.agents ?? {}, lines),
	).map(([id, name]) => agentElement(id, name, agentTypeOf(id, singleColumn)));

	const amllMeta = [
		...Object.entries(AMLL_META_FIELDS).map(
			([key, field]) => [key, meta[field]] as const,
		),
		...Object.entries(meta.extraAmllMeta ?? {}).filter(
			([key]) => !(key in AMLL_META_FIELDS),
		),
	].flatMap(([key, value]) =>
		value
			? [`<amll:meta key="${escapeXml(key)}" value="${escapeXml(value)}"/>`]
			: [],
	);

	const vocals = Object.entries(meta.agents ?? {})
		.filter(([id]) => !id.includes(" ") && id.toLowerCase() !== "all")
		.map(([, name], i) => `<vocal key="${i + 1}" value="${escapeXml(name)}"/>`);

	return [
		...agents,
		...amllMeta,
		...(vocals.length > 0
			? [`<amll:vocals>${vocals.join("")}</amll:vocals>`]
			: []),
	];
}

/** Rewrites title, agents and AMLL meta, keeping them ahead of any iTunesMetadata */
function writeHeader(
	metadata: Node$,
	meta: Partial<WorkspaceMeta>,
	lines: WorkspaceLine[],
	singleColumn = false,
	writeTtmTitle = false,
): void {
	if (meta.title) {
		// AMLL DB forbids carrying the same value in <ttm:title> and musicName
		metadata.find(SELECTOR.title).remove();
		if (writeTtmTitle) {
			metadata.prepend(`<ttm:title>${escapeXml(meta.title)}</ttm:title>`);
		}
	}

	metadata
		.find(`${SELECTOR.agent}, ${SELECTOR.amllMeta}, amll\\:vocals, vocals`)
		.remove();
	const markup = headerElements(meta, lines, singleColumn).join("");
	const itunes = metadata.children(SELECTOR.itunesMeta).first();
	if (itunes.length > 0) itunes.before(markup);
	else metadata.append(markup);
}

/** Returns iTunesMetadata with songwriters refreshed and stale Track B blocks removed */
function resetItunesMetadata(metadata: Node$, songwriters?: string[]): Node$ {
	if (metadata.find(SELECTOR.itunesMeta).length === 0) {
		metadata.append(
			`<iTunesMetadata xmlns="${NAMESPACES["xmlns:itunes"]}"></iTunesMetadata>`,
		);
	}
	const itunes = metadata.find(SELECTOR.itunesMeta);

	if (songwriters && songwriters.length > 0) {
		itunes.find("songwriters, itunes\\:songwriters").remove();
		const unique = dedupeCaseInsensitive(songwriters);
		if (unique.length > 0) {
			const tags = unique.map(
				(name) => `<songwriter>${escapeXml(name)}</songwriter>`,
			);
			itunes.prepend(`<songwriters>${tags.join("")}</songwriters>`);
		}
	}

	itunes
		.find(
			"translations, itunes\\:translations, transliterations, itunes\\:transliterations",
		)
		.remove();
	return itunes;
}

function annotationSpan(role: string, lang: string, text: string): string {
	return `<span ttm:role="${role}" xml:lang="${escapeXml(lang)}">${escapeXml(text)}</span>`;
}

function annotate(
	el: Node$,
	translation: string,
	roman: string | null,
	ctx: LineContext,
): void {
	removeAnnotations(el);
	if (translation && ctx.aux.inlineTranslation) {
		el.append(
			annotationSpan(ROLE.translation, ctx.translationLang, translation),
		);
	}
	if (roman && ctx.aux.inlineRoman) {
		el.append(annotationSpan(ROLE.roman, ctx.romanLang, roman));
	}
}

/** Writes Track A spans on the line and its background vocals, returning the lead texts */
async function annotateLine(
	p: Node$,
	line: WorkspaceLine,
	ctx: LineContext,
): Promise<{ translation: string; roman: string | null }> {
	if (line.agent) p.attr("ttm:agent", escapeXml(line.agent));

	const translation = line.translation?.trim() ?? "";
	const roman = ctx.romanize
		? await romanizeOptionC(line.text ?? "", ctx.romanLang)
		: null;
	annotate(p, translation, roman, ctx);

	const bg = p.find(SELECTOR.bg);
	if (bg.length > 0) {
		const bgRoman =
			ctx.romanize && line.bg_text
				? await romanizeOptionC(line.bg_text, ctx.romanLang)
				: null;
		annotate(bg, line.bg_translation?.trim() ?? "", bgRoman, ctx);
	}
	return { translation, roman };
}

/** Fills missing line bounds from the first and last timed syllables */
function resolveLineBounds(p: Node$): { begin: string; end: string } {
	const bound = (attr: "begin" | "end", span: Node$) => {
		const own = p.attr(attr);
		if (own) return own;
		const inherited = span.attr(attr) ?? "";
		if (inherited) p.attr(attr, inherited);
		return inherited;
	};
	return {
		begin: bound("begin", p.find("span[begin]").first()),
		end: bound("end", p.find("span[end]").last()),
	};
}

/** Emits one word space after a syllable, following the configured space model */
function appendWordSpace($: CheerioAPI, span: Element, mode: SpaceMode): void {
	const el = $(span);
	if (mode === "trailing") {
		const text = el.text();
		if (!/\s$/.test(text)) el.text(`${text} `);
		return;
	}
	// `next` is the raw DOM sibling: .next() would skip the space text node
	const sibling = span.next;
	if (isWhitespaceText(sibling) || !isSyllableSpan(sibling)) return;
	el.after(" ");
}

/**
 * Normalizes word whitespace between syllables.
 *
 * - `separate` (AMLL DB canonical): exactly one plain text-node space sits between syllables,
 *   and no syllable span starts or ends with a space (wiki 上传歌词 §4.1).
 * - `trailing` (Apple Music style): one trailing space is attached to the preceding syllable.
 */
function normalizeSyllableSpaces(
	root: Node$,
	$: CheerioAPI,
	mode: SpaceMode,
): void {
	const containers = [
		root,
		...root
			.find(SELECTOR.bg)
			.toArray()
			.map((el) => $(el)),
	];

	for (const container of containers) {
		const spans = container.children("span").toArray().filter(isSyllableSpan);

		if (mode === "trailing") {
			const contents = container.contents().toArray();
			for (let i = 0; i < contents.length; i++) {
				const node = contents[i];
				if (!isWhitespaceText(node)) continue;
				const prev = contents[i - 1];
				const next = contents[i + 1];
				if (isSyllableSpan(prev) && isSyllableSpan(next)) {
					const el = $(prev);
					if (!/\s$/.test(el.text())) el.text(`${el.text()} `);
				}
				$(node).remove();
			}
			continue;
		}

		// 1. Drop stray whitespace text nodes (leading, trailing, annotation-adjacent)
		for (const node of container.contents().toArray()) {
			if (isWhitespaceText(node)) $(node).remove();
		}

		// 2. Trim syllable spans, remembering which ones carried a trailing word space
		const needsSpace: Element[] = [];
		for (const span of spans) {
			const el = $(span);
			const raw = unescapeXml(el.text());
			const trimmed = raw.trim();
			if (raw !== trimmed) el.text(trimmed);
			if (/\s$/.test(raw)) needsSpace.push(span);
		}

		// 3. Re-emit exactly one text-node space between consecutive syllables
		for (const span of needsSpace) {
			if (isSyllableSpan(span.next)) $(span).after(" ");
		}
	}
}

/**
 * Adds the word spaces the workspace text carries but the source joins
 * (e.g. "Imma" "get" rendering as "Immaget"). Skipped when the letters differ.
 */
function applyWordSpaces(
	container: Node$,
	text: string | undefined,
	$: CheerioAPI,
	mode: SpaceMode,
): void {
	const spans = container.children().toArray().filter(isSyllableSpan);
	const target = (text ?? "").replace(/\s+/g, " ").trim();
	const syllables = spans.map((span) => unescapeXml($(span).text()));
	const letters = (str: string) => str.replace(/\s+/g, "");
	if (spans.length < 2 || letters(syllables.join("")) !== letters(target)) {
		return;
	}

	let pos = 0;
	for (const [i, syllable] of syllables.entries()) {
		for (let n = letters(syllable).length; n > 0; n--) {
			while (target[pos] === " ") pos++;
			pos++;
		}
		const span = spans[i];
		if (span && i < spans.length - 1 && target[pos] === " ") {
			appendWordSpace($, span, mode);
		}
	}
}

async function processStandardLine(
	p: Node$,
	line: WorkspaceLine,
	ctx: LineContext,
	tracks: CentralTracks,
	$: CheerioAPI,
): Promise<void> {
	applyWordSpaces(p, line.text, $, ctx.spaceMode);
	const bgVocal = p.find(SELECTOR.bg).first();
	if (bgVocal.length > 0)
		applyWordSpaces(bgVocal, line.bg_text, $, ctx.spaceMode);

	const { translation, roman } = await annotateLine(p, line, ctx);
	const key = lineKey(p) ?? line.key;
	const entry = (text: string) =>
		`<text for="${escapeXml(key)}">${escapeXml(text)}</text>`;
	if (translation && ctx.aux.headTranslation) {
		tracks.translations.push(entry(translation));
	}
	if (roman && ctx.aux.headRoman) tracks.transliterations.push(entry(roman));
}

/** Regroups every <p> into one songPart <div> per run of consecutive lines sharing a part */
async function rebuildBody(
	$: CheerioAPI,
	lines: WorkspaceLine[],
	ctx: LineContext,
): Promise<CentralTracks> {
	const body = $("body");
	const paragraphs = body
		.find("p")
		.toArray()
		.map((p) => $(p));
	body.empty();

	const byKey = new Map(lines.map((l) => [l.key, l]));
	const tracks: CentralTracks = { translations: [], transliterations: [] };
	let section: { part: string; div: Node$ } | undefined;

	for (const [i, p] of paragraphs.entries()) {
		normalizeSyllableSpaces(p, $, ctx.spaceMode);
		let key = lineKey(p);
		if (!key) {
			key = `L${i + 1}`;
			p.attr("itunes:key", key);
		}
		const line = byKey.get(key) ??
			lines[i] ?? {
				key,
				part: DEFAULT_PART,
				agent: "",
				text: "",
				translation: "",
			};

		if (ctx.segment) {
			rebuildSegmentedLine(p, line, ctx, tracks, $);
		} else {
			await processStandardLine(p, line, ctx, tracks, $);
		}

		const { begin, end } = resolveLineBounds(p);
		const part = line.part || DEFAULT_PART;
		if (section?.part !== part) {
			body.append(
				`<div itunes:songPart="${escapeXml(part)}" begin="${escapeXml(begin)}" end="${escapeXml(end)}"></div>`,
			);
			section = { part, div: body.children("div").last() };
		}
		section.div.append(p);
		if (end) section.div.attr("end", end);
	}
	return tracks;
}

function centralBlock(
	kind: "translation" | "transliteration",
	lang: string,
	entries: string[],
): string {
	return `<${kind}s><${kind} xml:lang="${escapeXml(lang)}">${entries.join("")}</${kind}></${kind}s>`;
}

/** Merges workspace edits back into the timed source TTML and returns the formatted document */
export async function buildTtml(
	sourceXml: string,
	workspace: WorkspaceData,
	{
		romanize = true,
		segment = false,
		spaceMode = "separate",
		singleColumnAgents = false,
		writeTtmTitle = false,
		auxTracks = "split",
	}: BuildOptions = {},
): Promise<string> {
	const meta: Partial<WorkspaceMeta> = workspace.meta ?? {};
	const lines = workspace.lines ?? [];
	const $ = loadTtml(sourceXml);
	const rawTrans = segment ? extractRawTransliterations($) : {};

	const ctx: LineContext = {
		translationLang: meta.translationLang || DEFAULT_TRANSLATION_LANG,
		romanLang:
			meta.romanLang ||
			getTtmlLangTag(detectSongLanguage(lines.map((l) => l.text))),
		romanize,
		segment,
		spaceMode,
		aux: auxTrackFlags(auxTracks),
		rawTrans,
	};

	const metadata = ensureMetadata($);
	writeHeader(metadata, meta, lines, singleColumnAgents, writeTtmTitle);
	const itunes = resetItunesMetadata(metadata, meta.songwriters);

	const tracks = await rebuildBody($, lines, ctx);
	if (tracks.translations.length > 0) {
		itunes.append(
			centralBlock("translation", ctx.translationLang, tracks.translations),
		);
	}
	if (tracks.transliterations.length > 0) {
		itunes.append(
			centralBlock("transliteration", ctx.romanLang, tracks.transliterations),
		);
	}
	return formatTtml($.xml());
}
