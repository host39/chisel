#!/usr/bin/env bash
# Builds the two WebAssembly modules of the web app. Only encrypted accounts load them.
#
# - chisel-wasm goes to packages/wasm/pkg (git-ignored).
# - rsauth-vault-wasm goes into the installed @rsauth/vault package, which ships without its module.
#
# The wasm-bindgen CLI must match the version in Cargo.toml: `make tools` installs it.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"

vault="$(cd "apps/web/node_modules/@rsauth/vault" && pwd -P)"

# wasm-bindgen reads the target_features section that `strip = true` would remove.
CARGO_PROFILE_RELEASE_STRIP=false cargo build -q --locked --release \
  --target wasm32-unknown-unknown -p chisel-wasm -p rsauth-vault-wasm

out="${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release"
wasm-bindgen --target web --out-dir packages/wasm/pkg "$out/chisel_wasm.wasm"
wasm-bindgen --target web --out-dir "$vault/pkg" "$out/rsauth_vault_wasm.wasm"
