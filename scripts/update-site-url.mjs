#!/usr/bin/env node
// Updates the single site URL across config.js, index.html, ar/index.html,
// robots.txt, sitemap.xml, and llms.txt.
// Usage:
//   node scripts/update-site-url.mjs https://your-project.vercel.app
//   node scripts/update-site-url.mjs https://thobealmeeza.qa
//   node scripts/update-site-url.mjs          (syncs files to siteUrl in config.js)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const configPath = path.join(root, "config.js");
const configText = fs.readFileSync(configPath, "utf8");
const match = configText.match(/siteUrl:\s*"([^"]+)"/);

if (!match) {
  console.error("Could not find siteUrl in config.js");
  process.exit(1);
}

const currentUrl = match[1].replace(/\/+$/, "");
const rawArg = (process.argv[2] || currentUrl).trim().replace(/\/+$/, "");

if (!/^https:\/\/[^/\s]+$/.test(rawArg)) {
  console.error("Please provide a valid HTTPS origin URL, e.g. https://thobealmeeza.qa");
  process.exit(1);
}

const targets = [
  "config.js",
  "index.html",
  "ar/index.html",
  "robots.txt",
  "sitemap.xml",
  "llms.txt",
];

const escapedCurrent = currentUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const existingRe = new RegExp(escapedCurrent, "g");
const fallbackRe = /https:\/\/REPLACE-WITH-VERCEL-URL\.vercel\.app/g;

for (const rel of targets) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) continue;
  const before = fs.readFileSync(full, "utf8");
  const after = before.replace(existingRe, rawArg).replace(fallbackRe, rawArg);
  if (after !== before) {
    fs.writeFileSync(full, after, "utf8");
    console.log(`Updated ${rel} -> ${rawArg}`);
  } else {
    console.log(`Unchanged ${rel}`);
  }
}
