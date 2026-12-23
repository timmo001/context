# context agents

This repo contains the standalone `context` CLI and MCP server.

## Stack

- CLI and MCP server: [Blood](https://github.com/anomalyco/blood), pinned in `mise.toml`, under `blood/`.
- OpenCode plugin and docs site: TypeScript on Bun, with Effect v4.
- Docs: Blume with `@timmo001/docs-kit` under `docs/`.
- Task runner: mise.

## Rules

- Keep the CLI's code under `blood/`; `blood/README.md` describes its layout.
- Keep CLI metadata in `blood/cli/spec.blood` and MCP metadata in `blood/mcp/data.blood`; help and the generated docs read them.
- The version is set only in `blood/version.blood`; the root `package.json` stays `0.0.0`.
- Keep portable Context skills under `skills/`, with separate `context-cli` and `context-mcp` workflows. The docs site publishes `skills/` at `/.well-known/agent-skills/`. Skills for working on this repository stay in `.agents/skills/`. Keep other harness-specific integrations in their owning repositories.
- `opencode-plugin/` is the Context OpenCode plugin, loaded from this repository. It registers the `context` Code Mode namespace from `context agent tools --json` (`blood/agent/manifest.blood`) and runs each tool with `context agent call` in the session's directory, so a new tool there needs no plugin change. It has its own `bun.lock` because it pins OpenCode's `@opencode/plugin` and Effect versions; `mise run typecheck` installs and checks it.
- Regenerate generated docs with `mise run docs:gen` after changing CLI or MCP metadata.
- Do not hand-edit generated docs pages.

## Skill Ownership And Updates

- This repository owns `skills/context-cli/SKILL.md`, `skills/context-mcp/SKILL.md` and `.agents/skills/context-release/SKILL.md`. Follow `context-release` for versions and releases.
- `timmo001/skills` imports only `context-cli` as an unchanged snapshot. Edit the source here, not the imported or installed copy. `context-mcp` remains available from this repository for explicit MCP use.
- Update order: `context` source -> `skills` import -> skills `main` -> `dot update`.
- After an authorised source commit and push, run `./dist/skill-maintenance import context-cli --apply` in the skills checkout. Review and validate the imported snapshot and its `imports.json` revision before committing and pushing skills.
- Then run `dot update`, which fetches the latest skills `main` and installs the new snapshot. Each commit or push still requires user authorisation.

## Background Dev Servers

- Start the docs dev server with `mise run serve:docs`, which runs it through Pitchfork in the background and restarts it if it exits or stops responding. Do not run `mise run docs:dev` or `astro dev` in the foreground from an agent.
- Use `mise run serve:docs:status`, `mise run serve:docs:logs`, `mise run serve:docs:restart` and `mise run serve:docs:stop` to manage it.
- The daemon is configured in `pitchfork.toml`. It serves `http://127.0.0.1:7890/`, or the next free port, and is always at `https://docs.context.localhost` through the Pitchfork proxy.
- Test through that HTTPS address, in the browser, with curl and anywhere else. Never add the proxy's own port, such as `:8443`, even if Pitchfork prints one: that means the 443 redirect is missing (it's lost on reboot), so run `pitchfork proxy doctor`, then `pitchfork proxy setup -y` to restore it. Use the `127.0.0.1` port only when the proxy isn't running.

## Validation

Run these after source changes. Regenerate first, because the generators rewrite docs that `format:check` and the docs build read:

```bash
mise run docs:gen
mise run check ::: test ::: build ::: docs:build
```
