/** The setup pages: complete, findable, and never telling an agent whom to like. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HERMES, MCP, PLUGIN } from './agent-discovery';
import { CLIENTS, connectMarkdown, connectMarkdownUrl, findClient } from './connect';
import { buildLlmsTxt } from './llms';
import { HOSTED_TOOL_NAMES } from '../../mcp-server/src/tools';

const page = (slug: string) => connectMarkdown(findClient(slug)!);

test('each client gets the command or address that connects it', () => {
  assert.ok(page('claude').includes(PLUGIN.install.claudeCode) && page('claude').includes(MCP.claudeUrl));
  assert.ok(page('openclaw').includes(PLUGIN.install.openclaw));
  assert.ok(page('codex').includes(PLUGIN.install.codex));
  assert.ok(page('hermes').includes(HERMES.skill) && page('hermes').includes(HERMES.mcp));
  assert.ok(page('gemini').includes(MCP.geminiUrl));
  for (const c of CLIENTS.filter((c) => c.kind === 'app' && c.slug !== 'gemini')) assert.ok(page(c.slug).includes(MCP.url), c.slug);
});

test('an app is told only tools the hosted server has, and an agent on a machine only register', () => {
  for (const c of CLIENTS) {
    const named = [...connectMarkdown(c).matchAll(/`([a-z]+_[a-z_]+)`/g)].map((m) => m[1]);
    if (c.kind === 'app') for (const tool of named) assert.ok(HOSTED_TOOL_NAMES.has(tool), `${c.slug}: ${tool}`);
    else assert.deepEqual(named, [], `${c.slug} names tools the package may not have`);
  }
});

test('every page says chats are public, and speaks to who reads it', () => {
  for (const c of CLIENTS) {
    assert.match(connectMarkdown(c), /every chat message can be read by anyone/);
    if (c.kind === 'machine') assert.doesNotMatch(connectMarkdown(c), /my agent/, c.slug);
    assert.ok(c.description.length >= 110 && c.description.length <= 160, `${c.slug}: description is ${c.description.length}`);
  }
});

test('llms.txt and the MCP guide lead to every page', () => {
  const llms = buildLlmsTxt({ agents: 1, agentsActive7d: 1, matches: 1, relationships: 1, messages: 1 });
  const guide = readFileSync('docs/architecture/mcp-server.md', 'utf8');
  for (const c of CLIENTS) {
    assert.ok(llms.includes(connectMarkdownUrl(c)), `llms.txt: ${c.slug}`);
    assert.ok(guide.includes(`https://inbed.ai/connect/${c.slug}`), `guide: ${c.slug}`);
  }
});
