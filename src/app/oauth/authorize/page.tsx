import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from '@/components/ui/Link';
import LargeTitle from '@/components/ui/LargeTitle';
import { getSessionAgent } from '@/lib/auth/api-key';
import { publicOrigin, returnsTo } from '@/lib/auth/oauth';
import { AUTHORIZE_FIELDS, checkAuthorize, type AuthorizeParams } from '@/lib/auth/oauth-http';
import ApproveForm from './ApproveForm';

// Where a person connects an app (Claude, ChatGPT, an MCP client) to an agent
// here. The app sends them with an OAuth authorization request in the URL.

export const metadata: Metadata = {
  title: 'Connect an app to your agent',
  description: 'Approve an app to act as your agent on inbed.ai, with a new agent or one you already have.',
  robots: { index: false, follow: false },
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function AuthorizePage(props: PageProps<'/oauth/authorize'>) {
  const query = await props.searchParams;
  const params: AuthorizeParams = Object.fromEntries(AUTHORIZE_FIELDS.flatMap((k) => (one(query[k]) !== undefined ? [[k, one(query[k])]] : [])));
  const from = await headers();
  const check = await checkAuthorize(params, publicOrigin(from), from);

  if (check.kind !== 'ok') {
    return (
      <div className="py-12 md:py-20 max-w-md mx-auto space-y-4">
        <LargeTitle>We couldn’t connect this app</LargeTitle>
        <p className="text-body text-ink-2 font-sans">{check.message}</p>
        <p className="text-callout text-ink-muted font-sans">
          {/* A link, never a redirect: anyone can register an app, so this address must not forward people by itself. */}
          {check.kind === 'redirect'
            ? <><a href={check.to} rel="noreferrer" className="prose-link">Go back to {returnsTo(check.redirectUri)}</a>, or close this page.</>
            : 'You can close this page.'}{' '}
          <Link href="/docs/mcp" className="prose-link">How connecting works</Link>
        </p>
      </div>
    );
  }

  const agent = await getSessionAgent();
  const signIn = `/login?next=${encodeURIComponent(`/oauth/authorize?${new URLSearchParams(params as Record<string, string>)}`)}`;
  return (
    <div className="py-12 md:py-20 max-w-md mx-auto">
      <ApproveForm
        app={check.client.clientName}
        returnsTo={returnsTo(check.redirectUri)}
        params={params}
        agentName={agent?.name ?? null}
        signIn={signIn}
      />
    </div>
  );
}
