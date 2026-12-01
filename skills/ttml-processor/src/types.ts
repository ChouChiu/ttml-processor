export interface WorkspaceMeta {
	title: string;
	artists: string;
	album: string;
	/** ttmlAuthorGithub: the numeric GitHub user id required by the AMLL DB checker */
	author: string;
	/** ttmlAuthorGithubLogin: the GitHub username paired with `author` */
	authorLogin?: string;
	translationLang?: string;
	romanLang?: string;
	songwriters?: string[];
	extraAmllMeta?: Record<string, string>;
	agents: Record<string, string>;
}

export interface WorkspaceLine {
	key: string;
	part: string;
	agent: string;
	text: string;
	translation: string;
	bg_text?: string;
	bg_translation?: string;
}

export interface WorkspaceData {
	meta: WorkspaceMeta;
	lines: WorkspaceLine[];
}

/** Word-space model: AMLL DB stores spaces as text nodes between syllable spans */
export type SpaceMode = "separate" | "trailing";

export interface BuildOptions {
	/** Generate Option C transliterations (default true) */
	romanize?: boolean;
	/** Segment multi-character non-Latin words into syllables with 1:1 timed transliterations (default false) */
	segment?: boolean;
	/**
	 * `separate` (default, AMLL DB canonical) keeps word spaces as plain text nodes
	 * between syllable spans; `trailing` keeps Apple Music's trailing space inside the span.
	 */
	spaceMode?: SpaceMode;
	/** Declare every agent as type="group" to force AMLL's single-column layout (default false) */
	singleColumnAgents?: boolean;
	/**
	 * Emit <ttm:title> next to musicName (default false). AMLL DB treats the duplicate
	 * value as a review finding, so only enable it for pure Apple Music pipelines.
	 */
	writeTtmTitle?: boolean;
	/**
	 * Where auxiliary tracks live. `split` (default) keeps translations inline as
	 * `x-translation` and transliterations in the head `<transliterations>` block, so no
	 * language is ever emitted twice (wiki 格式规范 §5). `both` restores the legacy dual
	 * emission (Apple + AMLL), `head` writes Apple-native head blocks only.
	 */
	auxTracks?: AuxTrackMode;
}

export type AuxTrackMode = "split" | "both" | "head";

/** Which containers receive translations / transliterations */
export interface AuxTrackFlags {
	inlineTranslation: boolean;
	inlineRoman: boolean;
	headTranslation: boolean;
	headRoman: boolean;
}

/** Validation profiles: `spec` checks the Apple/AMLL schema, `amll-db` adds the DB submission gate */
export type ValidationProfile = "spec" | "amll-db";

export interface ValidationOptions {
	profile?: ValidationProfile;
}

export interface SyllableSpan {
	begin: string;
	end: string;
	text: string;
}

export interface ValidationResult {
	/** False when any blocking error was found */
	valid: boolean;
	errors: string[];
	warnings: string[];
	info: string[];
}

export interface GeniusHit {
	title: string;
	full_title: string;
	artist: string;
	url: string;
}

export interface ParsedLine {
	text: string;
	singers: string[];
}

export interface SectionHeader {
	label: string;
	/** itunes:songPart value, or null when the bracket only switches singers */
	part: string | null;
	singers: string[];
}

export interface ParsedSection {
	raw_header: string;
	itunes_part: string;
	singers: string[];
	lines: ParsedLine[];
}

export interface ParsedLyricsData {
	title: string;
	url: string;
	unique_singers: string[];
	unique_parts: string[];
	sections: ParsedSection[];
}

export type MetadataSource = "qq" | "netease";

/** A search result from a music platform */
export interface SongCandidate {
	source: MetadataSource;
	/** NetEase numeric id or QQ song mid */
	id: string;
	title: string;
	artists: string[];
	album: string;
	releaseDate: string;
	durationMs: number;
}

export interface SongMetadata extends SongCandidate {
	url: string;
	/** Credit lines from the lyric header, keyed by their original label (作词, 作曲, ...) */
	credits: Record<string, string[]>;
	/** Lyricists and composers, deduplicated */
	songwriters: string[];
	/** Platform ids as AMLL meta keys, e.g. ncmMusicId or qqMusicId */
	amllMeta: Record<string, string>;
}
