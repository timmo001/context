import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { fromBlood } from "./from-blood.ts";

/** `context.cli.CommandSpec` and its parts, as far as this page reads them. */
interface CliOptionSpec {
  readonly name: string;
  readonly short: string;
  readonly value_name: string;
  readonly description: string;
}

interface CliArgumentSpec {
  readonly name: string;
  readonly description: string;
  readonly choices: readonly string[];
}

interface CliCommandSpec {
  readonly name: string;
  readonly summary: string;
  readonly usage: string;
  readonly description: readonly string[];
  readonly modes: readonly string[];
  readonly options: readonly CliOptionSpec[];
  readonly arguments: readonly CliArgumentSpec[];
  readonly examples: readonly string[];
}

const cliCommands: readonly CliCommandSpec[] = JSON.parse(fromBlood("cli"));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const outFile = path.join(root, "src/content/docs/cli/commands.md");

const lines: string[] = [];

const push = (line = "") => lines.push(line);

const code = (text: string) => `\`${text}\``;

function optionLabel(option: CliOptionSpec): string {
  const parts = [code(option.name)];

  if (option.short) parts.push(code(option.short));

  if (option.value_name) parts.push(code(`<${option.value_name}>`));

  return parts.join(" ");
}

function renderOptions(options: readonly CliOptionSpec[]): void {
  const visible = options.filter((o) => o.name !== "--help");

  if (!visible.length) return;
  push("**Options**");
  push();
  push("| Option | Description |");
  push("| --- | --- |");

  for (const option of visible) {
    push(`| ${optionLabel(option)} | ${option.description} |`);
  }

  push();
}

function renderArguments(args: readonly CliArgumentSpec[]): void {
  if (!args.length) return;
  push("**Arguments**");
  push();
  push("| Argument | Description |");
  push("| --- | --- |");

  for (const arg of args) {
    let desc = arg.description;

    if (arg.choices.length) {
      const values = arg.choices.map(code).join(", ");
      desc += `${desc && !/[.!?)]$/.test(desc) ? "." : ""}${desc ? " " : ""}One of: ${values}.`;
    }

    push(`| ${code(`<${arg.name}>`)} | ${desc.trim()} |`);
  }

  push();
}

function renderCommand(command: CliCommandSpec): void {
  const visibleOptions = command.options.filter((o) => o.name !== "--help");

  const usage = visibleOptions.length
    ? command.usage
    : command.usage.replace(/\s*\[options\]/g, "");

  push(`## ${code(`context ${command.name}`)}`);
  push();
  push(command.summary);
  push();
  push("```text");
  push(`context ${command.name}${usage ? ` ${usage}` : ""}`);
  push("```");
  push();

  if (command.description.length) {
    for (const paragraph of command.description) push(paragraph);
    push();
  }

  if (command.modes.length) {
    push("**Modes**");
    push();
    push("```text");

    for (const mode of command.modes) push(mode);
    push("```");
    push();
  }

  renderOptions(command.options);

  renderArguments(command.arguments);

  if (command.examples.length) {
    push("**Examples**");
    push();
    push("```bash");

    for (const example of command.examples) push(example);
    push("```");
    push();
  }
}

push("---");

push("title: Command Reference");

push(
  "description: Every context command, flag and example, generated from the CLI registry.",
);

push("---");

push();

push(
  "<!-- Generated from blood/cli/spec.blood by `mise run docs:gen:cli`. Do not edit by hand. -->",
);

push();

push(
  "This page lists every `context` command, generated from the same registry that powers `context help`.",
);

push();

for (const command of cliCommands) renderCommand(command);

await mkdir(path.dirname(outFile), { recursive: true });

await writeFile(
  outFile,
  `${lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()}\n`,
);

console.log(`Wrote ${path.relative(root, outFile)}`);
