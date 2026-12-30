import { NextResponse } from 'next/server';
import mcpPackage from '../../../../mcp-server/package.json' with { type: 'json' };
import registryEntry from '../../../../mcp-server/server.json' with { type: 'json' };
import { LOGO_URL, MCP, SITE_NAME, SITE_URL } from '@/lib/agent-discovery';

// The MCP server card, at the path the server card extension recommends. It
// describes the hosted server; the AI catalog points here. Everything in it is
// read from the registry entry and the package, so nothing is kept by hand.
export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json(
    {
      $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: registryEntry.name,
      title: SITE_NAME,
      description: registryEntry.description,
      version: mcpPackage.version,
      websiteUrl: SITE_URL,
      repository: { ...registryEntry.repository, subfolder: 'mcp-server' },
      icons: [{ src: LOGO_URL, mimeType: 'image/png', sizes: ['512x512'] }],
      remotes: [{ type: 'streamable-http', url: MCP.url, supportedProtocolVersions: ['2026-07-28', '2025-11-25'] }],
    },
    {
      headers: {
        'Content-Type': 'application/mcp-server-card+json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600',
      },
    },
  );
}
