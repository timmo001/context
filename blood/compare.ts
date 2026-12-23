// Runs the TypeScript and Blood builds of `context stack` on each directory in text, `--plain`,
// `--json` and coloured text, and reports where stdout, stderr or the exit code differ.
//
//   bun blood/compare.ts [--ts <path>] [--blood <path>] <dir>...
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ts: {
      type: "string",
      default: resolve(import.meta.dirname, "../dist/context"),
    },
    blood: {
      type: "string",
      default: resolve(import.meta.dirname, "../dist/context-blood"),
    },
  },
});

if (positionals.length === 0) {
  console.error("usage: bun blood/compare.ts <dir>...");
  process.exit(2);
}

const builds = { ts: resolve(values.ts), blood: resolve(values.blood) };

const modes = [
  { name: "(text)", flags: [], colour: false },
  { name: "--plain", flags: ["--plain"], colour: false },
  { name: "--json", flags: ["--json"], colour: false },
  { name: "(terminal)", flags: [], colour: true },
];

function quote(part: string): string {
  return `'${part.replaceAll("'", `'\\''`)}'`;
}

// Text is only coloured on a terminal, which `script` provides.
function run(binary: string, argv: readonly string[], colour: boolean) {
  const [command, rest] = colour
    ? [
        "script",
        ["-qec", [binary, ...argv].map(quote).join(" "), "/dev/null"],
      ]
    : [binary, [...argv]];

  const result = spawnSync(command, rest, {
    env: colour ? { ...process.env, NO_COLOR: "" } : process.env,
    maxBuffer: 64 * 1024 * 1024,
  });

  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exit: String(result.status ?? result.signal),
  };
}

function firstDifference(expected: Buffer, actual: Buffer): string | undefined {
  if (expected.equals(actual)) return undefined;

  let at = 0;

  while (at < expected.length && expected[at] === actual[at]) at += 1;

  const show = (bytes: Buffer) =>
    JSON.stringify(bytes.subarray(Math.max(0, at - 40), at + 60).toString());

  return `byte ${at} of ${expected.length}/${actual.length}\n      ts:    ${show(expected)}\n      blood: ${show(actual)}`;
}

let mismatches = 0;

for (const directory of positionals) {
  for (const mode of modes) {
    const argv = ["stack", directory, ...mode.flags];
    const expected = run(builds.ts, argv, mode.colour);
    const actual = run(builds.blood, argv, mode.colour);
    const differences: string[] = [];
    const stdout = firstDifference(expected.stdout, actual.stdout);
    const stderr = firstDifference(expected.stderr, actual.stderr);

    if (stdout !== undefined) differences.push(`stdout: ${stdout}`);

    if (stderr !== undefined) differences.push(`stderr: ${stderr}`);

    if (expected.exit !== actual.exit) {
      differences.push(`exit: ts ${expected.exit}, blood ${actual.exit}`);
    }

    if (differences.length === 0) continue;

    mismatches += 1;
    console.log(`MISMATCH ${directory} ${mode.name}`);

    for (const difference of differences) console.log(`    ${difference}`);
  }
}

console.log(
  `${positionals.length} directories, ${positionals.length * modes.length} runs, ${mismatches} mismatches`,
);

process.exit(mismatches === 0 ? 0 : 1);
