#!/bin/bash
# Builds the watch app for every target device and runs the Run No Evil tests
# in the simulator. Runs inside the ghcr.io/matco/connectiq-tester image (see
# garmin/README.md) with garmin/ as the working directory. CI calls it from
# the "Garmin watch app" job; it also works on a developer machine that has
# the SDK, the device files and Xvfb.
#
# Usage: ci/build-and-test.sh <developer key (.der)> [test device]
set -uo pipefail

key="${1:?usage: $0 <developer key .der> [test device]}"
test_device="${2:-fenix7}"
devices_dir="${CIQ_DEVICES_DIR:-$HOME/.Garmin/ConnectIQ/Devices}"

# The target devices are read from the manifest, so the list lives in one place.
mapfile -t devices < <(sed -n 's/.*<iq:product id="\([^"]*\)".*/\1/p' manifest.xml)
if [[ ${#devices[@]} -eq 0 ]]; then
  echo "::error::No <iq:product> found in manifest.xml"
  exit 1
fi

echo "Connect IQ SDK: $(monkeyc --version 2>&1 | head -1)"
echo "Venu devices in this SDK image: $(ls "$devices_dir" | grep '^venu' | tr '\n' ' ')"

mkdir -p bin
failed=()
for device in "${devices[@]}"; do
  echo "::group::Build $device"
  if [[ ! -d "$devices_dir/$device" ]]; then
    echo "::error::Device id '$device' from manifest.xml is not in the SDK's device files"
    failed+=("$device")
  elif ! monkeyc -f monkey.jungle -d "$device" -o "bin/$device.prg" -y "$key" -l 3 -w; then
    echo "::error::Build failed for $device"
    failed+=("$device")
  fi
  echo "::endgroup::"
  if [[ " ${failed[*]} " == *" $device "* ]]; then
    echo "Build $device: FAILED"
  else
    echo "Build $device: OK"
  fi
done

if [[ ${#failed[@]} -gt 0 ]]; then
  echo "::error::Build failed for: ${failed[*]}"
  exit 1
fi

echo "::group::Build unit tests ($test_device)"
if ! monkeyc -f monkey.jungle -d "$test_device" -o bin/test.prg -y "$key" -l 3 -w -t; then
  echo "::error::Building the unit tests failed"
  exit 1
fi
echo "::endgroup::"

# The simulator needs a display; give it a virtual one.
export DISPLAY=:99
Xvfb "$DISPLAY" -screen 0 1280x1024x24 > /dev/null 2>&1 &
xvfb_pid=$!
simulator > /tmp/simulator.log 2>&1 &
simulator_pid=$!
trap 'kill "$simulator_pid" "$xvfb_pid" 2> /dev/null' EXIT

# monkeydo exits non-zero even when the tests pass, so the result is read from
# its output: the last line starts with PASSED or FAILED. Retry while the
# simulator is still starting up.
result_file=/tmp/test-result.txt
for attempt in 1 2 3 4 5 6; do
  sleep 5
  monkeydo bin/test.prg "$test_device" -t > "$result_file" 2>&1
  if grep -qE '^(PASSED|FAILED|ERROR)' "$result_file"; then
    break
  fi
  echo "Simulator not ready (attempt $attempt), retrying..."
done

echo "Unit tests on $test_device:"
cat "$result_file"
result="$(grep -E '^(PASSED|FAILED|ERROR)' "$result_file" | tail -1)"
if [[ "$result" == PASSED* ]]; then
  exit 0
fi
echo "::error::Unit tests did not pass"
echo "Simulator log:"
cat /tmp/simulator.log
exit 1
