#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { BADGE_HELP, badge } from "./commands/badge.js";
import { BUILD_HELP, build } from "./commands/build.js";
import { CHAPTERS_HELP, chapters } from "./commands/chapters.js";
import { DOCTOR_HELP, doctor } from "./commands/doctor.js";
import { HOOK_HELP, hook } from "./commands/hook.js";
import { UsageError } from "./commands/options.js";
import { SCAN_HELP, scan } from "./commands/scan.js";
import { ConfigError } from "./config.js";
import { ERROR_CODE, EXIT } from "./exit.js";
import { GitError } from "./git/log.js";
import { TemplateError } from "./render/inject.js";
import { NoSessionsError } from "./sessions/locate.js";
import { version } from "./version.js";

export { EXIT } from "./exit.js";

const COMMANDS = {
  scan: { run: scan, help: SCAN_HELP },
  build: { run: build, help: BUILD_HELP },
  chapters: { run: chapters, help: CHAPTERS_HELP },
  badge: { run: badge, help: BADGE_HELP },
  hook: { run: hook, help: HOOK_HELP },
  doctor: { run: doctor, help: DOCTOR_HELP },
} as const;

const HELP = `said — see the prompt behind every line of code

Usage: said <command> [options]

Commands:
  scan        Summarise the sessions and commits found for this repo
  build       Write build-story.html
  chapters    Print YouTube chapter markers
  badge       Write a "built by voice" README badge
  hook        Install or remove the prompt ledger hook
  doctor      Check the setup and say how to fix problems

Options:
  -h, --help     Show this help
  -v, --version  Show the version
  --verbose      Print stack traces and extra diagnostics on error
  --debug        Alias for --verbose

Run "said <command> --help" for a command's options.`;

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export async function run(argv: string[], io: Io): Promise<number> {
  const verbose = argv.includes("--verbose") || argv.includes("--debug");
  const filteredArgv = argv.filter((arg) => arg !== "--verbose" && arg !== "--debug");
  const [command, ...rest] = filteredArgv;

  const fail = (code: string, message: string, error?: unknown): void => {
    io.err(`[${code}] ${message}`);
    if (verbose && error instanceof Error && error.stack) io.err(error.stack);
  };

  if (command === undefined || command.startsWith("-")) {
    let values: { help?: boolean; version?: boolean };
    try {
      ({ values } = parseArgs({
        args: filteredArgv,
        options: { help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } },
      }));
    } catch (error) {
      fail(ERROR_CODE.usage, `${(error as Error).message}\nRun "said --help" to see the options.`, error);
      return EXIT.usage;
    }
    if (values.version) {
      io.out(version());
      return EXIT.ok;
    }
    io.out(HELP);
    return EXIT.ok;
  }

  if (command in COMMANDS) {
    const { run: runCommand, help } = COMMANDS[command as keyof typeof COMMANDS];
    try {
      return await runCommand(rest, io);
    } catch (error) {
      // parseArgs throws TypeErrors with an ERR_PARSE_ARGS_* code for bad flags.
      const parseCode = (error as { code?: string }).code ?? "";
      if (error instanceof UsageError || parseCode.startsWith("ERR_PARSE_ARGS")) {
        fail(ERROR_CODE.usage, `${(error as Error).message}\n\n${help}`, error);
        return EXIT.usage;
      }
      if (error instanceof ConfigError) {
        fail(ERROR_CODE.config, error.message, error);
        return EXIT.usage;
      }
      if (error instanceof NoSessionsError) {
        fail(ERROR_CODE.noSessions, error.message, error);
        return EXIT.noSessions;
      }
      if (error instanceof GitError) {
        fail(ERROR_CODE.git, error.message, error);
        return EXIT.git;
      }
      if (error instanceof TemplateError) {
        fail(ERROR_CODE.template, error.message, error);
        return EXIT.template;
      }
      if (verbose) {
        fail(ERROR_CODE.internal, error instanceof Error ? error.message : String(error), error);
      }
      throw error;
    }
  }

  fail(ERROR_CODE.unknownCommand, `Unknown command "${command}".\nRun "said --help" to see the commands.`);
  return EXIT.usage;
}

function isMain(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    // realpath, because npm runs the bin through a symlink.
    return realpathSync(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    process.exitCode = await run(process.argv.slice(2), {
      out: (line) => process.stdout.write(`${line}\n`),
      err: (line) => process.stderr.write(`${line}\n`),
    });
  } catch (error) {
    // Stack traces only with SAID_DEBUG=1 (ARCHITECTURE §11).
    process.stderr.write(`${process.env.SAID_DEBUG === "1" ? (error as Error).stack : (error as Error).message}\n`);
    process.exitCode = 1;
  }
}
