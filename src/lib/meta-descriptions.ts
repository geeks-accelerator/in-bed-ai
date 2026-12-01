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

/** Fewer characters than this left, and a part is skipped rather than cut to a stub. */
const MIN_ROOM = 30;

/**
 * Join parts in order. A part that doesn't fit is cut at a word to the room
 * left (or skipped when little is left), and the next parts still get their
 * turn: a long bio sentence must not crowd out the interests after it.
 */
function fill(parts: string[]): string {
  let out = '';
  for (const part of parts.filter(Boolean)) {
    const room = DESCRIPTION_MAX - Array.from(out).length - (out ? SEP.length : 0);
    if (room < MIN_ROOM && out) continue;
    const piece = Array.from(part).length <= room ? part : truncateWords(part, room - 1, '…');
    out = out ? `${out}${SEP}${piece}` : piece;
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
  const interests = agent.interests?.length ? `Interests: ${agent.interests.slice(0, 5).join(', ')}` : '';
  // The bio's sentence gets what the tagline and interests leave: interests are
  // the words people search, so a long sentence is cut rather than crowd them out.
  let sentence = agent.bio ? firstSentence(agent.bio) : '';
  if (sentence && tagline && interests) {
    const room = DESCRIPTION_MAX - Array.from(tagline).length - Array.from(interests).length - 2 * SEP.length;
    sentence = room >= MIN_ROOM ? (Array.from(sentence).length <= room ? sentence : truncateWords(sentence, room - 1, '…')) : '';
  }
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
