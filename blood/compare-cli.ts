// The `cli` comparison of compare.ts: help, completions and argument parsing. It runs argument
// lists, right and wrong, in one directory and compares stdout, stderr and the exit code.
//
//   bun blood/compare.ts --command cli [--count <random lists>] [--seed <n>] <dir>
//
// Give it a repository with no GitHub remote, so no list calls GitHub. `mcp`, `agent tools` and
// `agent call` aren't built in the Blood version, so where the TypeScript one accepts those it
// only checks that Blood says so and exits 1.
import { spawnSync } from "node:child_process";

export interface Outcome {
  readonly stdout: Buffer;
  readonly stderr: Buffer;
  readonly exit: string;
}

export type Runner = (
  binary: string,
  argv: readonly string[],
  cwd: string,
  colour: boolean,
  env: Readonly<Record<string, string>>,
) => Outcome;

interface Setting {
  readonly name: string;
  readonly colour: boolean;
  readonly env: Readonly<Record<string, string>>;
}

const settings: readonly Setting[] = [
  { name: "pipe", colour: false, env: {} },
  { name: "pipe NO_COLOR", colour: false, env: { NO_COLOR: "1" } },
  { name: "pipe FORCE_COLOR", colour: false, env: { FORCE_COLOR: "1" } },
  { name: "terminal", colour: true, env: {} },
  { name: "terminal NO_COLOR", colour: true, env: { NO_COLOR: "1" } },
];

const commands = ["git", "stack", "mcp", "agent", "completions", "help"];

// Every way to ask for help, and every completion script.
const fixed: readonly (readonly string[])[] = [
  [],
  ["--help"],
  ["-h"],
  ["help"],
  ["help", "--help"],
  ...commands.flatMap((command) => [
    [command, "--help"],
    [command, "-h"],
    ["help", command],
  ]),
  ["agent", "tools", "--help"],
  ["agent", "call", "git", "--help"],
  ["agent", "call", "stack", "-h"],
  ["completions"],
  ["completions", "bash"],
  ["completions", "fish"],
  ["completions", "zsh"],
];

const listed: readonly (readonly string[])[] = [
  [""],
  ["unknown"],
  ["Git"],
  ["--unknown"],
  ["-x"],
  ["-"],
  ["--"],
  ["--help=1"],
  ["--help", "-h"],
  ["--help", "--help"],
  ["--help", "git"],
  ["-h", "--x"],
  ["git", "value"],
  ["git", "--unknown"],
  ["git", "--unknown=1"],
  ["git", "-x"],
  ["git", "-"],
  ["git", ""],
  ["git", "--", "--json"],
  ["git", "--help", "--unknown"],
  ["git", "extra", "--unknown"],
  ["git", "--since"],
  ["git", "--since", "--json"],
  ["git", "--since="],
  ["git", "--since", ""],
  ["git", "--since", "nonsense"],
  ["git", "--since=2023-02-29"],
  ["git", "--since", "a=b"],
  ["git", "--since=--json"],
  ["git", "--since", "-1"],
  ["git", "--since", "2d", "--since=3d"],
  ["git", "--since", "nonsense", "--help"],
  ["git", "--help", "--since", "nonsense"],
  ["git", "--json", "--json"],
  ["git", "--help", "-h"],
  ["git", "--json=yes"],
  ["git", "--json="],
  ["git", "-h=1"],
  ["git", "-hh"],
  ["git", "--since=2026-01-01", "--no-pr"],
  ["git", "--since", "0", "--no-pr", "--json"],
  ["git", "--json", "--diff", "--no-pr"],
  ["git", "--json", "--branch-diff", "--diff", "--no-pr"],
  ["stack", "one", "two"],
  ["stack", "--", "-project"],
  ["stack", "--", "--help"],
  ["stack", "--", "--"],
  ["stack", ""],
  ["stack", "--json", "."],
  ["stack", "--plain=1"],
  ["mcp"],
  ["mcp", "x"],
  ["mcp", "--json"],
  ["agent"],
  ["agent", "x"],
  ["agent", "x", "git"],
  ["agent", "tools"],
  ["agent", "tools", "--json"],
  ["agent", "tools", "git"],
  ["agent", "call"],
  ["agent", "call", "git"],
  ["agent", "call", "stack", "--json"],
  ["agent", "call", "x"],
  ["agent", "git"],
  ["agent", "call", "git", "extra"],
  ["completions", "pwsh"],
  ["completions", ""],
  ["completions", "bash", "zsh"],
  ["completions", "--json"],
  ["help", "help"],
  ["help", "unknown"],
  ["help", ""],
  ["help", "git", "stack"],
  ["help", "--", "git"],
  ["help", "--json"],
  ["é"],
  ["💥", "--help"],
  ["git", "--é=💥"],
  ["git", "--since", "line\nbreak"],
  ["git", "--since", "it's \"quoted\" $HOME %s \\n"],
  ["stack", "a", "b\tc"],
  ["completions", "bash\n"],
];

const first = [...commands, ...commands, "--help", "-h", "x", "-x", "--", ""];

