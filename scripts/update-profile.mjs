#!/usr/bin/env node
/**
 * Refresh the profile's data-driven pieces.
 *
 * - Writes assets/year-progress.svg
 * - Fetches public GitHub signals and writes assets/stats.svg + assets/languages.svg
 * - Updates the matching blocks in README.md
 *
 * Runs daily from .github/workflows/profile.yml. Uses only Node built-ins.
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USER = "Akshar2325";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readmePath = path.join(root, "README.md");
const assetsDir = path.join(root, "assets");

const MS_PER_DAY = 86_400_000;
const now = new Date();
const updatedAt = `${now.toISOString().slice(0, 16).replace("T", " ")} UTC`;

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const githubHeaders = {
  Accept: "application/vnd.github+json",
  "User-Agent": `${USER}-profile`,
  "X-GitHub-Api-Version": "2022-11-28",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

const escapeXml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character],
  );

const font = "JetBrains Mono, SFMono-Regular, Consolas, Liberation Mono, Menlo, monospace";

const github = async (endpoint) => {
  const response = await fetch(`https://api.github.com${endpoint}`, { headers: githubHeaders });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText} for ${endpoint}`);
  }
  return response.json();
};

const fmt = (number) => new Intl.NumberFormat("en-US").format(number);

function yearProgress() {
  const year = now.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const elapsed = Math.min(Math.max(now.getTime() - start, 0), end - start);
  const total = end - start;
  const progress = elapsed / total;
  const percent = progress * 100;
  const day = Math.floor(elapsed / MS_PER_DAY) + 1;
  const daysInYear = Math.round(total / MS_PER_DAY);

  const segments = 30;
  const filledSegments = Math.floor(progress * segments);
  const partialSegment = progress * segments - filledSegments;
  const cellWidth = (1088 - (segments - 1) * 5) / segments;

  const bars = Array.from({ length: segments }, (_, index) => {
    const x = 56 + index * (cellWidth + 5);
    const full = index < filledSegments;
    const partial = index === filledSegments && partialSegment > 0;
    const width = full ? cellWidth : partial ? cellWidth * partialSegment : cellWidth;
    const fill = full || partial ? "#E8A33D" : "#1A222C";
    const opacity = partial ? ' opacity="0.55"' : "";
    return `  <rect x="${x.toFixed(2)}" y="128" width="${width.toFixed(2)}" height="18" rx="2.5" fill="${fill}"${opacity}/>`;
  }).join("\n");

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="188" viewBox="0 0 1200 188" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">Year progress: ${percent.toFixed(2)}% of ${year} elapsed</title>
  <desc id="desc">Day ${day} of ${daysInYear}. Updated ${updatedAt}.</desc>

  <rect width="1200" height="188" rx="16" fill="#0B0F14"/>
  <rect x="0.5" y="0.5" width="1199" height="187" rx="15.5" stroke="#1E2832"/>

  <circle cx="56" cy="40" r="4" fill="#6EE7B7"/>
  <text x="70" y="44" fill="#6EE7B7" font-family="${font}" font-size="11" letter-spacing="2.4">YEAR PROGRESS / ${year}</text>
  <text x="1144" y="44" fill="#6B7684" font-family="${font}" font-size="10.5" text-anchor="end" letter-spacing="1.4">UTC · AUTO-COMMITTED</text>

  <text x="56" y="104" fill="#F4EFE6" font-family="${font}" font-size="46" font-weight="600" letter-spacing="-1.5">${percent.toFixed(2)}%</text>
  <text x="1144" y="104" fill="#C9D1D9" font-family="${font}" font-size="13" text-anchor="end">day ${day} / ${daysInYear}</text>

${bars}

  <text x="56" y="172" fill="#98A2B3" font-family="${font}" font-size="11.5">${year}-01-01 → ${year}-12-31</text>
  <text x="1144" y="172" fill="#6B7684" font-family="${font}" font-size="11.5" text-anchor="end">updated ${updatedAt}</text>
</svg>
`;

  const block = `<!-- YEAR_PROGRESS:START -->
<p align="center">
  <img src="./assets/year-progress.svg" alt="Year progress: ${percent.toFixed(2)}% of ${year} elapsed (day ${day} of ${daysInYear})" width="100%" />
</p>
<!-- YEAR_PROGRESS:END -->`;

  return { svg, block, summary: `${year}: ${percent.toFixed(2)}% elapsed, day ${day}/${daysInYear}` };
}

async function loadRepos() {
  const repos = [];
  for (let page = 1; page <= 3; page += 1) {
    const batch = await github(`/users/${USER}/repos?per_page=100&page=${page}&type=owner&sort=updated`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    repos.push(...batch);
  }
  return repos;
}

async function searchCount(query) {
  const result = await github(`/search/commits?q=${encodeURIComponent(query)}&per_page=1`);
  return result.total_count ?? 0;
}

async function pullRequestCount() {
  const result = await github(
    `/search/issues?q=${encodeURIComponent(`author:${USER} type:pr`)}&per_page=1`,
  );
  return result.total_count ?? 0;
}

async function githubSignals() {
  const [user, repos, commits, pullRequests] = await Promise.all([
    github(`/users/${USER}`),
    loadRepos(),
    searchCount(`author:${USER}`),
    pullRequestCount(),
  ]);

  const originalRepos = repos.filter((repo) => !repo.fork);
  const stars = originalRepos.reduce((total, repo) => total + repo.stargazers_count, 0);

  const cutoff = now.getTime() - 730 * MS_PER_DAY;
  const activeRepos = originalRepos.filter(
    (repo) => new Date(repo.pushed_at).getTime() >= cutoff && repo.language,
  );

  const languageCounts = new Map();
  for (const repo of activeRepos) {
    languageCounts.set(repo.language, (languageCounts.get(repo.language) || 0) + 1);
  }

  const languageTotal = activeRepos.length;
  const languages = [...languageCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name, count]) => ({
      name,
      count,
      percent: languageTotal === 0 ? 0 : (count / languageTotal) * 100,
    }));

  const stats = [
    { value: user.public_repos, label: "public repositories" },
    { value: commits, label: "public commits" },
    { value: pullRequests, label: "pull requests" },
    { value: stars, label: "stars earned" },
  ];

  return { stats, languages, activeRepos: languageTotal, publicRepos: user.public_repos };
}

function statsSvg({ stats }) {
  const statsMarkup = stats
    .map((stat, index) => {
      const x = 56 + index * 272;
      return `  <rect x="${x}" y="88" width="22" height="2" fill="#E8A33D"/>
  <text x="${x}" y="132" fill="#F4EFE6" font-family="${font}" font-size="40" font-weight="600" letter-spacing="-1">${fmt(stat.value)}</text>
  <text x="${x}" y="156" fill="#98A2B3" font-family="${font}" font-size="11.5">${stat.label}</text>`;
    })
    .join("\n");

  const separators = [304, 576, 848]
    .map((x) => `  <line x1="${x}" y1="88" x2="${x}" y2="146" stroke="#1E2832"/>`)
    .join("\n");

  const description = stats.map((stat) => `${fmt(stat.value)} ${stat.label}`).join(", ");

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="180" viewBox="0 0 1200 180" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">Public GitHub signals</title>
  <desc id="desc">${escapeXml(description)}. Updated ${updatedAt}.</desc>

  <rect width="1200" height="180" rx="16" fill="#0B0F14"/>
  <rect x="0.5" y="0.5" width="1199" height="179" rx="15.5" stroke="#1E2832"/>

  <circle cx="56" cy="40" r="4" fill="#6EE7B7"/>
  <text x="70" y="44" fill="#6EE7B7" font-family="${font}" font-size="11" letter-spacing="2.4">PUBLIC SIGNALS / GITHUB</text>
  <text x="1144" y="44" fill="#6B7684" font-family="${font}" font-size="10.5" text-anchor="end">updated ${updatedAt}</text>
  <line x1="56" y1="68" x2="1144" y2="68" stroke="#1E2832"/>

${statsMarkup}
${separators}
</svg>
`;
}

function languagesSvg({ languages, activeRepos }) {
  const colors = ["#E8A33D", "#A8B3C2", "#6B7684", "#3A4553", "#2A3540"];
  const rowCount = Math.max(languages.length, 1);
  const height = 96 + rowCount * 32 + 30;

  const rows = languages
    .map((language, index) => {
      const y = 96 + index * 32;
      const width = Math.max((language.percent / 100) * 780, 2);
      return `  <text x="56" y="${y}" fill="${index === 0 ? "#F4EFE6" : "#C9D1D9"}" font-family="${font}" font-size="12">${escapeXml(language.name)}</text>
  <rect x="260" y="${y - 8}" width="780" height="8" rx="2" fill="#1A222C"/>
  <rect x="260" y="${y - 8}" width="${width.toFixed(2)}" height="8" rx="2" fill="${colors[index]}"/>
  <text x="1144" y="${y}" fill="#98A2B3" font-family="${font}" font-size="11.5" text-anchor="end">${language.percent.toFixed(1)}%</text>`;
    })
    .join("\n");

  const grid = [25, 50, 75]
    .map(
      (tick) =>
        `  <line x1="${260 + (780 * tick) / 100}" y1="82" x2="${260 + (780 * tick) / 100}" y2="${height - 38}" stroke="#161D26"/>`,
    )
    .join("\n");

  const description =
    languages.length > 0
      ? languages.map((language) => `${language.name} ${language.percent.toFixed(1)} percent`).join(", ")
      : "No active public repositories";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" viewBox="0 0 1200 ${height}" fill="none" role="img" aria-labelledby="title desc">
  <title id="title">Active language mix</title>
  <desc id="desc">${escapeXml(description)} across ${activeRepos} active public repositories. Updated ${updatedAt}.</desc>

  <rect width="1200" height="${height}" rx="16" fill="#0B0F14"/>
  <rect x="0.5" y="0.5" width="1199" height="${height - 1}" rx="15.5" stroke="#1E2832"/>

  <circle cx="56" cy="40" r="4" fill="#6EE7B7"/>
  <text x="70" y="44" fill="#6EE7B7" font-family="${font}" font-size="11" letter-spacing="2.4">ACTIVE LANGUAGE MIX</text>
  <text x="1144" y="44" fill="#6B7684" font-family="${font}" font-size="10.5" text-anchor="end">last 24 months · by primary language</text>
  <line x1="56" y1="68" x2="1144" y2="68" stroke="#1E2832"/>
${grid}

${rows}

  <text x="56" y="${height - 18}" fill="#6B7684" font-family="${font}" font-size="10.5">${activeRepos} active public repositories</text>
  <text x="1144" y="${height - 18}" fill="#6B7684" font-family="${font}" font-size="10.5" text-anchor="end">updated ${updatedAt}</text>
</svg>
`;
}

function statsBlock(stats) {
  const description = stats.map((stat) => `${fmt(stat.value)} ${stat.label}`).join(", ");
  return `<!-- STATS:START -->
<p align="center">
  <img width="100%" src="./assets/stats.svg" alt="${escapeXml(`Public GitHub signals: ${description}`)}" />
</p>
<!-- STATS:END -->`;
}

function languagesBlock(languages, activeRepos) {
  const description =
    languages.length > 0
      ? languages.map((language) => `${language.name} ${language.percent.toFixed(1)}%`).join(", ")
      : "No active public repositories";
  return `<!-- LANGUAGES:START -->
<p align="center">
  <img width="100%" src="./assets/languages.svg" alt="${escapeXml(`Active language mix across ${activeRepos} public repositories: ${description}`)}" />
</p>
<!-- LANGUAGES:END -->`;
}

await mkdir(assetsDir, { recursive: true });

const progress = yearProgress();
await writeFile(path.join(assetsDir, "year-progress.svg"), progress.svg, "utf8");

let signals = null;
try {
  signals = await githubSignals();
  await writeFile(path.join(assetsDir, "stats.svg"), statsSvg(signals), "utf8");
  await writeFile(path.join(assetsDir, "languages.svg"), languagesSvg(signals), "utf8");
} catch (error) {
  console.warn(`Signals refresh skipped: ${error.message}`);
}

const before = await readFile(readmePath, "utf8");
let after = before
  .replace(/<!-- YEAR_PROGRESS:START -->[\s\S]*?<!-- YEAR_PROGRESS:END -->/, progress.block)
  .replace(
    /<!-- LAST_UPDATED:START -->[\s\S]*?<!-- LAST_UPDATED:END -->/,
    `<!-- LAST_UPDATED:START -->${updatedAt}<!-- LAST_UPDATED:END -->`,
  );

if (signals) {
  after = after
    .replace(/<!-- STATS:START -->[\s\S]*?<!-- STATS:END -->/, statsBlock(signals.stats))
    .replace(
      /<!-- LANGUAGES:START -->[\s\S]*?<!-- LANGUAGES:END -->/,
      languagesBlock(signals.languages, signals.activeRepos),
    );
}

if (after !== before) {
  await writeFile(readmePath, after, "utf8");
}

console.log(progress.summary);
if (signals) {
  console.log(
    `Signals: ${signals.stats.map((stat) => `${stat.label} ${fmt(stat.value)}`).join(", ")}. ` +
      `Languages: ${signals.languages.map((language) => `${language.name} ${language.percent.toFixed(1)}%`).join(", ")}.`,
  );
}
console.log(`Updated ${updatedAt}.`);
