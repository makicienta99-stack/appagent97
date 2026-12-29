// The Functions import netlify/functions/_generated/agents.*.json (gitignored), so build them first.
import { buildAgents, writeAgents } from '../scripts/build-agents.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export default function setup() {
  const consoleDir = join(dirname(fileURLToPath(import.meta.url)), '..');
  writeAgents(buildAgents(join(consoleDir, '..')), join(consoleDir, 'netlify', 'functions', '_generated'));
}
