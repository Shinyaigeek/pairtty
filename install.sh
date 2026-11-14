#!/bin/sh
# Installs the pairtty binary for this OS and CPU from GitHub Releases.
# Usage: curl -fsSL https://raw.githubusercontent.com/Shinyaigeek/pairtty/main/install.sh | sh
# PAIRTTY_VERSION=v0.1.0 pins a release (default: latest).
# PAIRTTY_INSTALL_DIR changes where it goes (default: ~/.local/bin).
# PAIRTTY_BASE_URL replaces the release download URL, for a mirror or a local file:// directory.
set -eu

repo="Shinyaigeek/pairtty"
version="${PAIRTTY_VERSION:-latest}"
dir="${PAIRTTY_INSTALL_DIR:-$HOME/.local/bin}"

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) echo "pairtty: no build for $(uname -s); build from source: https://github.com/$repo#from-source" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) echo "pairtty: no build for $(uname -m); build from source: https://github.com/$repo#from-source" >&2; exit 1 ;;
esac

asset="pairtty-$os-$arch"
if [ "$version" = latest ]; then
  url="${PAIRTTY_BASE_URL:-https://github.com/$repo/releases/latest/download}/$asset"
else
  url="${PAIRTTY_BASE_URL:-https://github.com/$repo/releases/download/$version}/$asset"
fi

mkdir -p "$dir"
tmp="$dir/.pairtty.$$"
trap 'rm -f "$tmp"' EXIT
echo "downloading $url"
curl -fL --progress-bar -o "$tmp" "$url"
chmod +x "$tmp"
mv -f "$tmp" "$dir/pairtty"
echo "installed $dir/pairtty"

case ":$PATH:" in
  *":$dir:"*) ;;
  *) echo "add $dir to PATH, for example: echo 'export PATH=\"$dir:\$PATH\"' >> ~/.profile" ;;
esac
