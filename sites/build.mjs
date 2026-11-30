import { mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root));
const files = {
  "/static/app.css": ["text/css; charset=utf-8", "web/static/app.css"],
  "/static/app.js": ["text/javascript; charset=utf-8", "web/static/app.js"],
  "/static/fonts/manrope-latin.woff2": ["font/woff2", "web/static/fonts/manrope-latin.woff2"],
  "/static/manifest.webmanifest": ["application/manifest+json", "web/static/manifest.webmanifest"],
  "/static/icons/icon.svg": ["image/svg+xml", "web/static/icons/icon.svg"],
  "/static/icons/apple-touch-icon.png": ["image/png", "web/static/icons/apple-touch-icon.png"],
  "/static/icons/icon-192.png": ["image/png", "web/static/icons/icon-192.png"],
  "/static/icons/icon-512.png": ["image/png", "web/static/icons/icon-512.png"],
  "/sw.js": ["text/javascript; charset=utf-8", "sites/sw.js"],
};
const assets = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([path, [type, source]]) =>
  [path, [type, (await read(source)).toString("base64")]]
)));
assets["/favicon.svg"] = assets["/static/icons/icon.svg"];

const views = (await read("sites/views.mjs")).toString().replace("export const views", "const views");
const worker = (await read("sites/worker.mjs")).toString().replace('import { views } from "./views.mjs";', "")
  .replace("export async function handleRequest", "async function handleRequest");
const output = new URL("dist/server/", root);
await mkdir(output, { recursive: true });
await writeFile(new URL("index.js", output), `const assets = ${JSON.stringify(assets)};\n${views}\n${worker}\nexport default { fetch: (request, env) => handleRequest(request, env, assets) };\n`);
