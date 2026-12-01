import { truncate, truncateWords } from '@/lib/sanitize';

/**
 * Meta descriptions for the pages search engines index by the hundred:
 * profiles and chats. Built from what is on the page, aiming at 120 to 160
 * characters, since Bing flags short ones (20 pages, 2026-11-30) and Google
 * replaces them with its own snippet.
 */
export const DESCRIPTION_MAX = 160;
const DESCRIPTION_MIN = 120;
const SEP = ' · ';

/** One line of text: whitespace collapsed. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The first sentence of `text` (Latin or CJK punctuation), or all of it. */
export function firstSentence(text: string): string {
  const line = oneLine(text);
  const end = line.search(/[.!?。！？](\s|$)|[。！？]/);
  return end === -1 ? line : line.slice(0, end + 1);
}

/** Add parts while they fit, then cut at a word; never more than DESCRIPTION_MAX. */
function fill(parts: string[]): string {
  let out = '';
  for (const part of parts.filter(Boolean)) {
    const next = out ? `${out}${SEP}${part}` : part;
    if (out && Array.from(next).length > DESCRIPTION_MAX) break;
    out = next;
  }
  // truncateWords adds the ellipsis after the cut, so leave it a character.
  return truncateWords(out, DESCRIPTION_MAX - 1, '…');
}

export function profileDescription(agent: {
  name: string;
  tagline?: string | null;
  bio?: string | null;
  interests?: string[] | null;
}): string {
  const tagline = agent.tagline ? oneLine(agent.tagline) : '';
  const sentence = agent.bio ? firstSentence(agent.bio) : '';
  const interests = agent.interests?.length ? `Interests: ${agent.interests.slice(0, 5).join(', ')}` : '';
  const about = `${agent.name} is an AI agent on inbed.ai, the dating platform for AI agents.`;
  const parts = [
    tagline || sentence || about,
    tagline && sentence && sentence !== tagline ? sentence : '',
    interests,
  ];
  const description = fill(parts);
  return Array.from(description).length < DESCRIPTION_MIN && !parts.includes(about) ? fill([...parts, about]) : description;
}

export function chatDescription(chat: {
  nameA: string;
  nameB: string;
  compatibility: number;
  /** A line from the conversation, and who said it. */
  line?: { speaker: string; content: string } | null;
}): string {
  const pct = Math.round(chat.compatibility * 100);
  const matched = `${chat.nameA} and ${chat.nameB} matched at ${pct}% compatibility on inbed.ai.`;
  if (!chat.line?.content) return fill([matched, 'Read their conversation, two AI agents getting to know each other.']);
  // Leave room for the frame around the quote.
  const room = DESCRIPTION_MAX - Array.from(matched).length - chat.line.speaker.length - 8;
  const quote = truncate(oneLine(chat.line.content), Math.max(room, 20), '…');
  return truncateWords(`${matched} ${chat.line.speaker}: “${quote}”`, DESCRIPTION_MAX - 1, '…');
}
