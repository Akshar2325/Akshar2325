#!/usr/bin/env node
/**
 * Refresh the profile's data-driven pieces.
 *
 * - Writes assets/year-progress.svg (a single slim bar)
 * - Updates the year progress and last-updated blocks in README.md
 *
 * Runs daily from .github/workflows/profile.yml. Uses only Node built-ins.
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readmePath = path.join(root, "README.md");
const assetsDir = path.join(root, "assets");

const MS_PER_DAY = 86_400_000;
const now = new Date();
const updatedAt = `${now.toISOString().slice(0, 16).replace("T", " ")} UTC`;

const year = now.getUTCFullYear();
const start = Date.UTC(year, 0, 1);
const end = Date.UTC(year + 1, 0, 1);
const total = end - start;
const elapsed = Math.min(Math.max(now.getTime() - start, 0), total);

const progress = elapsed / total;
const percent = Number((progress * 100).toFixed(2));
const day = Math.floor(elapsed / MS_PER_DAY) + 1;
const daysInYear = Math.round(total / MS_PER_DAY);
const filled = (1000 * progress).toFixed(2);

const segments = 50;
const filledSegments = Math.floor(progress * segments);
const segmentWidth = 1000 / segments;
const dots = Array.from({ length: segments }, (_, i) => {
  const x = i * segmentWidth;
  const isFilled = i < filledSegments;
  const fill = isFilled ? "#E8A33D" : "#1E2832";
  return `<rect x="${x}" y="0" width="${segmentWidth * 0.6}" height="8" rx="2" fill="${fill}"/>`;
}).join("");

const bar = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="8" viewBox="0 0 1000 8" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">${year} progress: ${percent}% elapsed</title>
  <desc id="desc">Day ${day} of ${daysInYear}.</desc>

  <rect width="1000" height="8" rx="4" fill="#0d1117"/>
  ${dots}
</svg>`;

const block = `<!-- YEAR_PROGRESS:START -->
<p><strong>${year}</strong> — ${percent}% elapsed · day ${day} of ${daysInYear}</p>

<p><img src="./assets/year-progress.svg" width="100%" alt="${year} progress bar at ${percent}%" /></p>
<!-- YEAR_PROGRESS:END -->`;

await mkdir(assetsDir, { recursive: true });
await writeFile(path.join(assetsDir, "year-progress.svg"), bar, "utf8");

const before = await readFile(readmePath, "utf8");
const after = before
  .replace(/<!-- YEAR_PROGRESS:START -->[\s\S]*?<!-- YEAR_PROGRESS:END -->/, block)
  .replace(
    /<!-- LAST_UPDATED:START -->[\s\S]*?<!-- LAST_UPDATED:END -->/,
    `<!-- LAST_UPDATED:START -->${updatedAt}<!-- LAST_UPDATED:END -->`,
  );

if (after !== before) {
  await writeFile(readmePath, after, "utf8");
}

console.log(`${year}: ${percent}% elapsed, day ${day}/${daysInYear}`);
console.log(`Updated ${updatedAt}.`);
