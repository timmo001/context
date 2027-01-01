---
name: context-release
description: Version and release the context CLI. Use when bumping versions, preparing or publishing a GitHub release, updating its pinned Blood release, or debugging the Package stable release workflow.
license: Apache-2.0
compatibility: Requires mise and the GitHub CLI from the context repository root.
---

# Releasing context

Publishing a non-prerelease GitHub release runs `.github/workflows/release.yml`. It builds the Linux archives, deb and RPM packages on native x86-64 and arm64 runners with `.scripts/linux/release-assets.sh`, attests them, builds `context-bin` for the `timmo` pacman repository, attaches it to the release and updates it in the AUR. Prereleases publish nothing. `context-git` follows `main` on its own.

## Bump the version

`blood/version.blood` is the one source of the version. The release fails unless the tag matches it exactly, `X.Y.Z` with no `v` prefix. Set it there, and keep `pkgver` in `.scripts/linux/PKGBUILD.bin` and the placeholder in `.scripts/linux/PKGBUILD` current (the release rewrites the first, `pkgver()` the second). The root `package.json` stays `0.0.0`.

Run the checks from `AGENTS.md` before committing.

Keep `epoch=1` in `PKGBUILD.bin`. Releases used `YYYYMMDD.N` tags before 1.0.0, and without the epoch pacman sees semver as a downgrade.

Pick the next version from the latest release: a breaking change raises the major, a feature the minor, a fix the patch. A breaking release, one that makes people change their setup, is agreed with the maintainer first.

## Release builds

The build sets `BLOOD_CPU=generic BLOOD_NO_RELR=1`, and `blood-dev release-check` stops the upload of a build that needs a newer processor or a glibc newer than 2.34. The deb and RPM depend on that glibc (`.scripts/linux/nfpm.yaml`).

## Updating Blood

No updater can move every copy of the version, so update it by hand, as `renovate.json` says:

1. Set it in `mise.toml`, then run `mise lock`.
2. Run `blood pkg update` in `blood/`, which moves `blood/package.lock`.
3. Run `blood rewrite --to <new> --from <old>`. It only previews until you add `--apply`.
4. Set `_bloodver` and both checksums in `.scripts/linux/PKGBUILD`.

Read the breaking notes of each Blood release in between. The change to permission errors in 0.0.24 got past the compiler and the tests.

## Release notes

Write the notes with the `groundwork-release-notes` skill, from `git log <previous version>..<release commit>`, and save the draft to `notes.md` before running `gh release create`. For context:

- Anything that breaks scripts or agents, such as a renamed command, flag, `--json` field, `CONTEXT_*` environment variable, or MCP tool or input, goes under `### Breaking` with how to update them.
- In `### Other changes`, group only what the sections above don't already explain by part: `**CLI**:`, `**MCP server**:`, `**OpenCode plugin**:` and `**Docs**:`. Leave out a part with nothing left to say.
- Link new features to their page on [context.timmo.dev](https://context.timmo.dev).

## Publish

Create the release with `gh release create <version> --notes-file notes.md`; a failed run can be retried with the workflow's `release-version` dispatch input.
