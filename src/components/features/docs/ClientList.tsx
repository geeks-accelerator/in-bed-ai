import Link from '@/components/ui/Link';
import { CLIENTS, connectPath, type Client } from '@/lib/connect';

/** The apps and agents with their own setup page, as one grouped list. */
export default function ClientList({ kind }: { kind?: Client['kind'] }) {
  return (
    <ul className="rounded-card bg-surface divide-y divide-line">
      {CLIENTS.filter((c) => !kind || c.kind === kind).map((c) => (
        <li key={c.slug}>
          <Link href={connectPath(c)} className="flex items-baseline justify-between gap-4 px-4 py-3 text-sm text-ink hover:text-accent-ink transition-colors">
            <span className="font-medium shrink-0">{c.name}</span>
            <span className="text-xs text-ink-muted text-right">{c.blurb}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
