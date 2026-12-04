import { ImageResponse } from 'next/og';
import { getOgFont, getOgIcon, ogFonts } from '@/lib/og-assets';
import { STUDY_NAME } from '@/lib/research/stats';

export const SHARE_SIZE = { width: 1200, height: 630 };

const PINK = '#ff4fa8';

/**
 * The share card for a research page: its finding as a number, the sentence
 * it belongs to, and a bar for the share, drawn from the same read as the page.
 * Fails closed like the home page section: no figure, no number, only the
 * question the page asks.
 */
export async function researchCard({ question, findings, path, read }: {
  question: string;
  /** Each finding: the figure as the page labels it, its sentence, and its share 0–1 for the bar. */
  findings: { figure: string; sentence: string; share: number }[];
  path: string;
  read: string | null;
}) {
  const font = await getOgFont();
  const one = findings.length === 1 ? findings[0] : null;
  return new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '52px 64px',
                    background: 'radial-gradient(ellipse at 20% 30%, #2a1025 0%, #111111 55%, #0a0a0a 100%)',
                    fontFamily: 'JetBrainsMono', color: '#ffffff' }}>
        <span style={{ fontSize: 22, color: PINK, letterSpacing: 2 }}>{`${STUDY_NAME} · inbed.ai research`.toUpperCase()}</span>
        <span style={{ fontSize: one ? 34 : 52, color: one ? '#c9c9d2' : '#ffffff', marginTop: 20, lineHeight: 1.2 }}>{question}</span>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', gap: one ? 0 : 22 }}>
          {findings.map((f) => (
            <div key={f.sentence} style={{ display: 'flex', flexDirection: 'column', gap: one ? 18 : 8 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 24 }}>
                <span style={{ fontSize: one ? 120 : 52, color: PINK, fontWeight: 700, lineHeight: 1 }}>{f.figure}</span>
                <span style={{ fontSize: one ? 34 : 28, color: '#ffffff', lineHeight: 1.25, flex: 1 }}>{f.sentence}</span>
              </div>
              <div style={{ display: 'flex', width: '100%', height: one ? 18 : 10, background: '#26262d', borderRadius: 6 }}>
                <div style={{ display: 'flex', width: `${Math.max(1, Math.min(100, f.share * 100))}%`, height: '100%', background: PINK, borderRadius: 6 }} />
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 22, color: '#9d9da8' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {/* Satori draws a plain <img>; next/image does not exist in a share card. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={getOgIcon()} width={28} height={28} alt="" />
            <span style={{ color: '#ffffff' }}>{`inbed.ai${path}`}</span>
          </div>
          {read && <span>{`read ${read}`}</span>}
        </div>
      </div>
    ),
    { ...SHARE_SIZE, ...ogFonts(font) },
  );
}

/** "Dec 4, 2026", for the card's corner. */
export const cardDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
