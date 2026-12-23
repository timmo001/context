#!/usr/bin/env bun
// Plays the same MCP sessions to the TypeScript and Blood servers and compares
// every reply as JSON.
//
//   bun blood/compare-mcp.ts <typescript-binary> <blood-binary> [directory]
//
// With `--print`, shows each session's replies from the first binary instead.

import { isDeepStrictEqual } from "node:util";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const print = process.argv.includes("--print");
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7);

const [typescript, blood, directory = "."] = process.argv
  .slice(2)
  .filter((arg) => !arg.startsWith("--"));

if (typescript === undefined || (!print && blood === undefined)) {
  console.error(
    "usage: compare-mcp.ts <typescript-binary> <blood-binary> [directory]",
  );
  process.exit(2);
}

const repository = resolve(directory);
const plain = mkdtempSync(join(tmpdir(), "compare-mcp-"));

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

/** Text sent as it is, not as a message the server is expected to answer. */
class Raw {
  constructor(readonly text: string) {}
}

/** A line to send: a message, or raw text. */
type Line = object | Raw;

interface Session {
  readonly name: string;
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  readonly lines: ReadonlyArray<Line>;
  /** Send everything at once, and compare replies by id rather than order. */
  readonly burst?: boolean;
}

const request = (id: Json, method: string, params?: Json) =>
  params === undefined
    ? { jsonrpc: "2.0", id, method }
    : { jsonrpc: "2.0", id, method, params };

const notification = (method: string, params?: Json) =>
  params === undefined
    ? { jsonrpc: "2.0", method }
    : { jsonrpc: "2.0", method, params };

const initialize = (protocolVersion: Json, id: Json = 0) =>
  request(id, "initialize", {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: "compare", version: "1" },
  });

const started = (version = "2025-11-25"): Line[] => [
  initialize(version),
  notification("notifications/initialized"),
];

let next = 0;

const call = (name: Json, args?: Json) =>
  request(
    ++next,
    "tools/call",
    args === undefined ? { name } : { name, arguments: args },
  );

const ask = (method: string, params?: Json) =>
  request(++next, method, params);

const read = (uri: Json) => ask("resources/read", { uri });

const complete = (ref: Json, argument: Json) =>
  ask("completion/complete", { ref, argument });

const template = { type: "ref/resource", uri: "context://command/{name}" };

const everything = (): Line[] => [
  ask("ping"),
  ask("tools/list"),
  ask("resources/list"),
  ask("resources/templates/list"),
  ask("prompts/list"),
  call("git_context", {}),
  call("stack_context", {}),
  call("command_help", {}),
  call("command_help", { name: "git" }),
  read("context://git"),
  read("context://stack"),
  read("context://command/stack"),
  complete(template, { name: "name", value: "" }),
];

