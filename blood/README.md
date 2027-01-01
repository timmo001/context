# context in Blood

The `context` command line and MCP server: `git`, `stack`, `agent`, `mcp`,
`help` and `completions`.

It needs `blood` (pinned in `mise.toml`), Clang 16 or newer (18 on arm64) and
`git`. Pull requests are read with `gh api graphql`, only for remotes on
github.com; a run that needs no pull request never starts `gh`.

The file list of `stack` comes from the `git` command. Blood's `git` package was
tried and not kept: it never reads `core.excludesFile`, and it differed on split
and sparse indexes and on a target inside `.git`.

## Build and test

```bash
mise run build        # dist/context
mise run blood:check  # type-check and lint; Blood has no formatter
mise run blood:test
mise run test         # the Blood tests, then the built binary's
```

`package.blood` names no entry, so a `blood build` names `context.main`. The
version is in `version.blood`.

## Layout

- `main.blood`: the command line.
- `cli/`: the one description of the command line (`spec.blood`), which help,
  completions, argument parsing and the docs read.
- `lib/`: process running, text escaping and truncation, JSON, collation,
  colour, environment and paths.
- `git/`: `context git`.
- `stack/`: `context stack`.
- `agent/`: `agent tools` and `agent call`.
- `mcp/`: the MCP server over stdio. The protocol is written out here.
- `docs/`: the development entry point the docs generators run.

## Limits

`context git`:

- A GitHub lookup gives up after `CONTEXT_COMMAND_TIMEOUT_MS` (30 seconds).
- `--since` takes ISO and RFC 2822 dates, epoch timestamps and relative
  durations.

`context stack`:

- Sorting follows `localeCompare` for ASCII, accented Latin, common ligatures and
  punctuation, and fullwidth and mathematical letters. Other accented letters
  (Greek, Cyrillic, Latin beyond Extended-A), other symbols and other scripts
  are ordered by code point, which can differ from ICU.
- Blood's `toml` refuses a `pyproject.toml`, `Cargo.toml` or `Pipfile` nested
  more than 64 levels deep.
