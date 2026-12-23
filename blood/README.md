# context in Blood

An experimental port of `context` to Blood: `git`, `stack`, `agent`, `mcp`,
`help` and `completions`, with the same argument parsing. The TypeScript version
is the reference and the one that's installed; this one should print the same
bytes for text, `--plain` and `--json`, with the same stderr and exit codes, and
give the same MCP replies.

It needs `blood` (0.0.19) on `PATH` and `git`. Pull requests are read with
`gh api graphql`, only for remotes on github.com; a run that needs no pull request
never starts `gh`.

The file list of `stack` comes from the `git` command. Blood's `git` package was tried and
not kept: it never reads `core.excludesFile`, and it differed on split and
sparse indexes and on a target inside `.git`.

## Build, test and compare

```bash
mise run blood:build                    # dist/context-blood
mise run blood:check                    # type-check and lint; Blood has no formatter
mise run blood:test
mise run blood:compare -- ~/repos/*/    # both builds of stack on each directory
mise run blood:compare -- --command git ~/repos/*/
mise run blood:compare -- --command git-pr ~/repos/context
mise run blood:compare -- --command cli <a repository with no GitHub remote>
bun blood/compare-mcp.ts <typescript-binary> dist/context-blood
```

`blood:compare` builds both versions, then runs each in every mode, including
coloured text through `script`, and prints the first differing bytes. `cli` runs
right and wrong argument lists, help and completions. `compare-mcp.ts` plays the
same MCP sessions to both servers and compares every reply as JSON.

## Layout

- `main.blood`: the command line.
- `cli/`: the one description of the command line (`spec.blood`), which help,
  completions and argument parsing read.
- `lib/`: what other commands will share: process running, text escaping and
  truncation, JSON, collation, colour, environment and paths.
- `git/`: the port of `packages/effect-context/src/git/`.
- `stack/`: the port of `packages/effect-context/src/stack/context/`.
- `agent/`: `agent tools` and `agent call`, the port of `src/agent/`.
- `mcp/`: the MCP server over stdio, the port of `src/mcp/`. The protocol is
  written out here and behaves as Effect's server does.

`agent/manifest.blood` and `mcp/data.blood` hold the schemas and descriptions as
the TypeScript version prints them, so change them when it changes.

## Where it can differ

`context git`:

- A failed GitHub lookup says why in `gh`'s words, and a reply of an unexpected
  shape doesn't name the field.
- A GitHub lookup gives up after `CONTEXT_COMMAND_TIMEOUT_MS` (30 seconds); the
  TypeScript version's GitHub requests have no timeout.
- The four `CONTEXT_GITHUB_*` variables are not read. They have no effect on
  `context git` in the TypeScript version either: it reads pull requests without
  retries or a rate-limit check.
- `--since` takes ISO and RFC 2822 dates. Some other strings that JavaScript's
  `Date.parse` guesses at, such as `March 5 2026`, are refused.
- With `CONTEXT_COMMAND_TIMEOUT_MS=0`, the error gives the `git` command's status
  as -1; the TypeScript version gives 0 when `git` finished before the signal.
- With `CONTEXT_COMMAND_MAX_OUTPUT_BYTES` set below what `git` writes at once,
  whether the error gives status 0 or -1 is a race in both versions, and they
  can answer differently. Output larger than a pipe holds gives -1 in both.

`context stack`:

- Sorting follows `localeCompare` for ASCII, accented Latin, common ligatures and
  punctuation, and fullwidth and mathematical letters. Other accented letters
  (Greek, Cyrillic, Latin beyond Extended-A), other symbols and other scripts
  are ordered by code point, which can differ from ICU.
- Blood's `toml` refuses a `pyproject.toml`, `Cargo.toml` or `Pipfile` nested
  more than 64 levels deep. Bun accepts a few thousand.
- With `PATH` set to an empty string, the TypeScript version still finds `git`
  in the default directories; this one reports that it wasn't found.
- With a `git` on `PATH` that isn't executable, the warning says
  `PermissionDenied` where the TypeScript version says `NotFound`.
- When the reader closes the pipe early, as `head` can, this one is ended by
  `SIGPIPE` without a message. The TypeScript version prints an `EPIPE` trace
  and exits 1. If whatever started it ignores `SIGPIPE`, this one prints
  `context stack: Broken pipe` and exits 1.
- With a timeout of a few milliseconds (`CONTEXT_COMMAND_TIMEOUT_MS`), which
  `git` command runs out of time is a race in both versions.

`context mcp`:

- A client that stops reading has its running `git` commands stopped, and the
  server exits; the TypeScript version lets them finish first.
- A tool's `structuredContent` has its keys in `--json`'s order, not the output
  schema's.
- A `ping` or list request whose id is that of a running tool call is answered
  as usual, and so is the call; the TypeScript version sends one reply for the
  two, sometimes an error. It also drops whatever arrives in the same write as
  a second tool call with a running call's id.
- A number given as the method is named as it was written (`1.50`, `1e21`), not
  as JavaScript prints it (`1.5`, `1e+21`).
