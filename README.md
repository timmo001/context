# 🧭 Context

Standalone CLI and MCP server for deterministic repository context.

`context` gives humans and agents one command for branch, stack, and tool
context. It provides a CLI for direct use and an MCP server for harnesses that
prefer tools and resources.

Full setup, CLI reference, MCP usage, and integration docs are published at <https://context.timmo.dev>.

Agents can use [`context-cli`](skills/context-cli/SKILL.md) for shell commands or [`context-mcp`](skills/context-mcp/SKILL.md) for MCP tools. Install them from the repository or the docs site:

```sh
npx skills add timmo001/context
npx skills add https://context.timmo.dev
```

Stable releases use a semver version shared by the CLI and
`@timmo001/effect-context`. Create a blank GitHub draft tagged with it,
optionally generate its release notes, then publish it to build
Linux archives, deb and RPM packages, publish the library to npm and JSR, and
update `context-bin` in the AUR.
`context-git` continues to track relevant changes on `main`.
Download stable assets from the [GitHub releases page](https://github.com/timmo001/context/releases).

For local development, run `mise run install` and `mise run build`, then use
`dist/context`.