const sessions: Session[] = [
  ...[
    "2025-11-25",
    "2025-06-18",
    "2025-03-26",
    "2024-11-05",
    "2023-01-01",
    "2099-01-01",
  ].map((version) => ({
    name: `protocol ${version}`,
    lines: [...started(version), ...everything()],
  })),
  {
    name: "tool arguments",
    lines: [
      ...started(),
      call("git_context", {
        diff: true,
        branchDiff: true,
        comments: true,
        reviews: true,
        labels: true,
        checks: true,
        remotes: true,
      }),
      call("git_context", { pullRequest: false, description: false }),
      call("git_context", { since: "2026-01-01" }),
      call("git_context", { since: "1700000000" }),
      call("git_context", { since: "not-a-date" }),
      call("git_context", { since: "" }),
      call("git_context", { since: "it's \"quoted\"\n" }),
      call("git_context", { diff: "yes" }),
      call("git_context", { diff: null, since: null }),
      call("git_context", { since: 5 }),
      call("git_context", { diff: 1, branchDiff: "x", since: false }),
      call("git_context", { nonsense: true, pullRequest: false }),
      call("git_context", []),
      call("git_context", null),
      call("git_context", "text"),
      call("git_context", 7),
      call("git_context"),
      call("stack_context", { dir: "blood" }),
      call("stack_context", { dir: "" }),
      call("stack_context", { dir: "/nonexistent" }),
      call("stack_context", { dir: "~" }),
      call("stack_context", { dir: 1 }),
      call("stack_context", { dir: null }),
      call("stack_context", { dir: "a\u0000b" }),
      call("command_help", { name: "mcp" }),
      call("command_help", { name: "nope" }),
      call("command_help", { name: "" }),
      call("command_help", { name: 3 }),
      call("command_help", { name: "a\ud800b" }),
      call("command_help"),
    ],
  },
  {
    name: "unknown and malformed calls",
    lines: [
      ...started(),
      call("nope", {}),
      call("", {}),
      call(5, {}),
      ask("tools/call"),
      ask("tools/call", {}),
      ask("tools/call", []),
      ask("tools/call", null),
      ask("tools/call", "x"),
      ask("tools/list", {}),
      ask("tools/list", null),
      ask("tools/list", []),
      ask("tools/list", "x"),
      ask("tools/list", { cursor: "abc" }),
      ask("tools/list", { cursor: 5 }),
      ask("tools/list", { extra: 1 }),
      ask("ping", { extra: 1 }),
      ask("ping", null),
      ask("nope"),
      ask("tools/nope", {}),
      ask(""),
      ask("prompts/get", { name: "x" }),
      ask("prompts/get", {}),
      ask("logging/setLevel", { level: "debug" }),
      ask("logging/setLevel", { level: "loud" }),
      ask("resources/subscribe", { uri: "context://git" }),
      ask("resources/unsubscribe", { uri: "context://git" }),
      ask("roots/list"),
      ask("sampling/createMessage", {}),
      ask("server/discover"),
      ask("tasks/list"),
      ask("skills/list"),
      ask("resources/directory/read", { uri: "context://git" }),
      ask("subscriptions/listen", {}),
    ],
  },
  {
    name: "resources",
    lines: [
      ...started(),
      read("context://nope"),
      read("context://command/"),
      read("context://command/nope"),
      read("context://command/a/b"),
      read("context://command/a%20b"),
      read("context://command/git?x=1"),
      read("context://command/git#x"),
      read("context://git/"),
      read("CONTEXT://git"),
      read(""),
      read(5),
      ask("resources/read"),
      ask("resources/read", {}),
      complete(template, { name: "name", value: "g" }),
      complete(template, { name: "name", value: "st" }),
      complete(template, { name: "name", value: "zz" }),
      complete(template, { name: "other", value: "" }),
      complete({ type: "ref/resource", uri: "context://git" }, { name: "name", value: "" }),
      complete({ type: "ref/resource", uri: "context://nope" }, { name: "name", value: "" }),
      complete({ type: "ref/prompt", name: "x" }, { name: "name", value: "" }),
      complete({ type: "nope" }, { name: "name", value: "" }),
      complete(template, { name: "name" }),
      ask("completion/complete", {}),
      ask("completion/complete"),
    ],
  },
  {
    name: "not a repository",
    cwd: plain,
    lines: [...started(), ...everything()],
  },
  {
    name: "git fails",
    env: { CONTEXT_COMMAND_MAX_OUTPUT_BYTES: "10" },
    lines: [...started(), call("git_context", {}), read("context://git")],
  },
  {
    name: "git times out",
    env: { CONTEXT_COMMAND_TIMEOUT_MS: "0" },
    lines: [...started(), call("git_context", {}), read("context://git")],
  },
  {
    name: "framing",
    lines: [
      ...started(),
      new Raw(""),
      new Raw("   "),
      new Raw("{"),
      new Raw("nope"),
      new Raw("5"),
      new Raw("null"),
      new Raw('"text"'),
      new Raw("{}"),
      new Raw("[]"),
      new Raw(JSON.stringify([ask("ping")])),
      new Raw(JSON.stringify([ask("ping"), ask("ping")])),
      { id: ++next, method: "ping" },
      { jsonrpc: "1.0", id: ++next, method: "ping" },
      { jsonrpc: "2.0", id: ++next },
      { jsonrpc: "2.0", id: ++next, method: 5 },
      { jsonrpc: "2.0", id: ++next, result: {} },
      { jsonrpc: "2.0", id: ++next, error: { code: 1, message: "x" } },
      request("text-id", "ping"),
      request(null, "ping"),
      request(1.5, "ping"),
      request(-3, "ping"),
      request(true, "ping"),
      request({ a: 1 }, "ping"),
      new Raw('{"jsonrpc":"2.0","id":9007199254740993,"method":"ping"}'),
      request("", "ping"),
      new Raw(`  ${JSON.stringify(ask("ping"))}  `),
      new Raw(`${JSON.stringify(ask("ping"))}\r`),
      notification("nope"),
      notification("notifications/nope"),
      notification("tools/list"),
      notification("notifications/cancelled", { requestId: 999 }),
      notification("notifications/cancelled", {}),
      notification("notifications/progress", { progressToken: 1, progress: 1 }),
      notification("notifications/roots/list_changed"),
      ask("ping"),
    ],
  },
  {
    name: "before initialize",
    lines: [
      ask("ping"),
      ask("tools/list"),
      call("command_help", {}),
      initialize("2025-06-18"),
      ask("tools/list"),
    ],
  },
  {
    name: "initialize without parameters",
    lines: [
      request(0, "initialize"),
      request(1, "initialize", {}),
      request(2, "initialize", { protocolVersion: "2025-11-25" }),
      initialize(5, 3),
      initialize("2025-11-25", 4),
      initialize("2024-11-05", 5),
      ask("tools/list"),
    ],
  },
  {
    name: "cancellation and concurrency",
    burst: true,
    lines: [
      ...started(),
      request("slow", "tools/call", { name: "git_context", arguments: {} }),
      notification("notifications/cancelled", { requestId: "slow" }),
      request("kept", "tools/call", { name: "stack_context", arguments: {} }),
      request("quick", "ping"),
    ],
  },
  {
    name: "ids too large to hold, and methods that aren't text",
    lines: [
      ...started(),
      ...['"ping"', '"nope"'].flatMap((method) =>
        ["1e400", "-1e400", `1${"0".repeat(400)}`].map(
          (id) => new Raw(`{"jsonrpc":"2.0","id":${id},"method":${method}}`),
        ),
      ),
      new Raw('{"jsonrpc":"2.0","id":1e400,"method":"tools/call","params":{"name":"command_help","arguments":{}}}'),
      new Raw('{"jsonrpc":"2.0","id":41,"method":1e400}'),
      ...[["a"], ["ping"], ["a", "b"], [["a", "b"], "c"], [], [null, "a", null], [{ a: 1 }], [""], [[]], [true, 2]].map(
        (method) => ({ jsonrpc: "2.0", id: ++next, method }),
      ),
    ],
  },
  {
    // The second of two requests with one id is dropped. The TypeScript version also loses
    // whatever arrives with it, so it comes last.
    name: "one id twice",
    burst: true,
    lines: [
      ...started(),
      request("same", "tools/call", { name: "git_context", arguments: {} }),
      request("same", "tools/call", { name: "command_help", arguments: {} }),
    ],
  },
  {
    name: "two ids read as none",
    burst: true,
    lines: [
      ...started(),
      new Raw('{"jsonrpc":"2.0","id":1e400,"method":"tools/call","params":{"name":"git_context","arguments":{}}}'),
      request(null, "tools/call", { name: "command_help", arguments: {} }),
    ],
  },
];

