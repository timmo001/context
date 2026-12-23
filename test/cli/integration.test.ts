import { expect, test } from "bun:test";
import { basename } from "node:path";

const root = new URL("../..", import.meta.url).pathname;

const binary = `${root}dist/context`;

async function runCli(args: readonly string[], input?: string) {
  const process = Bun.spawn([binary, ...args], {
    cwd: root,
    stdin: input === undefined ? "ignore" : new Response(input),
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);

  return { stdout, stderr, exitCode };
}

test("reports usage failures once without a stack", async () => {
  const result = await runCli(["git", "--since", "2023-02-29"]);
  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe(
    "context git: Unknown --since value: 2023-02-29 (expected an ISO/RFC date, epoch timestamp, or relative duration like 2d / 2 days ago)\n" +
      "Run 'context --help' to see available commands.\n",
  );
  expect(result.stderr).not.toContain("src/");
  expect(result.stderr).not.toContain("UsageError");
});

test("shows command help only after validating all arguments", async () => {
  const help = await runCli(["help", "--help"]);
  expect(help.exitCode).toBe(0);
  expect(help.stdout).toStartWith("Usage: context help [command]");

  const invalid = await runCli(["git", "--help", "--unknown"]);
  expect(invalid.exitCode).toBe(1);
  expect(invalid.stdout).toBe("");
  expect(invalid.stderr).toContain("context git: unknown option '--unknown'");
});

test("runs the primary read-only commands end to end", async () => {
  const [git, stack, completions] = await Promise.all([
    runCli(["git", "--json", "--no-pr"]),
    runCli(["stack", "--json"]),
    runCli(["completions"]),
  ]);

  expect(git.exitCode).toBe(0);
  expect(git.stderr).toBe("");
  expect(JSON.parse(git.stdout)).toMatchObject({ inRepo: true });

  expect(stack.exitCode).toBe(0);
  expect(stack.stderr).toBe("");
  expect(JSON.parse(stack.stdout)).toMatchObject({ name: basename(root) });

  expect(completions.exitCode).toBe(0);
  expect(completions.stderr).toBe("");
  expect(completions.stdout).toStartWith("#compdef context");
});

test("lists and runs the agent tools", async () => {
  const [tools, stack] = await Promise.all([
    runCli(["agent", "tools", "--json"]),
    runCli(["agent", "call", "stack"], "{}"),
  ]);

  expect(tools.exitCode).toBe(0);
  expect(JSON.parse(tools.stdout)).toMatchObject({
    available: true,
    tools: [{ name: "git" }, { name: "stack" }],
  });

  expect(stack.exitCode).toBe(0);
  expect(stack.stderr).toBe("");
  expect(JSON.parse(stack.stdout)).toMatchObject({ name: basename(root) });
});

test("serves MCP over stdio until the client closes it", async () => {
  const messages = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "1" },
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "stack_context", arguments: {} },
    },
  ];

  const result = await runCli(
    ["mcp"],
    messages.map((message) => `${JSON.stringify(message)}\n`).join(""),
  );

  expect(result.exitCode).toBe(0);

  const responses = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

  expect(responses.find((response) => response.id === 1)).toMatchObject({
    result: { serverInfo: { name: "context" } },
  });

  const call = responses.find((response) => response.id === 2);

  expect(call.result.isError).not.toBe(true);
  expect(JSON.stringify(call.result.content)).toContain(basename(root));
});
