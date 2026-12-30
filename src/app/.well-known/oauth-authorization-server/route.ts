import { NextResponse } from 'next/server';
import { publicOrigin, serverMetadata } from '@/lib/auth/oauth';

// Authorization Server Metadata (RFC 8414) for our own sign-in (src/lib/auth/oauth.ts).

export const dynamic = 'force-dynamic';

export function GET(request: Request): NextResponse {
  return NextResponse.json(serverMetadata(publicOrigin(request.headers)), {
    headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' },
  });
}
