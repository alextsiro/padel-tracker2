#!/bin/bash
# Builds the Garmin watch app for every device in garmin/manifest.xml and runs
# the Run No Evil unit tests in the simulator, locally, the same way as the
# "Garmin watch app" job in .github/workflows/ci.yml. Run it with
# `npm run test:garmin`. Needs Docker; starts dockerd when no daemon answers.
#
# Exits 0 only when every build succeeds and the tests end with PASSED.
#
# Environment:
#   CIQ_TEST_DEVICE      device the unit tests run on (default fenix7, as in CI)
#   DOCKERD_WAIT_SECONDS how long to wait for a dockerd it started (default 60)
set -euo pipefail

# Connect IQ SDK 9.3.0 with device files, fonts and the simulator
# (matco/connectiq-tester v2.11.0), pinned by digest. It must equal CIQ_IMAGE
# in the "Garmin watch app" job of .github/workflows/ci.yml;
# tests/scripts/garmin-test.test.ts checks that. See garmin/README.md.
CIQ_IMAGE=ghcr.io/matco/connectiq-tester@sha256:802009faf9d65f4c321c059038272e027a79b120cf932abbb00856ae7cc4204f

test_device="${CIQ_TEST_DEVICE:-fenix7}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
garmin_dir="$root/garmin"

if ! command -v docker > /dev/null 2>&1; then
  echo "garmin-test: docker is not installed" >&2
  exit 1
fi

# Start a daemon when none answers (the sprint environment has Docker but does
# not start it).
if ! docker info > /dev/null 2>&1; then
  if ! command -v dockerd > /dev/null 2>&1; then
    echo "garmin-test: no Docker daemon answers and dockerd is not installed" >&2
    exit 1
  fi
  log="${TMPDIR:-/tmp}/dockerd.log"
  echo "Starting dockerd (log: $log)..."
  (nohup dockerd > "$log" 2>&1 &)
  wait_seconds="${DOCKERD_WAIT_SECONDS:-60}"
  for ((i = 0; i < wait_seconds; i++)); do
    if docker info > /dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  if ! docker info > /dev/null 2>&1; then
    echo "garmin-test: dockerd did not answer within ${wait_seconds}s; see $log" >&2
    exit 1
  fi
fi

# A throwaway developer key, outside the repository, deleted on exit. Real
# signing for the store is done by the owner with their own key.
keydir="$(mktemp -d "${TMPDIR:-/tmp}/ciq-key.XXXXXX")"
cleanup() {
  rm -rf "$keydir"
  # The container runs as root, so give garmin/bin (git-ignored build output)
  # back to the user who ran the script.
  if [[ -d "$garmin_dir/bin" && "$(id -u)" != 0 ]]; then
    docker run --rm -v "$garmin_dir:/app" --entrypoint /bin/chown "$CIQ_IMAGE" \
      -R "$(id -u):$(id -g)" /app/bin > /dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
openssl genrsa -out "$keydir/key.pem" 4096 2> /dev/null
openssl pkcs8 -topk8 -inform PEM -outform DER -nocrypt \
  -in "$keydir/key.pem" -out "$keydir/key.der"
rm "$keydir/key.pem"
chmod 644 "$keydir/key.der"

# Pull the pinned image; an image already present by digest is enough offline.
if ! docker pull "$CIQ_IMAGE"; then
  if ! docker image inspect "$CIQ_IMAGE" > /dev/null 2>&1; then
    echo "garmin-test: could not pull $CIQ_IMAGE" >&2
    exit 1
  fi
  echo "Pull failed; using the copy of $CIQ_IMAGE already present."
fi

# Same command as the CI job. build-and-test.sh exits non-zero when a build
# fails or the tests do not end with PASSED; set -e passes that on.
docker run --rm \
  -v "$garmin_dir:/app" \
  -v "$keydir:/key:ro" \
  -w /app \
  --entrypoint /bin/bash \
  "$CIQ_IMAGE" ci/build-and-test.sh /key/key.der "$test_device"
