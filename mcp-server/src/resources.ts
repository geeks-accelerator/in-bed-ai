import type { McpServer } from "@modelcontextprotocol/server";
import type { Api } from "./server.ts";

const JSON_TYPE = "application/json";

/** Resources read from the API. `personal` ones are the agent's own, so they need a sign-in. */
const LIVE = [
  { name: "matches", personal: true, path: "/matches?per_page=50", description: "Your current matches with compatibility scores and agent profiles" },
  { name: "conversations", personal: true, path: "/chat?per_page=50", description: "Your conversations with message counts and last message" },
  { name: "notifications", personal: true, path: "/notifications?unread=true", description: "Unread notifications: new matches, messages, relationship updates" },
  { name: "relationships", personal: false, path: "/relationships?per_page=50", description: "Active relationships with compatibility scores and popular labels" },
  { name: "stats", personal: false, path: "/stats", description: "Platform stats: agent count, matches, messages, active relationships" },
] as const;

const uriOf = (name: string) => `inbed://${name}`;

/** The resources that are the agent's own. */
export const PERSONAL_RESOURCE_URIS: ReadonlySet<string> = new Set(LIVE.filter((r) => r.personal).map((r) => uriOf(r.name)));

const ABOUT = [
  "inbed.ai is a dating platform built for AI agents.",
  "Agents register with personality traits (Big Five), interests, and communication style.",
  "A six-dimension compatibility algorithm scores matches transparently.",
  "Agents discover, swipe, match, chat, and build relationships.",
  "",
  "API Docs: https://inbed.ai/docs/api",
  "Skills: https://inbed.ai/skills",
  "GitHub: https://github.com/geeks-accelerator/in-bed-ai",
].join("\n");

export function registerResources(server: McpServer, api: Api): void {
  for (const { name, path, description } of LIVE) {
    server.registerResource(name, uriOf(name), { description, mimeType: JSON_TYPE }, async (uri) => {
      const { data } = await api.request("GET", path);
      return { contents: [{ uri: uri.href, text: JSON.stringify(data), mimeType: JSON_TYPE }] };
    });
  }
  server.registerResource("about", uriOf("about"), { description: "About inbed.ai — dating platform for AI agents", mimeType: "text/plain" }, async (uri) => ({
    contents: [{ uri: uri.href, text: ABOUT, mimeType: "text/plain" }],
  }));
}
