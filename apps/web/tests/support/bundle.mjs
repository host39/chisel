import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { rspack } from "@rsbuild/core";

const root = join(import.meta.dirname, "../..");

/** The encryption code of the web app with its WebAssembly module loaded (`make wasm`). */
export async function loadEncryption() {
  const out = await mkdtemp(join(tmpdir(), "chisel-encryption-"));
  try {
    await new Promise((resolve, reject) => {
      rspack(
        {
          context: import.meta.dirname,
          mode: "development",
          target: "node22",
          entry: "./encryption.ts",
          devtool: false,
          plugins: [new rspack.DefinePlugin({ "import.meta.env": { DEV: true } })],
          experiments: { outputModule: true },
          resolve: { extensions: [".ts", ".js"], alias: { "@web": join(root, "src") } },
          module: {
            parser: { javascript: { dynamicImportMode: "eager" } },
            rules: [
              {
                test: /\.ts$/,
                loader: "builtin:swc-loader",
                options: { jsc: { parser: { syntax: "typescript" }, target: "es2022" } },
              },
            ],
          },
          output: { path: out, filename: "encryption.mjs", library: { type: "module" } },
        },
        (error, stats) => {
          if (error || stats.hasErrors())
            reject(error ?? new Error(stats.toString({ errors: true })));
          else resolve();
        }
      );
    });
    globalThis.window ??= Object.assign(new EventTarget(), {
      location: new URL("http://web.test"),
      crypto: globalThis.crypto,
    });
    const web = await import(pathToFileURL(join(out, "encryption.mjs")).href);
    await web.loadVault(
      readFile(join(root, "node_modules/@rsauth/vault/pkg/rsauth_vault_wasm_bg.wasm"))
    );
    const rules = await readFile(join(root, "node_modules/@chisel/wasm/pkg/chisel_wasm_bg.wasm"));
    globalThis.fetch = async () =>
      new Response(rules, { headers: { "Content-Type": "application/wasm" } });
    await web.loadRules();
    return web;
  } finally {
    await rm(out, { recursive: true });
  }
}
