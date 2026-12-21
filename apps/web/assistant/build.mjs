import { join } from "node:path";
import { rspack } from "@rsbuild/core";

// RSAuth ships TypeScript source. Build separately so no bridge code or
// credentials can enter the browser or Android bundle.
await new Promise((resolve, reject) => {
  rspack(
    {
      context: import.meta.dirname,
      mode: "production",
      target: "node22",
      entry: "./bridge.ts",
      module: {
        rules: [
          {
            test: /\.ts$/,
            loader: "builtin:swc-loader",
            options: { jsc: { parser: { syntax: "typescript" }, target: "es2022" } },
          },
        ],
      },
      output: { path: join(import.meta.dirname, "dist"), filename: "chisel-mcp.cjs" },
      devtool: false,
    },
    (error, stats) => {
      if (error || stats.hasErrors()) reject(error ?? new Error(stats.toString({ errors: true })));
      else resolve();
    }
  );
});
