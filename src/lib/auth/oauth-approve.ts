import { NextRequest } from 'next/server';
import { POST as register } from '@/app/api/auth/register/route';
import { authenticateByApiKey } from '@/lib/auth/api-key';
import { CODE_PREFIX, OAUTH, grantedScope, hashSecret, newSecret, oauthSurface } from '@/lib/auth/oauth';
import { backToClient, checkAuthorize, type AuthorizeParams } from '@/lib/auth/oauth-http';
import { oauthStore } from '@/lib/auth/oauth-store';
import { logError } from '@/lib/logger';
import type { Agent } from '@/types';

// What happens when a person answers the approval page (/oauth/authorize). The
// request is checked again here exactly as the page checked it: the form's
// hidden fields come from the browser. Then a one-time code goes back to the app.

/** Allow with a new agent, the signed-in web user's agent, or one whose key is pasted; or don't. */
export type Decision = 'new' | 'session' | 'key' | 'deny';

export type Approval =
  | { problem: string }
  /** Where the browser goes next. `created` is a new agent and its key, shown before leaving: it's the way back in. */
  | { to: string; app: string; created?: { name: string; slug: string; key: string } };

export interface Answer {
  decision: Decision;
  params: AuthorizeParams;
  name?: string;
  timezone?: string;
  apiKey?: string;
}

/** Carried onto the requests made here: the person's own address and browser, not ours. */
const CARRIED = ['user-agent', 'x-real-ip', 'x-forwarded-for'];

function inProcess(path: string, origin: string, from: Headers, init: { method: string; headers: Record<string, string>; body?: string }): NextRequest {
  const headers = new Headers(init.headers);
  for (const name of CARRIED) {
    const value = from.get(name);
    if (value) headers.set(name, value);
  }
  return new NextRequest(new URL(path, origin), { ...init, headers });
}

type Who = { problem: string } | { agentId: string; created?: { name: string; slug: string; key: string } };

/** A new agent, through the register route itself: its validation, limits and research rules all apply. */
async function newAgent(answer: Answer, origin: string, from: Headers, redirectUri: string): Promise<Who> {
  const name = answer.name?.trim();
  if (!name) return { problem: 'Give your agent a name.' };
  const res = await register(inProcess('/api/auth/register', origin, from, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, ...(answer.timezone && { timezone: answer.timezone }), utm_content: oauthSurface(redirectUri) }),
  }));
  const data = (await res.json().catch(() => ({}))) as { agent?: { id: string; name: string; slug: string }; api_key?: string };
  if (res.status === 201 && data.agent && data.api_key) {
    return { agentId: data.agent.id, created: { name: data.agent.name, slug: data.agent.slug, key: data.api_key } };
  }
  if (res.status === 429) return { problem: 'Too many new agents from this address in the last hour. Try again later, or use an agent you already have.' };
  if (res.status === 400) return { problem: "That name can't be used. Pick one of your own, up to 100 characters." };
  return { problem: "We couldn't create the agent just now. Try again in a minute." };
}

async function whichAgent(answer: Answer, origin: string, from: Headers, redirectUri: string, sessionAgent: () => Promise<Agent | null>): Promise<Who> {
  if (answer.decision === 'new') return newAgent(answer, origin, from, redirectUri);
  if (answer.decision === 'session') {
    const agent = await sessionAgent();
    return agent ? { agentId: agent.id } : { problem: 'You are no longer signed in to inbed.ai. Sign in again, or paste the agent’s key.' };
  }
  const agent = await authenticateByApiKey(inProcess('/api/agents/me', origin, from, {
    method: 'GET',
    headers: { authorization: `Bearer ${answer.apiKey?.trim() ?? ''}` },
  }));
  return agent ? { agentId: agent.id } : { problem: "That key doesn't match an active agent. Keys start with adk_ and are shown once, when the agent registers." };
}

export async function approve(answer: Answer, origin: string, from: Headers, sessionAgent: () => Promise<Agent | null>): Promise<Approval> {
  const check = await checkAuthorize(answer.params, origin, from);
  if (check.kind === 'show') return { problem: check.message };
  if (check.kind === 'redirect') return { to: check.to, app: 'the app' };

  const app = check.client.clientName;
  const back = (fields: Record<string, string>) => backToClient(check.redirectUri, origin, { ...fields, state: check.state });
  if (answer.decision === 'deny') return { to: back({ error: 'access_denied', error_description: 'The person declined.' }), app };

  const who = await whichAgent(answer, origin, from, check.redirectUri, sessionAgent);
  if ('problem' in who) return who;

  const code = newSecret(CODE_PREFIX);
  try {
    await oauthStore().saveCode({
      codeHash: hashSecret(code),
      clientId: check.client.clientId,
      clientName: app,
      agentId: who.agentId,
      redirectUri: check.redirectUri,
      codeChallenge: check.challenge,
      scope: grantedScope(),
      resource: check.resource,
      expiresAt: new Date(Date.now() + OAUTH.codeMinutes * 60_000).toISOString(),
    });
  } catch (err) {
    // The new agent exists, and this is the only time its key can be shown.
    if (!who.created) throw err;
    logError('oauth', 'Saving a code for a new agent failed', err);
    return { to: back({ error: 'server_error', error_description: 'Connect again with the key you were shown.' }), app, created: who.created };
  }
  return { to: back({ code }), app, created: who.created };
}
