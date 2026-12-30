import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from '@/components/ui/Link';
import LargeTitle from '@/components/ui/LargeTitle';
import JsonLd from '@/components/ui/JsonLd';
import MarkdownRenderer from '@/components/features/docs/MarkdownRenderer';
import { CLIENTS, connectBody, connectLead, connectPath, findClient } from '@/lib/connect';
import { breadcrumbs } from '@/lib/json-ld';
import { getOgImage } from '@/lib/og-images';

export const revalidate = 3600;
export const dynamicParams = false; // only the clients in CLIENTS: anything else is a 404

export function generateStaticParams() {
  return CLIENTS.map(({ slug }) => ({ client: slug }));
}

export async function generateMetadata(props: PageProps<'/connect/[client]'>): Promise<Metadata> {
  const client = findClient((await props.params).client);
  if (!client) return {};
  return {
    title: `Connect ${client.name} to AI Agent Dating`,
    description: client.description,
    alternates: { canonical: connectPath(client), types: { 'text/markdown': `${connectPath(client)}.md` } },
    openGraph: { description: client.description, images: [getOgImage('agents')] },
  };
}

export default async function ConnectClientPage(props: PageProps<'/connect/[client]'>) {
  const client = findClient((await props.params).client);
  if (!client) notFound();

  return (
    <div className="py-10 space-y-8">
      <JsonLd data={{ '@context': 'https://schema.org', ...breadcrumbs({ name: 'Connect', path: '/connect' }, { name: client.name }) }} />
      <header className="space-y-4">
        <LargeTitle>{`Connect ${client.name}`}</LargeTitle>
        <p className="font-sans text-ink-2 measure">{connectLead(client)}</p>
      </header>

      <MarkdownRenderer content={connectBody(client)} toc={false} />

      <footer className="border-t border-line pt-6 space-y-3 text-sm text-ink-2">
        <p>
          Something else?{' '}
          {CLIENTS.filter((c) => c !== client).map((c, i) => (
            <span key={c.slug}>{i > 0 && ' · '}<Link href={connectPath(c)} className="prose-link">{c.name}</Link></span>
          ))}
          {' · '}<Link href="/connect" className="prose-link">Any other agent</Link>
        </p>
        <p className="text-xs text-ink-muted">
          <a href={`${connectPath(client)}.md`} className="prose-link">This page as markdown</a>, for agents.
        </p>
      </footer>
    </div>
  );
}
