// Runs the TypeScript and Blood builds of a `context` command on each directory, in every mode,
// and reports where stdout, stderr or the exit code differ. A mismatch is run once more first,
// since relative times move with the clock.
//
//   bun blood/compare.ts [--command stack|git|git-pr] [--ts <path>] [--blood <path>] <dir>...
//
// `git` passes `--no-pr` in every mode, so it can run over many repositories without calling
// GitHub; `git-pr` is for a handful of branches with real pull requests. `cli` compares help,
// completions and argument parsing; see compare-cli.ts.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { compareCli, type Runner } from "./compare-cli.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    command: { type: "string", default: "stack" },
    ts: {
      type: "string",
      default: resolve(import.meta.dirname, "../dist/context"),
    },
    blood: {
      type: "string",
      default: resolve(import.meta.dirname, "../dist/context-blood"),
    },
    count: { type: "string", default: "1500" },
    seed: { type: "string", default: "1" },
  },
});

interface Mode {
  readonly flags: readonly string[];
  readonly colour?: boolean;
}

const stackModes: readonly Mode[] = [
  { flags: [] },
  { flags: ["--plain"] },
  { flags: ["--json"] },
  { flags: [], colour: true },
];

const local: readonly (readonly string[])[] = [
  [],
  ["--remotes"],
  ["--no-branch-metadata"],
  ["--no-status"],
  ["--no-work-scope"],
  ["--no-branch-metadata", "--no-status", "--no-work-scope"],
  ["--diff"],
  ["--branch-diff"],
  ["--remotes", "--diff", "--branch-diff"],
  ["--since", "2 weeks ago"],
  ["--since=2026-01-01"],
  ["--json"],
  ["--json", "--remotes"],
  ["--json", "--no-branch-metadata", "--no-status"],
  ["--json", "--no-work-scope"],
  ["--json", "--diff", "--branch-diff"],
  ["--json", "--since", "1700000000"],
];

const gitModes: readonly Mode[] = [
  ...local.map((flags) => ({ flags: ["--no-pr", ...flags] })),
  { flags: ["--no-pr"], colour: true },
  { flags: ["--no-pr", "--remotes", "--diff"], colour: true },
];

const details = ["--labels", "--comments", "--reviews", "--checks"];

const pullModes: readonly Mode[] = [
  { flags: [] },
  { flags: ["--json"] },
  { flags: details },
  { flags: ["--json", ...details] },
  { flags: ["--no-description", "--comments"] },
  { flags: details, colour: true },
];

const commands = [
  { option: "stack", name: "stack", modes: stackModes },
  { option: "git", name: "git", modes: gitModes },
  { option: "git-pr", name: "git", modes: pullModes },
];

const chosen = commands.find((command) => command.option === values.command);

const builds = { ts: resolve(values.ts), blood: resolve(values.blood) };

function quote(part: string): string {
  return `'${part.replaceAll("'", `'\\''`)}'`;
}

// Text is only coloured on a terminal, which `script` provides.
const run: Runner = (binary, argv, cwd, colour, env) => {
  const [command, rest] = colour
    ? [
        "script",
        ["-qec", [binary, ...argv].map(quote).join(" "), "/dev/null"],
      ]
    : [binary, [...argv]];

  const environment: NodeJS.ProcessEnv = { ...process.env };

  // A terminal run starts from colour allowed, whatever this shell has set.
  if (colour) environment.NO_COLOR = "";

  const result = spawnSync(command, rest, {
    cwd,
    env: Object.assign(environment, env),
    input: "",
    maxBuffer: 256 * 1024 * 1024,
  });

  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exit: String(result.status ?? result.signal),
  };
};

if (values.command === "cli" && positionals.length === 1) {
  const mismatched = compareCli({
    run,
    ...builds,
    directory: resolve(positionals[0]),
    count: Number(values.count),
    seed: Number(values.seed),
  });

  process.exit(mismatched === 0 ? 0 : 1);
}

if (chosen === undefined || positionals.length === 0) {
  console.error(
    "usage: bun blood/compare.ts [--command stack|git|git-pr] <dir>...\n       bun blood/compare.ts --command cli <dir>",
  );
  process.exit(2);
}

function firstDifference(expected: Buffer, actual: Buffer): string | undefined {
  if (expected.equals(actual)) return undefined;

  let at = 0;

  while (at < expected.length && expected[at] === actual[at]) at += 1;

  const show = (bytes: Buffer) =>
    JSON.stringify(bytes.subarray(Math.max(0, at - 40), at + 60).toString());

  return `byte ${at} of ${expected.length}/${actual.length}\n      ts:    ${show(expected)}\n      blood: ${show(actual)}`;
}

function compare(directory: string, mode: Mode): readonly string[] {
  // `stack` takes its directory as an argument; `git` reads the one it runs in.
  const argv =
    chosen.name === "stack"
      ? ["stack", directory, ...mode.flags]
      : [chosen.name, ...mode.flags];

  const cwd = chosen.name === "stack" ? process.cwd() : directory;
  const expected = run(builds.ts, argv, cwd, mode.colour ?? false, {});
  const actual = run(builds.blood, argv, cwd, mode.colour ?? false, {});
  const differences: string[] = [];
  const stdout = firstDifference(expected.stdout, actual.stdout);
  const stderr = firstDifference(expected.stderr, actual.stderr);

  if (stdout !== undefined) differences.push(`stdout: ${stdout}`);

  if (stderr !== undefined) differences.push(`stderr: ${stderr}`);

  if (expected.exit !== actual.exit) {
    differences.push(`exit: ts ${expected.exit}, blood ${actual.exit}`);
  }

  return differences;
}

let mismatches = 0;

for (const directory of positionals.map((path) => resolve(path))) {
  for (const mode of chosen.modes) {
    let differences = compare(directory, mode);

    if (differences.length > 0) differences = compare(directory, mode);

    if (differences.length === 0) continue;

    mismatches += 1;
    console.log(
      `MISMATCH ${directory} ${mode.flags.join(" ")}${mode.colour ? " (terminal)" : ""}`,
    );

    for (const difference of differences) console.log(`    ${difference}`);
  }
}

console.log(
  `${positionals.length} directories, ${positionals.length * chosen.modes.length} runs, ${mismatches} mismatches`,
);

process.exit(mismatches === 0 ? 0 : 1);
