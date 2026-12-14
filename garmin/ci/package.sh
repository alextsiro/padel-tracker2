#!/bin/bash
# Builds the Connect IQ store package (.iq): a release build (no debug
# information, no unit tests) for every device in manifest.xml, signed with
# the given developer key. Runs inside the ghcr.io/matco/connectiq-tester
# image with garmin/ as the working directory (see docs/GARMIN.md), or on a
# developer machine with the SDK and the device files.
#
# The store accepts updates only when they are signed with the same key as
# the first upload, so pass the owner's permanent key here, never a
# throwaway one, for a package that is meant for the store. The key is only
# read; keep it outside the repository.
#
# Usage: ci/package.sh <developer key (.der)> [output file]
set -euo pipefail

key="${1:?usage: $0 <developer key .der> [output file]}"
out="${2:-bin/PadelTracker.iq}"

if [[ ! -f "$key" ]]; then
  echo "::error::Developer key not found: $key"
  exit 1
fi

echo "Connect IQ SDK: $(monkeyc --version 2>&1 | head -1)"
echo "Devices: $(sed -n 's/.*<iq:product id="\([^"]*\)".*/\1/p' manifest.xml | tr '\n' ' ')"

mkdir -p "$(dirname "$out")"
rm -f "$out"
# -e: package for the store, -r: release (strip debug information),
# -w: show warnings, -l 3: strict type check, as in ci/build-and-test.sh.
monkeyc -f monkey.jungle -e -r -w -l 3 -o "$out" -y "$key"

if [[ ! -s "$out" ]]; then
  echo "::error::monkeyc did not write $out"
  exit 1
fi
echo "Package: $out ($(wc -c < "$out") bytes)"
