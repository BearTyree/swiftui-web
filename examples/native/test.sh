#!/bin/sh
set -eu
cd "$(dirname "$0")"
# The standalone Apple toolchain can omit TestingMacros during a fresh SwiftPM build.
plugins="$(dirname "$(xcrun --find swiftc)")/../lib/swift/host/plugins/testing"
if [ -f "$plugins/libTestingMacros.dylib" ]; then
  exec swift test -Xswiftc -plugin-path -Xswiftc "$plugins" "$@"
fi
exec swift test "$@"