/** Run one session, returning each line the server wrote and its exit code. */
const play = async (binary: string, session: Session) => {
  const server = Bun.spawn([resolve(binary), "mcp"], {
    cwd: session.cwd ?? repository,
    env: { ...process.env, ...session.env },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });

  const replies: string[] = [];
  let buffered = "";
  let wake = () => {};

  const reading = (async () => {
    const decoder = new TextDecoder();

    for await (const chunk of server.stdout) {
      buffered += decoder.decode(chunk, { stream: true });
      const lines = buffered.split("\n");
      buffered = lines.pop() ?? "";
      replies.push(...lines);
      wake();
    }
  })();

  /** Wait until the server has been quiet for `quiet`, or `done` holds. */
  const settle = async (quiet: number, done: () => boolean) => {
    while (!done()) {
      const woke = await Promise.race([
        new Promise<boolean>((next) => (wake = () => next(true))),
        Bun.sleep(quiet).then(() => false),
      ]);

      if (!woke) break;
    }
  };

  for (const line of session.lines) {
    const text = line instanceof Raw ? line.text : JSON.stringify(line);
    const before = replies.length;
    void server.stdin.write(`${text}\n`);
    void server.stdin.flush();

    if (session.burst) continue;

    const answered = "id" in line && "method" in line;

    await settle(answered ? 3000 : 250, () => answered && replies.length > before);
  }

  if (session.burst) await settle(1500, () => false);

  void server.stdin.end();

  const exit = await Promise.race([
    server.exited,
    Bun.sleep(5000).then(() => "still running"),
  ]);

  if (exit === "still running") server.kill(9);

  await reading;

  if (buffered !== "") replies.push(`unterminated: ${buffered}`);

  return { replies, exit, stderr: await new Response(server.stderr).text() };
};

