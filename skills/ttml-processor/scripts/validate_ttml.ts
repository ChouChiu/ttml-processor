#!/usr/bin/env bun
import { formatRuleTable } from "../src/ttml/amll-db";
import { validateTtml } from "../src/ttml/validate";
import { CliError, printValidation, readTextFile, runCli } from "./shared";

const USAGE =
	"Usage: bun scripts/validate_ttml.ts <file.ttml> [--db] [--json] [--rules]";

runCli(() => {
	const args = process.argv.slice(2);
	if (args.includes("--rules")) {
		console.log(formatRuleTable());
		return 0;
	}
	const file = args.find((arg) => !arg.startsWith("-"));
	if (!file) throw new CliError(USAGE);

	const profile = args.includes("--db") ? "amll-db" : "spec";
	const result = validateTtml(readTextFile(file, "TTML file"), { profile });

	if (args.includes("--json")) {
		console.log(JSON.stringify({ file, profile, ...result }, null, 2));
		return result.valid ? 0 : 1;
	}

	console.log(`[CHECK] Validating TTML: ${file} (profile: ${profile})`);
	printValidation(result);
	if (profile === "amll-db") {
		console.log(
			result.valid
				? "[PASS] AMLL TTML DB submission gate satisfied"
				: "[FAIL] AMLL TTML DB submission gate failed; run with --rules for the rule table",
		);
	}
	return result.valid ? 0 : 1;
});
