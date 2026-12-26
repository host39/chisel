#!/usr/bin/env bash
# Build the on-device Copilot module and verify its tools before packaging it.
set -euo pipefail

output="$(realpath -m "${1:?Usage: scripts/copilot-plugin.sh OUTPUT}")"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mkdir -p "$output"
# The RSAuth binding helper pulls in the native generator, which is not available in a
# sandbox. OPAQUE and the vault both use the SDK's random import (device.rs).
export CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS='--cfg getrandom_backend="unsupported"'
cargo build --locked --release --target wasm32-unknown-unknown -p chisel-copilot
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/chisel_copilot.wasm" "$output/chisel.wasm"
node apps/copilot/package.mjs "$output"

# CI has already built the RSAuth client with make wasm.
if [[ "${2:-}" == --test ]]; then
  CHISEL_PLUGIN="$output/chisel.wasm" node --test apps/copilot/plugin.test.mjs
fi
