#!/usr/bin/env node
// Console build step (docs/04-agent-console.md §1, docs/07-app-spec.md §8).
// Reads ../.claude/agents/*.md (frontmatter + body) and lists ../knowledge/<name>/{docs,examples}.
// Writes two files that are bundled into the console Functions (never served as static files, D-016):
//   netlify/functions/_generated/agents.public.json  -> name, firstName, model, personality, knowledge... NO prompts
//   netlify/functions/_generated/agents.server.json  -> the same plus systemPrompt (server-only)
// Usage: node scripts/build-agents.mjs [--root <repo root>] [--out <dir>]
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PROMPT_BYTES = 60 * 1024; // spec §8: system prompt capped at 60 KB per agent

export const MODEL_ALIASES = {
  opus: 'claude-opus-5-5',
  inherit: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
};
export const ALLOWED_MODEL_IDS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const REVIEWERS = ['security-expert', 'qa-engineer']; // D-010: the only agents that get record_review

/** Map a frontmatter `model` value to an API model id. Unknown values fall back to the default (opus). */
export function resolveModel(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return MODEL_ALIASES.opus;
  if (MODEL_ALIASES[v]) return MODEL_ALIASES[v];
  if (ALLOWED_MODEL_IDS.includes(v)) return v;
  return MODEL_ALIASES.opus;
}

/** Display family for the badge (.badge--opus|--sonnet|--haiku). */
export function modelFamily(modelId) {
  return modelId.includes('haiku') ? 'haiku' : modelId.includes('sonnet') ? 'sonnet' : 'opus';
}

/** Split "---\n<yaml>\n---\n<body>". Throws on a file without frontmatter. */
export function splitFrontmatter(text) {
  const src = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src);
  if (!m) throw new Error('missing frontmatter');
  const data = parseYaml(m[1]) ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) throw new Error('frontmatter is not a map');
  return { data, body: m[2].trim() };
}

const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((s) => String(s).trim()).filter(Boolean);

/** "Ezra: Meticulous builder..." -> { firstName: "Ezra", text: "Meticulous builder..." } */
export function parsePersonality(p) {
  const s = String(p ?? '').trim();
  const m = /^([A-Z][A-Za-z'-]{0,30}):\s*(.+)$/s.exec(s);
  return m ? { firstName: m[1], text: m[2].trim() } : { firstName: null, text: s };
}

/** canPropose: the agent can write files (Write/Edit) per its tools / disallowedTools (spec §8). */
export function canWrite(fm) {
  const disallowed = list(fm.disallowedTools).map((t) => t.replace(/\(.*\)$/, ''));
  if (disallowed.includes('Write') && disallowed.includes('Edit')) return false;
  if (fm.tools === undefined) return true; // no tools field = inherits every tool except disallowed
  const tools = list(fm.tools).map((t) => t.replace(/\(.*\)$/, ''));
  return (tools.includes('Write') && !disallowed.includes('Write')) || (tools.includes('Edit') && !disallowed.includes('Edit'));
}

/** First "# " heading of a markdown file, or the first comment line of a code file. */
export function fileTitle(name, text) {
  const ext = extname(name).toLowerCase();
  const lines = text.replace(/\r\n/g, '\n').split('\n').slice(0, 40);
  if (ext === '.md') {
    const h = lines.find((l) => /^#\s+\S/.test(l));
    if (h) return h.replace(/^#\s+/, '').trim().slice(0, 160);
  } else {
    for (const l of lines) {
      const m = /^\s*(?:\/\/+|#(?!!)|--|\/\*+|\*)\s*(.+?)\s*(?:\*\/)?$/.exec(l);
      if (m && m[1] && !/^[-=*#\s]+$/.test(m[1])) return m[1].slice(0, 160);
    }
  }
  return name;
}

function listKnowledge(root, name) {
  const out = { docs: [], examples: [] };
  for (const kind of ['docs', 'examples']) {
    const dir = join(root, 'knowledge', name, kind);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).sort()) {
      if (file.startsWith('.')) continue;
      const full = join(dir, file);
      if (!statSync(full).isFile()) continue;
      out[kind].push({ file, title: fileTitle(file, readFileSync(full, 'utf8')) });
    }
  }
  return out;
}

function buildPrompt(root, body, skills) {
  let prompt = body;
  const included = [];
  const skipped = [];
  for (const skill of skills) {
    if (!/^[a-z0-9-]+$/.test(skill)) { skipped.push(skill); continue; }
    const file = join(root, '.claude', 'skills', skill, 'SKILL.md');
    if (!existsSync(file)) { skipped.push(skill); continue; }
    let skillBody;
    try { skillBody = splitFrontmatter(readFileSync(file, 'utf8')).body; } catch { skillBody = readFileSync(file, 'utf8'); }
    const block = `\n\n<skill name="${skill}">\n${skillBody}\n</skill>`;
    if (Buffer.byteLength(prompt + block, 'utf8') > MAX_PROMPT_BYTES) { skipped.push(skill); continue; }
    prompt += block;
    included.push(skill);
  }
  return { prompt, included, skipped };
}

export function buildAgents(root) {
  const dir = join(root, '.claude', 'agents');
  const files = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  const pub = [];
  const server = [];
  const warnings = [];
  for (const file of files) {
    const { data: fm, body } = splitFrontmatter(readFileSync(join(dir, file), 'utf8'));
    const name = String(fm.name ?? '').trim();
    if (!/^[a-z0-9-]{1,64}$/.test(name)) throw new Error(`${file}: invalid or missing name`);
    if (`${name}.md` !== file) warnings.push(`${file}: name "${name}" differs from file name`);
    if (!fm.description) throw new Error(`${file}: missing description`);
    const modelId = resolveModel(fm.model);
    const { firstName, text: personality } = parsePersonality(fm.personality);
    const effort = EFFORTS.includes(String(fm.effort)) ? String(fm.effort) : null;
    const skills = list(fm.skills);
    const { prompt, included, skipped } = buildPrompt(root, body, skills);
    if (skipped.length) warnings.push(`${name}: skills not added to the prompt (missing or over 60 KB): ${skipped.join(', ')}`);
    const entry = {
      name,
      firstName: firstName ?? name,
      description: String(fm.description).trim(),
      model: String(fm.model ?? 'inherit'),
      modelId,
      modelFamily: modelFamily(modelId),
      effort,
      personality,
      skills,
      knowledge: listKnowledge(root, name),
      canPropose: canWrite(fm),
      canReview: REVIEWERS.includes(name),
    };
    pub.push(entry);
    server.push({ ...entry, systemPrompt: prompt, promptSkills: included });
  }
  return { pub, server, warnings };
}

// ---- CLI ----
/** Write both files. The public file must never carry a prompt (checked here, so every caller gets it). */
export function writeAgents({ pub, server }, out) {
  if (JSON.stringify(pub).includes('"systemPrompt"')) throw new Error('public agent list contains a prompt');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'agents.public.json'), JSON.stringify(pub, null, 2) + '\n');
  writeFileSync(join(out, 'agents.server.json'), JSON.stringify(server) + '\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (flag, dflt) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : dflt; };
  const root = resolve(arg('--root', join(HERE, '..', '..')));
  const out = resolve(arg('--out', join(HERE, '..', 'netlify', 'functions', '_generated')));
  const built = buildAgents(root);
  writeAgents(built, out);
  for (const w of built.warnings) console.warn(`build-agents: warning: ${w}`);
  console.log(`build-agents: ${built.pub.length} agents -> ${out}`);
}
