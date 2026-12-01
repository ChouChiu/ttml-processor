#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildTtml } from "../src/ttml/build";
import { exportWorkspace } from "../src/ttml/export";
import type { AuxTrackMode, SpaceMode, WorkspaceData } from "../src/types";
import { CliError, readTextFile, runCli, runValidation } from "./shared";

const USAGE = `Usage: bun scripts/ttml_pipeline.ts <command> [options]

Commands:
  export <input.ttml> [-o <workspace.json>]    Print or save the editable workspace JSON
  build <input.ttml> <workspace.json> -o <output.ttml> [build options]
  validate <file.ttml> [--db]

Build options:
  --no-roman              Skip Option C transliterations
  --segment               Subdivide multi-character CJK syllables (timed transliterations)
  --space <mode>          separate (default, AMLL DB) | trailing (Apple Music style)
  --aux <mode>            split (default) | both (legacy dual track) | head (Apple native)
  --single-column         Declare every agent as type="group" (no AMLL duet split view)
  --ttm-title             Also emit <ttm:title> (duplicates musicName; Apple-only pipelines)

Validation:
  --db                    Enforce the AMLL TTML DB submission gate (lyric_checker_bot rules)`;

function exportCommand(input: string, output?: string): number {
	const xml = readTextFile(input, "Source TTML");
	const workspace = exportWorkspace(xml);
	const json = JSON.stringify(workspace, null, 2);

	const reduction =
		(1 - Buffer.byteLength(json) / Math.max(1, Buffer.byteLength(xml))) * 100;
	console.error(
		`[EXPORT] ${workspace.lines.length} lines | Roman lang: ${workspace.meta.romanLang} | Size reduction: ${reduction.toFixed(1)}%`,
	);

	if (output) {
		writeFileSync(output, `${json}\n`, "utf-8");
		console.error(`[EXPORT] Saved JSON: ${output}`);
	} else {
		console.log(json);
	}
	return 0;
}

async function buildCommand(
	input: string,
	workspacePath: string,
	output: string,
	options: {
		romanize: boolean;
		segment: boolean;
		spaceMode: SpaceMode;
		auxTracks: AuxTrackMode;
		singleColumnAgents: boolean;
		writeTtmTitle: boolean;
	},
): Promise<number> {
	const xml = readTextFile(input, "Source TTML");
	const workspace = JSON.parse(
		readTextFile(workspacePath, "Workspace JSON"),
	) as WorkspaceData;

	writeFileSync(output, await buildTtml(xml, workspace, options), "utf-8");
	console.log(`[BUILD] Generated TTML: ${output}`);
	return runValidation(output, "amll-db") ? 0 : 1;
}

runCli(async () => {
	const { positionals, values } = parseArgs({
		args: process.argv.slice(2),
		allowPositionals: true,
		options: {
			output: { type: "string", short: "o" },
			"no-roman": { type: "boolean", default: false },
			segment: { type: "boolean", default: false },
			space: { type: "string", default: "separate" },
			aux: { type: "string", default: "split" },
			"single-column": { type: "boolean", default: false },
			"ttm-title": { type: "boolean", default: false },
			db: { type: "boolean", default: false },
			help: { type: "boolean", short: "h", default: false },
		},
	});
	const [command, first, second] = positionals;

	if (values.help || !command) {
		console.log(USAGE);
		return values.help ? 0 : 1;
	}
	if (command === "export" && first) {
		return exportCommand(first, values.output);
	}
	if (command === "build" && first && second && values.output) {
		if (values.space !== "separate" && values.space !== "trailing") {
			throw new CliError("--space must be 'separate' or 'trailing'");
		}
		if (!["split", "both", "head"].includes(String(values.aux))) {
			throw new CliError("--aux must be 'split', 'both' or 'head'");
		}
		return buildCommand(first, second, values.output, {
			romanize: !values["no-roman"],
			segment: Boolean(values.segment),
			spaceMode: values.space,
			auxTracks: values.aux as AuxTrackMode,
			singleColumnAgents: Boolean(values["single-column"]),
			writeTtmTitle: Boolean(values["ttm-title"]),
		});
	}
	if (command === "validate" && first) {
		return runValidation(first, values.db ? "amll-db" : "spec") ? 0 : 1;
	}
	throw new CliError(`Invalid arguments\n\n${USAGE}`);
});
