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

Stable releases use semver. Create a blank GitHub draft tagged with the
version, optionally generate its release notes, then publish it to build Linux
archives, deb and RPM packages, and update `context-bin` in the AUR.
`context-git` continues to track relevant changes on `main`.
Download stable assets from the [GitHub releases page](https://github.com/timmo001/context/releases).
They need Linux with glibc 2.34 or newer, such as Ubuntu 22.04, Debian 12 or
Red Hat 9.

`context` is written in [Blood](https://github.com/anomalyco/blood), in
[`blood/`](blood/README.md). For local development, run `mise install` and
`mise run build` (which needs Clang 16 or newer, or 18 on arm64), then use `dist/context`.

The `@timmo001/effect-context` library is no longer developed.
