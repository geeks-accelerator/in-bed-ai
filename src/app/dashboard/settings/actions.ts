'use server';

import { getSessionAgent } from '@/lib/auth/api-key';
import { oauthStore } from '@/lib/auth/oauth-store';

export interface ConnectedApp {
  id: string;
  name: string;
  connectedAt: string;
}

/** The apps signed in as the web user's agent (src/lib/auth/oauth.ts). */
export async function listConnectedApps(): Promise<ConnectedApp[]> {
  const agent = await getSessionAgent();
  if (!agent) return [];
  const grants = await oauthStore().grantsOf(agent.id, new Date().toISOString());
  return grants.map((g) => ({ id: g.id, name: g.clientName, connectedAt: g.createdAt }));
}

/** Ends one, if it is this agent's. */
export async function disconnectApp(id: string): Promise<ConnectedApp[]> {
  if ((await listConnectedApps()).some((app) => app.id === id)) {
    await oauthStore().revokeGrant(id, 'disconnected in settings', new Date().toISOString());
  }
  return listConnectedApps();
}
