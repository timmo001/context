import { writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { fromBlood } from "./from-blood.ts";

/** `context.mcp.ToolData` and its parameters, as far as this page reads them. */
interface McpTool {
  readonly name: string;
  readonly description: string;
  readonly cli: string;
  readonly parameters: readonly {
    readonly name: string;
    readonly kind: string;
    readonly description: string;
    readonly cli: string;
    readonly fallback: string;
  }[];
}

const mcpTools: readonly McpTool[] = JSON.parse(fromBlood("mcp"));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const outFile = path.join(root, "src/content/docs/mcp/tools.md");

const lines: string[] = [];

const push = (line = "") => lines.push(line);

const code = (text: string) => `\`${text}\``;

push("---");

push("title: MCP Tool Reference");

push("description: Generated reference for the context MCP tools.");

push("---");

push();

push(
  "<!-- Generated from blood/mcp/data.blood by `mise run docs:gen:mcp`. Do not edit by hand. -->",
);

push();

for (const tool of mcpTools) {
  push(`## ${code(tool.name)}`);
  push();
  push(tool.description);
  push();
  push(`CLI equivalent: ${code(tool.cli)}`);
  push();

  if (tool.parameters.length) {
    push("| Parameter | Type | Default | CLI | Description |");
    push("| --- | --- | --- | --- | --- |");

    for (const parameter of tool.parameters) {
      push(
        `| ${code(parameter.name)} | ${parameter.kind} | ${parameter.fallback} | ${parameter.cli ? code(parameter.cli) : ""} | ${parameter.description} |`,
      );
    }

    push();
  } else {
    push("No parameters.");
    push();
  }
}

await mkdir(path.dirname(outFile), { recursive: true });

await writeFile(
  outFile,
  `${lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()}\n`,
);

console.log(`Wrote ${path.relative(root, outFile)}`);
