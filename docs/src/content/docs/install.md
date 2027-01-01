---
title: Install
description: Install context from the AUR or build it locally with mise.
---

## Arch Linux

Install the stable binary package with an AUR helper:

```bash
yay -S context-bin
```

Install `context-git` instead to track relevant changes on `main`:

```bash
yay -S context-git
```

Both packages install the `context` binary plus Bash, Fish, and Zsh completions.

Stable releases use semver. Create a blank GitHub draft tagged with the
version, optionally generate its release notes, then publish it to build Linux
archives, deb and RPM packages, and update `context-bin`.

## Runtime Requirements

Release binaries run on Linux with glibc 2.34 or newer, such as Ubuntu 22.04,
Debian 12 or Red Hat 9. `context` uses these external commands:

- `git` is required for Git and stack context.
- `gh` is optional. It adds GitHub pull request context when available; missing
  `gh`, a missing pull request, or a network error does not fail the command.

## Release Assets

Download stable archives, deb packages, and RPM packages from the
[GitHub releases page](https://github.com/timmo001/context/releases). Archives
contain the standalone `context` executable. Deb, RPM, and AUR packages also
install Bash, Fish, and Zsh completions.

Install a downloaded deb or RPM package with your system package manager:

```bash
sudo apt install ./context_VERSION_ARCH.deb
sudo dnf install ./context-VERSION-1.ARCH.rpm
```

## Build Locally

`context` is written in [Blood](https://github.com/anomalyco/blood). Building it
needs Clang 16 or newer (18 on arm64); mise installs the pinned Blood release.

```bash
mise install
mise run build
```

Building `context-git` on x86-64 also needs a processor with AVX2, because
Blood's compiler does. The built program doesn't.

The compiled binary is written to `dist/context`. Run it directly or put it somewhere on your `PATH`:

```bash
./dist/context --help
```
