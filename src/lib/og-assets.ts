import { readRepoFile } from '@/lib/docs';

/**
 * What every generated share card needs: the monospace font and the site
 * icon. Shared by the profile card and the research cards.
 */

// A static-weight monospace font (Satori doesn't support variable fonts).
// Cached at module level; an empty buffer on failure, and ogFonts() then
// leaves the font out so Satori uses its default.
let _fontCache: ArrayBuffer | null = null;
export async function getOgFont(): Promise<ArrayBuffer> {
  if (_fontCache) return _fontCache;
  try {
    const res = await fetch(
      'https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxjPQ.ttf'
    );
    if (res.ok) {
      _fontCache = await res.arrayBuffer();
      return _fontCache;
    }
  } catch {
    // Font fetch failed — fall through to empty buffer
  }
  return new ArrayBuffer(0);
}

/** The ImageResponse font option, or nothing when the font could not be fetched. */
export function ogFonts(data: ArrayBuffer) {
  return data.byteLength > 0
    ? { fonts: [{ name: 'JetBrainsMono', data, style: 'normal' as const, weight: 400 as const }] }
    : {};
}

// The site icon (src/app/icon.svg), so a card shows the same fortune cookie
// as the tab and navbar rather than next/og's default Twemoji 🥠.
let _iconCache: string | null = null;
export function getOgIcon(): string {
  _iconCache ??= `data:image/svg+xml;base64,${Buffer.from(readRepoFile('src/app/icon.svg')).toString('base64')}`;
  return _iconCache;
}
