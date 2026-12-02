#!/usr/bin/env node
// Runs the trigger evals in .agents/skills/*/evals/evals.json against the local
// Claude Code CLI and reports, per skill, which prompts loaded the skill.
// A should_trigger prompt passes when Claude loads the skill. A
// should_not_trigger prompt passes when it does not. No dependencies.
//
// Usage: node .github/scripts/run-skill-evals.mjs [--skill name] [--concurrency 3]
//          [--timeout 120] [--model sonnet] [--limit 3] [--json results.json]
//   --skill        run one skill (repeatable); default every skill
//   --concurrency  parallel claude processes (default 3)
//   --timeout      seconds before a run counts as "did not load" (default 120)
//   --model        passed to claude --model; default is your CLI default
//   --limit        at most N prompts of each kind per skill, for a quick pass
//   --json         also write every result to this file
//
// Needs the `claude` CLI signed in. Each prompt is one real model session, so a
// full run of all skills is about 130 sessions and counts against your plan.
//
// How a run works: the tracked files of the working tree (uncommitted skill
// edits included, .env and docs/ never) are copied to a temp folder, and each
// skill is also copied to .claude/skills so Claude Code discovers it. Claude
// runs in plan mode, so it cannot edit anything, with project settings only and
// no MCP servers. Installed plugins still load, which is realistic competition.
// A skill counts as loaded when Claude calls the Skill tool for it or reads its
// SKILL.md, because AGENTS.md tells assistants to read the file directly.

import { spawn, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const many = (name) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] ? [args[i + 1]] : []));

const skillsDir = ".agents/skills";
const only = many("skill");
const concurrency = Number(opt("concurrency", "3"));
const timeoutMs = Number(opt("timeout", "120")) * 1000;
const model = opt("model", null);
const limit = Number(opt("limit", "0")) || Infinity;
const jsonOut = opt("json", null);

const skills = readdirSync(skillsDir).filter(
  (d) => existsSync(join(skillsDir, d, "evals/evals.json")) && (!only.length || only.includes(d)),
);
if (!skills.length) {
  console.error(`No skill with evals/evals.json matches ${only.join(", ") || skillsDir}`);
  process.exitCode = 2;
} else {
  await main();
}

async function main() {
  const work = mkdtempSync(join(tmpdir(), "skill-evals-"));
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter((f) => f && !f.startsWith("docs/") && !/(^|\/)\.env/.test(f) && existsSync(f));
  for (const f of files) {
    mkdirSync(join(work, dirname(f)), { recursive: true });
    cpSync(f, join(work, f));
  }
  for (const s of readdirSync(skillsDir)) {
    if (existsSync(join(skillsDir, s, "SKILL.md"))) cpSync(join(skillsDir, s), join(work, ".claude/skills", s), { recursive: true });
  }

  const jobs = [];
  for (const skill of skills) {
    const evals = JSON.parse(readFileSync(join(skillsDir, skill, "evals/evals.json"), "utf8"));
    for (const prompt of (evals.should_trigger ?? []).slice(0, limit)) jobs.push({ skill, expect: true, prompt });
    for (const prompt of (evals.should_not_trigger ?? []).slice(0, limit)) jobs.push({ skill, expect: false, prompt });
  }
  console.error(`Running ${jobs.length} prompts for ${skills.length} skill(s), ${concurrency} at a time, in ${work}`);

  let next = 0;
  let done = 0;
  let signedOut = false;
  const worker = async () => {
    while (next < jobs.length && !signedOut) {
      const job = jobs[next++];
      Object.assign(job, await run(job, work));
      // Stop at once instead of failing every remaining prompt the same way.
      if (/authenticat|log ?in/i.test(job.error ?? "")) signedOut = true;
      job.pass = job.error ? false : job.loaded === job.expect;
      console.error(`[${++done}/${jobs.length}] ${job.pass ? "pass" : "FAIL"} ${job.skill} ${job.expect ? "+" : "-"} ${job.prompt.slice(0, 70)}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  // Windows can hold the folder briefly after a killed process exits.
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  } catch {
    console.error(`Could not remove ${work}; delete it by hand.`);
  }

  const lines = ["# Skill trigger evals", "", "| Skill | Should trigger | Should not trigger |", "| --- | --- | --- |"];
  for (const skill of skills) {
    const mine = jobs.filter((j) => j.skill === skill);
    const score = (expect) => {
      const set = mine.filter((j) => j.expect === expect);
      return `${set.filter((j) => j.pass).length}/${set.filter((j) => j.pass !== undefined).length}`;
    };
    lines.push(`| ${skill} | ${score(true)} | ${score(false)} |`);
  }
  if (signedOut) lines.unshift("The claude CLI is not signed in. Run `claude` in a terminal, sign in with /login, then run this again.", "");
  const failures = jobs.filter((j) => j.pass === false);
  lines.push("", failures.length ? "## Failures" : "No failures.");
  for (const j of failures) {
    const why = j.error ?? (j.expect ? `did not load it${j.timedOut ? " (timed out)" : ""}; loaded ${j.others.join(", ") || "nothing"}` : `loaded it via ${j.via}`);
    lines.push(`- ${j.skill}, ${j.expect ? "should trigger" : "should not trigger"}: "${j.prompt}" (${why})`);
  }
  console.log(lines.join("\n"));
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(jobs, null, 2));
  process.exitCode = failures.length ? 1 : 0;
}

function run({ skill, prompt }, cwd) {
  const flags = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "plan", "--setting-sources", "project", "--strict-mcp-config", "--no-session-persistence"];
  if (model) flags.push("--model", model);
  return new Promise((resolve) => {
    const child = spawn("claude", flags, { cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const result = { loaded: false, via: null, others: [], tools: [], timedOut: false };
    let buffer = "";
    let stderr = "";
    let finished = false;
    // Settle the result now, but resolve only once the process has exited, so
    // its hold on the temp folder is released before the next run or cleanup.
    const finish = (extra = {}) => {
      if (finished) return;
      finished = true;
      Object.assign(result, extra);
      clearTimeout(timer);
      if (child.exitCode === null) child.kill();
    };
    const timer = setTimeout(() => finish({ timedOut: true }), timeoutMs);
    const target = new RegExp(`(^|[/\\\\])${skill}[/\\\\]SKILL\\.md$`);
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        // A failed sign-in still ends in a "success" result, with no model output.
        if (event.type === "result") {
          if (!event.usage?.output_tokens) return finish({ error: `no model output: ${result.lastText || event.subtype}` });
          return finish();
        }
        for (const block of event.message?.content ?? []) {
          if (block.type === "text") result.lastText = block.text.trim().slice(0, 200);
          if (block.type !== "tool_use") continue;
          result.tools.push(block.name);
          const name = block.name === "Skill" ? String(block.input?.skill ?? "").split(":").pop() : null;
          const read = block.name === "Read" ? String(block.input?.file_path ?? "") : "";
          if (name === skill || target.test(read)) {
            result.loaded = true;
            result.via = name ? "Skill tool" : "Read of SKILL.md";
            return finish();
          }
          if (name) result.others.push(name);
          else if (/[/\\]SKILL\.md$/.test(read)) result.others.push(read.split(/[/\\]/).at(-2));
        }
      }
    });
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => {
      finish({ error: `could not start claude (${error.message})` });
      resolve(result);
    });
    child.on("close", (code) => {
      if (!finished && code !== 0) finish({ error: `claude exited ${code}: ${stderr.trim().slice(0, 200)}` });
      else finish();
      resolve(result);
    });
    child.stdin.end(prompt);
  });
}
