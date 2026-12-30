import { NextResponse } from 'next/server';
import { publicOrigin, resourceMetadata } from '@/lib/auth/oauth';

// Protected Resource Metadata (RFC 9728) for the hosted MCP server. /mcp's 401
// points here. There is none for the REST API: it takes API keys, not tokens.

export const dynamic = 'force-dynamic';

export function GET(request: Request): NextResponse {
  return NextResponse.json(resourceMetadata(publicOrigin(request.headers)), {
    headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' },
  });
}
