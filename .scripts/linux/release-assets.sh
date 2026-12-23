#!/usr/bin/env bash
# Build one architecture's release files into dist/release/assets, on a machine
# of that architecture. Needs blood, blood-dev and nfpm (or NFPM=<path>).
set -euo pipefail

architecture="${1:?architecture required: x86_64 or aarch64}"
version="${2:?release version required}"
nfpm="$(command -v "${NFPM:-nfpm}")"
nfpm="$(realpath "$nfpm")"

case "$architecture" in
x86_64)
  target=linux-x86_64-baseline
  package_arch=amd64
  ;;
aarch64)
  target=linux-arm64
  package_arch=arm64
  ;;
*)
  echo "Unknown architecture: $architecture" >&2
  exit 1
  ;;
esac

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
root=dist/release/root
assets=dist/release/assets
completions=dist/release/completions

rm -rf dist/release
mkdir -p "$root" "$assets" "$completions"

# A generic CPU and no DT_RELR, so the build starts on older processors and glibc.
(
  cd blood
  blood pkg fetch
  BLOOD_CPU=generic BLOOD_NO_RELR=1 BLOOD_OBJ_CACHE=0 \
    blood build context.main -o "../$root/context" --release
)
chmod 0755 "$root/context"
blood-dev release-check --target "$target" "$root/context"

"$root/context" help
"$root/context" stack --json
"$root/context" completions bash >"$completions/context.bash"
"$root/context" completions fish >"$completions/context.fish"
"$root/context" completions zsh >"$completions/_context"

tar --create --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner \
  --directory="$root" context |
  gzip --no-name >"$assets/context-$version-linux-$architecture.tar.gz"

export ARCH="$package_arch" VERSION="$version"
"$nfpm" package --config .scripts/linux/nfpm.yaml --packager deb \
  --target "$assets/context_${version}_$package_arch.deb"
"$nfpm" package --config .scripts/linux/nfpm.yaml --packager rpm \
  --target "$assets/context-$version-1.$architecture.rpm"
