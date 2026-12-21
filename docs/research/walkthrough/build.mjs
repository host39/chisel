import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
const root = resolve(process.argv[2] ?? join(here, "../../.."));
const web = join(root, "apps/web");
const requireWeb = createRequire(join(web, "package.json"));
const { rspack } = await import(pathToFileURL(requireWeb.resolve("@rsbuild/core")).href);
const output = join(here, "dist");
await mkdir(output, { recursive: true });
await new Promise((accept, reject) => {
  rspack(
    {
      mode: "production",
      context: here,
      entry: join(here, "walk.js"),
      resolve: { alias: { "@study": here }, modules: [join(web, "node_modules")] },
      output: { path: output, filename: "walk.js" },
      devtool: false,
    },
    (error, stats) => {
      if (error || stats.hasErrors()) reject(error ?? new Error(stats.toString({ errors: true })));
      else accept();
    }
  );
});

const text = (name) => readFile(join(here, name), "utf8");
const packages = join(web, "node_modules");
const resources = ["@fontsource/instrument-serif", "@fontsource-variable/work-sans", "three"];
const licenses = await Promise.all(
  resources.map((name) => readFile(join(packages, name, "LICENSE"), "utf8"))
);
async function font(name, source, weight) {
  const data = await readFile(join(packages, source));
  return `@font-face{font-family:"${name}";font-weight:${weight};src:url(data:font/woff2;base64,${data.toString("base64")}) format("woff2")}`;
}
const styles = [
  await font(
    "Instrument Serif",
    `${resources[0]}/files/instrument-serif-latin-400-normal.woff2`,
    "400"
  ),
  await font("Work Sans", `${resources[1]}/files/work-sans-latin-wght-normal.woff2`, "100 900"),
  await text("study.css"),
].join("\n");
const code = await text("dist/walk.js");
const html = (await text("shell.html"))
  .replace("/* styles */", () => styles)
  .replace("/* bundle */", () => code.replaceAll("</script", "<\\/script"))
  .replace(
    "<!-- licenses -->",
    () => `<!--\n${licenses.join("\n\n").replaceAll("--", "- -")}\n-->`
  );
await writeFile(join(output, "chisel-walkthrough.html"), html);