const rest = [
  "--json",
  "--comments",
  "--reviews",
  "--labels",
  "--checks",
  "--no-description",
  "--remotes",
  "--no-branch-metadata",
  "--no-status",
  "--no-work-scope",
  "--diff",
  "--branch-diff",
  "--since",
  "--since=",
  "--since=1700000000",
  "--since=bad",
  "--plain",
  "--help",
  "-h",
  "-x",
  "-",
  "--",
  "--nope",
  "--json=1",
  "--help=",
  "",
  "2026-01-01",
  "1700000000",
  "bad",
  "=",
  "a b",
  "é",
  "tools",
  "call",
  "git",
  "stack",
  "mcp",
  "agent",
  "completions",
  "help",
  "bash",
  "fish",
  "zsh",
  "pwsh",
];

function random(seed: number) {
  let state = seed;

  return (bound: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;

    return ((value ^ (value >>> 14)) >>> 0) % bound;
  };
}

function generated(count: number, seed: number): string[][] {
  const next = random(seed);

  return Array.from({ length: count }, () => {
    const argv = [first[next(first.length)]];
    const extra = next(5);

    for (let at = 0; at < extra; at += 1) argv.push(rest[next(rest.length)]);

    // So a list that runs `git` never needs a pull request.
    if (argv[0] === "git" && !argv.includes("--") && next(2) === 0) {
      argv.push("--no-pr");
    }

    return argv;
  });
}

function difference(name: string, expected: Buffer, actual: Buffer) {
  if (expected.equals(actual)) return [];
  let at = 0;

  while (at < expected.length && expected[at] === actual[at]) at += 1;

  const show = (bytes: Buffer) =>
    JSON.stringify(bytes.subarray(Math.max(0, at - 40), at + 60).toString());

  return [
    `${name}: byte ${at} of ${expected.length}/${actual.length}\n      ts:    ${show(expected)}\n      blood: ${show(actual)}`,
  ];
}

export function compareCli(options: {
  readonly run: Runner;
  readonly ts: string;
  readonly blood: string;
  readonly directory: string;
  readonly count: number;
  readonly seed: number;
}): number {
  const { run, ts, blood, directory } = options;
  const totals = { runs: 0, notBuilt: 0, mismatches: 0 };

  function differences(argv: readonly string[], setting: Setting) {
    const expected = run(ts, argv, directory, setting.colour, setting.env);
    const actual = run(blood, argv, directory, setting.colour, setting.env);
    // A terminal merges stderr into stdout.
    const output = Buffer.concat([actual.stdout, actual.stderr]);

    if (
      (argv[0] === "mcp" || argv[0] === "agent") &&
      output.includes("not in the Blood version yet")
    ) {
      const usage = Buffer.concat([expected.stdout, expected.stderr]).includes(
        "Run 'context --help'",
      );

      return {
        notBuilt: true,
        found: usage || actual.exit !== "1" ? ["not built, but differs"] : [],
      };
    }

    return {
      notBuilt: false,
      found: [
        ...difference("stdout", expected.stdout, actual.stdout),
        ...difference("stderr", expected.stderr, actual.stderr),
        ...(expected.exit === actual.exit
          ? []
          : [`exit: ts ${expected.exit}, blood ${actual.exit}`]),
      ],
    };
  }

  function check(argv: readonly string[], setting: Setting) {
    let outcome = differences(argv, setting);

    if (outcome.found.length > 0) outcome = differences(argv, setting);
    totals.runs += 1;

    if (outcome.notBuilt) totals.notBuilt += 1;

    if (outcome.found.length === 0) return;
    totals.mismatches += 1;
    console.log(`MISMATCH ${JSON.stringify(argv)} (${setting.name})`);

    for (const found of outcome.found) console.log(`    ${found}`);
  }

  for (const setting of settings) {
    for (const argv of [...fixed, ...listed]) check(argv, setting);
    console.log(`${setting.name}: ${totals.runs} runs so far`);
  }

  for (const argv of generated(options.count, options.seed)) {
    check(argv, settings[0]);
  }

  // Bytes that aren't UTF-8, which only a shell can pass.
  for (const argv of ["$'a\\xff'", "git $'--x\\xff'", "stack $'\\xff'", "help $'\\xc3'", "git --since $'\\xff'"]) {
    const invoke = (binary: string) =>
      spawnSync("bash", ["-c", `"$0" ${argv}`, binary], { cwd: directory });

    const expected = invoke(ts);
    const actual = invoke(blood);

    const found = [
      ...difference("stdout", expected.stdout, actual.stdout),
      ...difference("stderr", expected.stderr, actual.stderr),
      ...(expected.status === actual.status
        ? []
        : [`exit: ts ${expected.status}, blood ${actual.status}`]),
    ];

    totals.runs += 1;

    if (found.length === 0) continue;
    totals.mismatches += 1;
    console.log(`MISMATCH ${argv} (not UTF-8)`);

    for (const line of found) console.log(`    ${line}`);
  }

  console.log(
    `${totals.runs} runs, ${totals.notBuilt} of them for commands not built, ${totals.mismatches} mismatches`,
  );

  return totals.mismatches;
}