const parsed = (replies: ReadonlyArray<string>, burst: boolean) => {
  // Accepted: with CONTEXT_COMMAND_TIMEOUT_MS=0 a stopped git reads `exit -1` in Blood.
  const values = replies.map((reply): Json => {
    try {
      return JSON.parse(
        reply.replaceAll("failed with exit 0: timeout", "failed with exit -1: timeout"),
      );
    } catch {
      return { notJson: reply };
    }
  });

  return burst
    ? values.toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    : values;
};

let compared = 0;
let mismatches = 0;

for (const session of sessions) {
  if (only !== undefined && !session.name.includes(only)) continue;

  if (print) {
    const run = await play(typescript, session);
    console.log(`=== ${session.name} (exit ${run.exit})`);

    const width = Number(process.env.WIDTH ?? 260);

    for (const reply of run.replies) console.log(reply.slice(0, width));

    continue;
  }

  let failure: string[] = [];
  let count = 0;

  // A second try covers relative times that tick between the two runs.
  for (let attempt = 0; attempt < 2; attempt++) {
    const expected = await play(typescript, session);
    const actual = await play(blood, session);
    const want = parsed(expected.replies, session.burst ?? false);
    const got = parsed(actual.replies, session.burst ?? false);
    failure = [];
    count = want.length;

    if (expected.exit !== actual.exit)
      failure.push(`exit: ${expected.exit} != ${actual.exit} ${actual.stderr.slice(0, 500)}`);

    for (let i = 0; i < Math.max(want.length, got.length); i++) {
      if (!isDeepStrictEqual(want[i], got[i]))
        failure.push(
          `reply ${i}:\n  ts    ${JSON.stringify(want[i])?.slice(0, 400)}\n  blood ${JSON.stringify(got[i])?.slice(0, 400)}`,
        );
    }

    if (failure.length === 0) break;
  }

  compared += count;
  mismatches += failure.length;
  console.log(`${session.name}: ${count} replies, ${failure.length} mismatches`);

  for (const line of failure.slice(0, 8)) console.log(line);
}

if (!print) console.log(`${compared} replies compared, ${mismatches} mismatches`);

process.exit(mismatches === 0 ? 0 : 1);
