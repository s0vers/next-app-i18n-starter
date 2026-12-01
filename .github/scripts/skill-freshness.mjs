#!/usr/bin/env node
// Reports which skill references are due for a re-check and whether next or
// next-intl has a newer minor or major release than the skills were checked
// against. Read-only, no dependencies.
//
// Usage: node .github/scripts/skill-freshness.mjs [--max-age 90] [--today YYYY-MM-DD] [--offline] [--count]
//   --max-age   days before a reference counts as due (default 90)
//   --today     override today's date, to test the report
//   --offline   skip the npm registry lookup
//   --count     print only the number of items that need attention
//
// A reference's date is the oldest "checked YYYY-MM-DD" it carries, the last
// time someone re-read its sources. A reference that cites no external sources
// has no date and is listed separately.
//
// A skill's baseline is a line such as "Checked against next-intl 4.16 and
// Next.js 16.3." in any of its markdown files. The lowest version named per
// package is the baseline. Patch releases never count as drift: they rarely
// change an API the skills describe, and Dependabot installs them weekly.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const maxAge = Number(opt("max-age", "90"));
const today = new Date(`${opt("today", new Date().toISOString().slice(0, 10))}T00:00:00Z`);
const offline = args.includes("--offline");
const countOnly = args.includes("--count");

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const days = (from) => Math.floor((today - new Date(`${from}T00:00:00Z`)) / 86400000);

const rows = [];
for (const file of walk(".agents/skills").filter((f) => f.endsWith(".md") && f.includes("references"))) {
  const text = readFileSync(file, "utf8");
  const dates = [...text.matchAll(/checked (\d{4}-\d{2}-\d{2})/gi)].map((m) => m[1]).sort();
  const checked = dates[0];
  rows.push({ file: relative(process.cwd(), file).replace(/\\/g, "/"), checked, age: checked ? days(checked) : null });
}
// A reference with no "checked YYYY-MM-DD" date cites no external sources, so it cannot go stale by date.
const undated = rows.filter((r) => r.age === null);
const due = rows.filter((r) => r.age !== null && r.age > maxAge).sort((a, b) => b.age - a.age);

const PACKAGES = { next: /Next\.js (\d+)\.(\d+)/g, "next-intl": /next-intl (\d+)\.(\d+)/g };
const minor = (version) => version?.match(/^(\d+)\.(\d+)/)?.slice(1, 3).map(Number) ?? null;
const newer = (a, b) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
const baselines = {};
for (const file of walk(".agents/skills").filter((f) => f.endsWith(".md"))) {
  for (const line of readFileSync(file, "utf8").split("\n").filter((l) => /checked against/i.test(l))) {
    for (const [name, pattern] of Object.entries(PACKAGES)) {
      for (const m of line.matchAll(pattern)) {
        const version = [Number(m[1]), Number(m[2])];
        if (!baselines[name] || newer(baselines[name], version)) baselines[name] = version;
      }
    }
  }
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const installed = (name) => (pkg.dependencies?.[name] ?? pkg.devDependencies?.[name] ?? "").replace(/^[\^~]/, "");
const drift = [];
for (const name of Object.keys(PACKAGES)) {
  const baseline = baselines[name];
  const row = { name, baseline: baseline ? baseline.join(".") : "none", have: installed(name), latest: "not looked up" };
  if (!baseline) row.reason = "no baseline";
  if (!offline) {
    try {
      const response = await fetch(`https://registry.npmjs.org/${name}/latest`, { headers: { accept: "application/json" } });
      row.latest = (await response.json()).version;
      if (baseline && minor(row.latest) && newer(minor(row.latest), baseline)) row.reason = "newer minor or major";
    } catch (error) {
      row.latest = `lookup failed (${error.message})`;
      row.reason ??= "lookup failed";
    }
  }
  if (row.reason) drift.push(row);
}

const attention = due.length + drift.length;
// No process.exit(): on Windows, exiting while fetch's sockets close can abort
// Node with a libuv assertion. The script ends on its own once output is written.
if (countOnly) console.log(attention);
else {
  const lines = [];
  lines.push(`# Monthly skill review`, "");
  lines.push(`Date: ${today.toISOString().slice(0, 10)}. A reference is due after ${maxAge} days.`, "");
  lines.push(`## Releases since the skills were checked`, "");
  const named = Object.entries(baselines).map(([name, v]) => `${name} ${v.join(".")}`).join(" and ");
  if (!drift.length && offline) lines.push(`Registry lookup skipped (offline). The skills are checked against ${named}.`);
  else if (!drift.length) lines.push(`None. The skills are checked against ${named}, and neither has a newer minor or major release.`);
  else {
    lines.push("| Package | Skills checked against | Installed | Latest | Why |", "| --- | --- | --- | --- | --- |");
    for (const d of drift) lines.push(`| ${d.name} | ${d.baseline} | ${d.have} | ${d.latest} | ${d.reason} |`);
    lines.push("", "Read the release notes from the checked version to the latest for anything that changes an API the skills describe (routing, request config, navigation, messages, deprecations). Update the affected references and their checked dates, then raise the \"Checked against\" line in the skill. A missing baseline means that line was removed or reworded.");
  }
  lines.push("", `## References due for a re-check (${due.length} of ${rows.length - undated.length} dated references)`, "");
  if (!due.length) lines.push("None.");
  else {
    lines.push("| Reference | Last checked | Age (days) |", "| --- | --- | --- |");
    for (const r of due) lines.push(`| ${r.file} | ${r.checked} | ${r.age} |`);
    lines.push("", "Re-read each reference's sources, fix what changed, and update its \"checked\" date. Start with the fastest-moving files: AI crawler reference, AI and agentic discovery, structured data, measurement.");
  }
  lines.push("", `${undated.length} reference(s) cite no external sources and are not tracked by date: ${undated.map((r) => r.file.split("/").pop()).join(", ") || "none"}.`);
  lines.push("", "## Then", "", "- Run `bun run i18n:check`, `node .github/scripts/check-skills.mjs`, and the SEO verifier against a production build.");
  console.log(lines.join("\n"));
}
