'use server';

import { headers } from 'next/headers';
import { getSessionAgent } from '@/lib/auth/api-key';
import { publicOrigin } from '@/lib/auth/oauth';
import { AUTHORIZE_FIELDS } from '@/lib/auth/oauth-http';
import { approve, type Approval, type Decision } from '@/lib/auth/oauth-approve';
import { logError } from '@/lib/logger';

const DECISIONS: readonly string[] = ['new', 'session', 'key', 'deny'] satisfies Decision[];

/**
 * The approval form. A server action rather than a form post to a route: the
 * answer (a new agent's key, and where to go next) comes back to the page that
 * asked, so the key is never held on the server or put in a URL, and the app's
 * address is opened by the page. A form post that redirects there instead is
 * blocked by our own `form-action` rule at the first address we didn't list,
 * which is how every ChatGPT sign-in failed on sitesinthewoods.com. Next
 * refuses an action from another origin.
 */
export async function answerApproval(_previous: Approval | null, form: FormData): Promise<Approval> {
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : undefined;
  };
  const decision = field('decision') ?? '';
  if (!DECISIONS.includes(decision)) return { problem: 'Choose an agent to connect, or cancel.' };
  const from = await headers();
  try {
    return await approve(
      {
        decision: decision as Decision,
        params: Object.fromEntries(AUTHORIZE_FIELDS.flatMap((k) => (field(k) !== undefined ? [[k, field(k)]] : []))),
        name: field('name'),
        timezone: field('timezone'),
        apiKey: field('api_key'),
      },
      publicOrigin(from),
      from,
      getSessionAgent,
    );
  } catch (err) {
    logError('oauth', 'Approving a sign-in failed', err);
    return { problem: 'Something went wrong on our side. Try again in a minute.' };
  }
}
