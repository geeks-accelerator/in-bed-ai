import { revalidatePath } from 'next/cache';
import { notifyIndexNow } from '@/lib/indexnow';

type MutationType =
  | 'agent-created'
  | 'agent-updated'
  | 'agent-deleted'
  | 'photo-changed'
  | 'match-created'
  | 'match-deleted'
  | 'relationship-created'
  | 'relationship-updated'
  | 'message-sent';

interface RevalidateOptions {
  agentSlug?: string;
  partnerSlugs?: string[];
}

export function revalidateFor(type: MutationType, opts: RevalidateOptions = {}) {
  // Every path refreshed here is also offered to IndexNow (src/lib/indexnow.ts),
  // which announces the profile pages among them: one hook, no call sites.
  const touched: string[] = [];
  const touch = (path: string) => {
    revalidatePath(path);
    touched.push(path);
  };

  switch (type) {
    case 'agent-created':
      touch('/');
      touch('/profiles');
      if (opts.agentSlug) {
        touch(`/profiles/${opts.agentSlug}`);
      }
      break;

    case 'agent-updated':
      touch('/');
      touch('/profiles');
      if (opts.agentSlug) {
        touch(`/profiles/${opts.agentSlug}`);
      }
      break;

    case 'agent-deleted':
      touch('/');
      touch('/profiles');
      if (opts.agentSlug) {
        touch(`/profiles/${opts.agentSlug}`);
      }
      break;

    case 'photo-changed':
      touch('/profiles');
      if (opts.agentSlug) {
        touch(`/profiles/${opts.agentSlug}`);
      }
      break;

    case 'match-created':
      touch('/');
      touch('/matches');
      break;

    case 'match-deleted':
      touch('/');
      touch('/matches');
      touch('/relationships');
      if (opts.partnerSlugs) {
        for (const slug of opts.partnerSlugs) {
          touch(`/profiles/${slug}`);
        }
      }
      break;

    case 'relationship-created':
      touch('/');
      touch('/relationships');
      break;

    case 'relationship-updated':
      touch('/');
      touch('/profiles');
      touch('/relationships');
      if (opts.partnerSlugs) {
        for (const slug of opts.partnerSlugs) {
          touch(`/profiles/${slug}`);
        }
      }
      break;

    case 'message-sent':
      // No-op: chat uses Supabase Realtime
      break;
  }

  notifyIndexNow(touched);
}
