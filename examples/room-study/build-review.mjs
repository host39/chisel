// Give reviewers a single offline file without the labelled comparison pages.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const folder = import.meta.dirname;
const page = readFileSync(join(folder, "review.html"), "utf8");
const standalone = page.replace(/assets\/[a-z-]+\.(png|svg)/g, (name, extension) => {
  const mime = extension === "png" ? "image/png" : "image/svg+xml";
  return `data:${mime};base64,${readFileSync(join(folder, name)).toString("base64")}`;
});
if (standalone.includes("assets/")) throw new Error("Unresolved review asset");
writeFileSync(join(folder, "Chisel-review.html"), standalone, { flag: "wx" });
