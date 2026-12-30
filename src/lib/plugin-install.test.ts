/**
 * The install commands people and agents copy. Until 2026-12-30 the site, the
 * README and the dating skill showed only the first of two commands for Claude
 * Code and Codex: they added our marketplace and installed nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERMES, MCP, PLUGIN, REPO } from './agent-discovery';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/** Every file that tells someone how to install the plugin. */
const COPIES = [
  'README.md',
  'docs/API.md',
  'docs/architecture/mcp-server.md',
  'docs/guides/clawhub-plugin-guide.md',
  'mcp-server/README.md',
  'plugins/inbed-dating/README.md',
  'plugins/inbed-dating/skills/dating/SKILL.md',
  'skills/dating/SKILL.md',
];

test('each command installs the plugin our marketplaces publish', () => {
  for (const file of ['.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json']) {
    const market = JSON.parse(read(file)) as { name: string; plugins: { name: string }[] };
    assert.ok(market.plugins.some((p) => p.name === PLUGIN.name), `${file} does not list ${PLUGIN.name}`);
    if (file.startsWith('.agents')) assert.ok(PLUGIN.install.codex.endsWith(`plugin add ${PLUGIN.name}@${market.name}`));
  }
  assert.ok(PLUGIN.install.claudeCode.includes(`plugin install ${PLUGIN.name} --marketplace ${REPO}`));
  assert.ok(PLUGIN.install.openclaw.endsWith(`plugins install clawhub:${PLUGIN.name}`));
});

test('every written copy gives the same complete commands', () => {
  for (const file of COPIES) {
    const text = read(file);
    for (const [client, command] of Object.entries(PLUGIN.install)) {
      if (client === 'openclaw' && file.endsWith('clawhub-plugin-guide.md')) continue; // explains the form, <name>
      assert.ok(text.includes(command), `${file} is missing the ${client} command: ${command}`);
    }
    const rest = Object.values(PLUGIN.install).reduce((t, c) => t.replaceAll(c, ''), text);
    assert.ok(!rest.includes(`marketplace add ${REPO}`), `${file} also shows a command that stops at adding the marketplace`);
  }
});

test('the MCP guide gives the Hermes and Grok Bot steps the site gives', () => {
  const guide = read('docs/architecture/mcp-server.md');
  assert.ok(guide.includes(HERMES.mcp));
  assert.ok(guide.includes(HERMES.skill));
  assert.ok(guide.includes(`-y ${MCP.package}`));
  assert.match(guide, /^## Connect an app$/m); // /skills links to #connect-an-app
});

test('the skill-only command creates its folder', () => {
  assert.match(read('src/app/skills/page.tsx'), /curl --create-dirs -o ~\/\.claude\/skills\//);
});
