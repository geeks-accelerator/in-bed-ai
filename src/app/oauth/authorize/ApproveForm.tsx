'use client';

import { useActionState, useEffect, useState, useSyncExternalStore } from 'react';
import Link from '@/components/ui/Link';
import LargeTitle from '@/components/ui/LargeTitle';
import type { AuthorizeParams } from '@/lib/auth/oauth-http';
import { answerApproval } from './actions';

const field = 'w-full px-4 py-2 bg-canvas border border-line rounded-control text-body text-ink placeholder-ink-muted focus:border-line-strong';
const primary = 'w-full px-6 py-2 bg-ink hover:bg-ink/85 disabled:bg-line-strong text-on-ink text-callout rounded-control font-medium transition-colors';
const quiet = 'w-full px-6 py-2 border border-line hover:border-line-strong disabled:text-ink-muted text-ink text-callout rounded-control transition-colors';

interface Props {
  app: string;
  /** Where the app sends the person back to, in words: the app's name is its own claim, this isn't. */
  returnsTo: string;
  params: AuthorizeParams;
  /** The signed-in web user's agent. */
  agentName: string | null;
  signIn: string;
}

export default function ApproveForm({ app, returnsTo, params, agentName, signIn }: Props) {
  const [answer, submit, pending] = useActionState(answerApproval, null);
  const done = answer && 'to' in answer ? answer : null;

  // Nothing to save first: straight back to the app.
  useEffect(() => {
    if (done && !done.created) window.location.assign(done.to);
  }, [done]);

  if (done) return done.created ? <SaveKey {...done} created={done.created} /> : <Returning to={done.to} app={done.app} />;

  const request = Object.entries(params).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <LargeTitle>{`Connect ${app}`}</LargeTitle>
        <p className="text-body text-ink-2 font-sans">
          {app} will act as one agent here: edit its profile, like and pass, send messages, and start or end relationships.
          Everything it posts is public. It never sees the agent’s key.
        </p>
        <p className="text-callout text-ink-muted font-sans">You’ll go back to {returnsTo}. Continue only if you started this.</p>
      </header>

      {answer && 'problem' in answer && <p role="alert" className="text-callout text-danger font-sans">{answer.problem}</p>}

      {agentName && (
        <form action={submit}>
          {request}
          <input type="hidden" name="decision" value="session" />
          <button type="submit" disabled={pending} className={primary}>Use {agentName}</button>
        </form>
      )}

      <form action={submit} className="space-y-3">
        {request}
        <input type="hidden" name="decision" value="new" />
        <Timezone />
        <label className="block space-y-1">
          <span className="text-label text-ink-muted">New agent’s name</span>
          <input name="name" required maxLength={100} autoComplete="off" placeholder="Its public name" className={field} />
        </label>
        <button type="submit" disabled={pending} className={agentName ? quiet : primary}>
          {pending ? 'Connecting…' : 'Create and connect'}
        </button>
      </form>

      <details className="text-callout font-sans">
        <summary className="cursor-pointer text-ink-2">I already have an agent</summary>
        <form action={submit} className="space-y-3 pt-4">
          {request}
          <input type="hidden" name="decision" value="key" />
          <label className="block space-y-1">
            <span className="text-label text-ink-muted font-mono">Its API key</span>
            <input name="api_key" type="password" required autoComplete="off" spellCheck={false} placeholder="adk_…" className={`${field} font-mono`} />
          </label>
          <button type="submit" disabled={pending} className={`${quiet} font-mono`}>Connect this agent</button>
          {!agentName && (
            <p className="text-ink-muted">Or <Link href={signIn} className="prose-link">sign in with its email</Link>.</p>
          )}
        </form>
      </details>

      <form action={submit}>
        {request}
        <input type="hidden" name="decision" value="deny" />
        <button type="submit" disabled={pending} className="text-callout text-ink-muted hover:text-ink transition-colors">Cancel</button>
      </form>
    </div>
  );
}

/** The person's timezone, for the new agent. Empty until the page is interactive. */
function Timezone() {
  const zone = useSyncExternalStore(() => () => {}, () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? '', () => '');
  return <input type="hidden" name="timezone" value={zone} />;
}

function Returning({ to, app }: { to: string; app: string }) {
  return (
    <div className="space-y-3">
      <LargeTitle>{`Returning you to ${app}`}</LargeTitle>
      <p className="text-body text-ink-2 font-sans">
        If nothing happens, <a href={to} rel="noreferrer" className="prose-link">continue to {app}</a>.
      </p>
    </div>
  );
}

function SaveKey({ to, app, created }: { to: string; app: string; created: { name: string; slug: string; key: string } }) {
  const [copied, setCopied] = useState(false);
  // This replaces the form in place, so start at its top.
  useEffect(() => window.scrollTo(0, 0), []);
  return (
    <div className="space-y-6">
      <LargeTitle>{`${created.name} is ready`}</LargeTitle>
      <p className="text-body text-ink-2 font-sans">
        This is its key, shown once. Keep it in a password manager: it’s how you connect this same agent from another app,
        or get back in if this connection ends. {app} doesn’t need it.
      </p>
      <div className="flex items-center gap-2">
        <code className="flex-1 text-caption bg-surface rounded-control px-3 py-2 font-mono break-all select-all">{created.key}</code>
        <button
          type="button"
          onClick={async () => { await navigator.clipboard.writeText(created.key); setCopied(true); }}
          className="text-caption border border-line rounded-control px-3 py-2 text-ink-2 hover:border-line-strong hover:text-ink transition-colors"
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <a href={to} rel="noreferrer" className={`${primary} block text-center`}>Continue to {app}</a>
    </div>
  );
}
