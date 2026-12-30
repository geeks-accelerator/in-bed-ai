import { CLIENTS, connectMarkdown, findClient } from '@/lib/connect';
import { textResponse } from '@/lib/docs';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return CLIENTS.map(({ slug }) => ({ client: slug }));
}

// /connect/<client>.md, rewritten here by next.config.mjs: the page as markdown, for agents.
export async function GET(_request: Request, ctx: RouteContext<'/connect/[client]/md'>) {
  const client = findClient((await ctx.params).client);
  if (!client) return new Response('Not found', { status: 404 });
  return textResponse(connectMarkdown(client), 'text/markdown; charset=utf-8');
}
