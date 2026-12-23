# context in Blood

An experimental port of `context git` and `context stack` to Blood. The
TypeScript version is the reference and the one that's installed; this one should
print the same bytes for text, `--plain` and `--json`, with the same stderr and
exit codes. No other command is ported.

It needs `blood` (0.0.19) on `PATH` and `git`. Pull requests are read with
`gh api graphql`; a run that needs no pull request never starts `gh`.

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
```

`blood:compare` builds both versions, then runs each in every mode, including
coloured text through `script`, and prints the first differing bytes.

## Layout

- `main.blood`: the command line.
- `cli/`: argument parsing.
- `lib/`: what other commands will share: process running, text escaping and
  truncation, JSON, collation, colour, environment and paths.
- `git/`: the port of `packages/effect-context/src/git/`.
- `stack/`: the port of `packages/effect-context/src/stack/context/`.

## Where it can differ

`context git`:

- A remote URL with a password that doesn't parse, or isn't HTTP or SSH, is
  printed without it. The TypeScript version prints some of these unchanged.
- A failed GitHub lookup says why in `gh`'s words, and a reply of an unexpected
  shape doesn't name the field.
- A GitHub lookup gives up after `CONTEXT_COMMAND_TIMEOUT_MS` (30 seconds); the
  TypeScript version's GitHub requests have no timeout.
- The four `CONTEXT_GITHUB_*` variables are not read. They have no effect on
  `context git` in the TypeScript version either: it reads pull requests without
  retries or a rate-limit check.
- `--since` takes ISO and RFC 2822 dates. Some other strings that JavaScript's
  `Date.parse` guesses at, such as `March 5 2026`, are refused.
- `user:password@host/path`, with the scheme left off, is not looked up on
  GitHub. The TypeScript version puts the password in its search.
- A host written with lookalike characters, such as fullwidth letters, is
  printed as punycode; the TypeScript version maps them to ASCII.
- A `git` command that runs out of time or output is killed outright. The
  TypeScript version asks it to stop first (`SIGTERM`), so it can remove its
  lock files.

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
