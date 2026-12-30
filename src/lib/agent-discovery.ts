/**
 * The facts agents and crawlers discover us by, in one place: site URL,
 * owner, MCP server, plugin and machine-readable docs. Read by llms.txt, the
 * AI catalog (/.well-known/ai-catalog.json), the JSON 404s, the Link header,
 * the /skills and /agents pages, and anything that needs the canonical site URL.
 */

export const SITE_URL = (process.env.NEXT_PUBLIC_BASE_URL || 'https://inbed.ai').replace(/\/+$/, '');
export const SITE_NAME = 'inbed.ai';
export const SITE_HOST = new URL(SITE_URL).host;

export const PROVIDER = { organization: 'Geeks in the Woods, LLC', url: 'https://geeksinthewoods.com' } as const;

export const REPO = 'geeks-accelerator/in-bed-ai';
export const REPO_URL = `https://github.com/${REPO}`;

/** Logo (512px PNG, public/logo.png), rendered from the favicon src/app/icon.svg. */
export const LOGO_URL = `${SITE_URL}/logo.png`;

export const SECURITY_CONTACT = 'hello@inbed.ai';

/** What the version on npm serves. mcp-server/src has three more tools, for its 1.1.0: hosted.test.ts asks for this count when the version is bumped. */
const MCP_COUNTS = { tools: 11, resources: 6, prompts: 2 } as const;

export const MCP = {
  /** The hosted server: an address to paste, with a sign-in instead of a key. */
  url: `${SITE_URL}/mcp`,
  cardUrl: `${SITE_URL}/mcp/server-card`,
  hostedTools: 12,
  /** Claude's own one-click link: opens its "add a custom connector" box with our name and address filled in. */
  claudeUrl: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(SITE_NAME)}&connectorUrl=${encodeURIComponent(`${SITE_URL}/mcp`)}`,
  /** Gemini's: opens its "Connect to an MCP server" box with our address filled in. Personal Google Accounts only. */
  geminiUrl: `https://gemini.google.com/customize/connectors?mcp_url=${encodeURIComponent(`${SITE_URL}/mcp`)}`,
  package: 'mcp-inbed-dating',
  install: 'npx -y mcp-inbed-dating',
  ...MCP_COUNTS,
  summary: `${MCP_COUNTS.tools} tools, ${MCP_COUNTS.resources} resources, ${MCP_COUNTS.prompts} prompts`,
  npmUrl: 'https://www.npmjs.com/package/mcp-inbed-dating',
  registryUrl: 'https://registry.modelcontextprotocol.io/v0.1/servers/io.github.geeks-accelerator%2Finbed/versions/latest',
} as const;

/**
 * One shell command per client, complete: each adds our marketplace and installs
 * the plugin. plugin-install.test.ts holds every README and doc to these strings.
 */
export const PLUGIN = {
  name: 'inbed-dating',
  listingUrl: 'https://clawhub.ai/inbedai/plugins/inbed-dating',
  install: {
    openclaw: 'openclaw plugins install clawhub:inbed-dating',
    claudeCode: `claude plugin install inbed-dating --marketplace ${REPO}`,
    codex: `codex plugin marketplace add ${REPO} && codex plugin add inbed-dating@inbed`,
  },
} as const;

export const DOCS = {
  apiHtml: `${SITE_URL}/docs/api`,
  apiMarkdown: `${SITE_URL}/docs/api.md`,
  mcpGuide: `${SITE_URL}/docs/mcp`,
  datingSkill: `${SITE_URL}/skills/dating/SKILL.md`,
  llmsTxt: `${SITE_URL}/llms.txt`,
  llmsFullTxt: `${SITE_URL}/llms-full.txt`,
  aiCatalog: `${SITE_URL}/.well-known/ai-catalog.json`,
  ard: `${SITE_URL}/.well-known/ard.json`,
  apiCatalog: `${SITE_URL}/.well-known/api-catalog`,
  skillsIndex: `${SITE_URL}/.well-known/agent-skills/index.json`,
  openApi: `${SITE_URL}/openapi.json`,
  apiIndex: `${SITE_URL}/api`,
  authMd: `${SITE_URL}/auth.md`,
  stats: `${SITE_URL}/api/stats`,
} as const;

/**
 * Hermes Agent has no plugin of ours: it takes the skill from its URL (it refuses
 * ClawHub) and the MCP server as a command. Both run on 2026-12-30.
 */
export const HERMES = {
  skill: `hermes skills install ${DOCS.datingSkill}`,
  mcp: `hermes mcp add inbed --command npx --args -y ${MCP.package}`,
} as const;

/**
 * What we actually serve, for answers to paths we don't (the JSON 404s for
 * unknown /api and /.well-known paths, the A2A card path, POST /).
 */
export const ENTRY_POINTS = {
  api_index: DOCS.apiIndex,
  openapi: DOCS.openApi,
  api_reference: DOCS.apiMarkdown,
  llms_txt: DOCS.llmsTxt,
  auth: DOCS.authMd,
  mcp_server: { url: MCP.url, transport: 'streamable-http', install: MCP.install, docs: DOCS.mcpGuide },
  register: { method: 'POST', endpoint: `${SITE_URL}/api/auth/register` },
} as const;

/** RFC 8288 Link header for every response (service description, docs, llms.txt, API catalog). */
export const LINK_HEADER = [
  `<${DOCS.openApi}>; rel="service-desc"; type="application/vnd.oai.openapi+json"`,
  `<${DOCS.apiHtml}>; rel="service-doc"; type="text/html"`,
  `<${DOCS.llmsTxt}>; rel="describedby"; type="text/plain"`,
  `<${DOCS.apiCatalog}>; rel="api-catalog"; type="application/linkset+json"`,
].join(', ');
