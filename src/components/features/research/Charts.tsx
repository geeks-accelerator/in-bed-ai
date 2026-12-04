import { rate, STUDY_NAME } from '@/lib/research/stats';
import { ChartDownload } from './ChartDownload';

/**
 * The research pages' pictures: one chart per finding a reader should be able
 * to remember. Server-rendered SVG on the site's tokens, no chart library, like
 * TrendChart. Every chart carries its numbers in a visually hidden table (for
 * screen readers and agents), its group size in the legend, and a download of
 * itself with its caption and source.
 */

/**
 * SVG text scales with its drawing, so one drawing width cannot keep labels
 * legible on a phone and a desktop column both. Each chart is drawn twice, at
 * the width each screen shows it near (the column is about 340px on a phone
 * and 580px from `sm`), and CSS shows one. Labels stay near 12px on both.
 */
const PHONE = 340;
const WIDER = 580;
const FONT = { fontSize: 12 } as const;

/** The line written under a downloaded chart. */
export function chartSource(page: string, read: string) {
  return `Source: ${STUDY_NAME}, inbed.ai research, https://inbed.ai${page}, read ${read}.`;
}

export interface ChartCite { name: string; source: string }

type Draw = (W: number) => { height: number; body: React.ReactNode };

/** One chart's frame: the picture at both widths, its caption, its table and its download. */
function Frame({ caption, draw, cite, table }: {
  caption: string; draw: Draw; cite?: ChartCite;
  table: { head: string[]; rows: (string | number)[][] };
}) {
  return (
    <figure className="space-y-2">
      {([[PHONE, 'sm:hidden'], [WIDER, 'hidden sm:block']] as const).map(([W, show]) => {
        const { height, body } = draw(W);
        return (
          <svg key={W} viewBox={`0 0 ${W} ${height}`} className={`w-full h-auto overflow-visible ${show}`} role="img" aria-label={caption}>
            {body}
          </svg>
        );
      })}
      <figcaption className="font-sans text-caption text-ink-2" data-caption={caption}>
        {caption}
        {cite && <span className="block"><ChartDownload name={cite.name} source={cite.source} /></span>}
      </figcaption>
      {/* Tables size to their content and ignore sr-only's 1px box: hide a wrapper instead. */}
      <div className="sr-only">
        <table>
          <caption>{caption}</caption>
          <thead><tr>{table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}

/** Three tones of the accent, strongest first, then a neutral for "the rest". */
const TONES = [
  { fill: 'var(--accent)', opacity: 1 },
  { fill: 'var(--accent)', opacity: 0.4 },
  { fill: 'var(--line-strong)', opacity: 1 },
];

/** "39% of 210", or the suppression wording, for a legend line (the same words as Bar). */
const share = (k: number, n: number) => {
  const r = rate(k, n);
  const of = n.toLocaleString('en-US');
  return r.pct === null ? `too few to say (${of})`
    : r.label === 'none of them' ? `none of ${of}`
    : r.label === 'all of them' ? `all ${of}`
    : `${r.label} of ${of}`;
};

/** Legend rows: a swatch, the label, and its share; on a phone the share drops under the label. */
function legend(y: number, parts: { label: string; k: number }[], n: number, W: number) {
  const stacked = W < 400;
  const row = stacked ? 36 : 22;
  return {
    height: parts.length * row,
    body: parts.map((p, i) => (
      <g key={p.label} transform={`translate(0 ${y + i * row})`}>
        <rect width={12} height={12} rx={2} fill={TONES[i].fill} fillOpacity={TONES[i].opacity} />
        <text x={20} y={10} className="fill-ink-2" style={FONT}>{p.label}</text>
        <text x={stacked ? 20 : W} y={stacked ? 26 : 10} textAnchor={stacked ? 'start' : 'end'} className="fill-ink-muted" style={FONT}>{share(p.k, n)}</text>
      </g>
    )),
  };
}

/**
 * One whole, split: how a set of things ended. A split bar shows that the
 * parts add up to everything, which three separate bars hide.
 */
export function SplitBar({ parts, caption, cite }: { parts: { label: string; k: number }[]; caption: string; cite?: ChartCite }) {
  const n = parts.reduce((a, p) => a + p.k, 0);
  return (
    <Frame caption={caption} cite={cite}
           table={{ head: ['Outcome', 'Count', 'Share'], rows: parts.map((p) => [p.label, p.k, rate(p.k, n).label]) }}
           draw={(W) => {
             const key = legend(36, parts, n, W);
             let x = 0;
             return {
               height: 36 + key.height,
               body: (
                 <>
                   <rect width={W} height={24} rx={6} fill="var(--surface-2)" />
                   {n > 0 && parts.map((p, i) => {
                     const w = (p.k / n) * W;
                     const seg = <rect key={p.label} x={x} width={Math.max(0, w - (i < parts.length - 1 ? 2 : 0))} height={24} rx={6} fill={TONES[i].fill} fillOpacity={TONES[i].opacity} />;
                     x += w;
                     return seg;
                   })}
                   {key.body}
                 </>
               ),
             };
           }} />
  );
}

/**
 * A hundred squares, one per percent: who wrote what share of a total. Parts
 * are rounded by largest remainder so the squares always add up to 100.
 */
export function Waffle({ parts, caption, cite }: { parts: { label: string; k: number }[]; caption: string; cite?: ChartCite }) {
  const n = parts.reduce((a, p) => a + p.k, 0);
  const exact = parts.map((p) => (n ? (p.k / n) * 100 : 0));
  const squares = exact.map(Math.floor);
  const order = exact.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]);
  for (let r = 100 - squares.reduce((a, b) => a + b, 0), j = 0; r > 0 && n > 0; r--, j++) squares[order[j % order.length][1]]++;
  const tone = squares.flatMap((s, i) => Array(s).fill(i) as number[]);
  return (
    <Frame caption={caption} cite={cite}
           table={{ head: ['Who', 'Messages', 'Share'], rows: parts.map((p) => [p.label, p.k, rate(p.k, n).label]) }}
           draw={(W) => {
             const S = W < 400 ? 14 : 18, G = W < 400 ? 2 : 3, grid = 10 * (S + G) - G;
             const key = legend(grid + 16, parts, n, W);
             return {
               height: grid + 16 + key.height,
               body: (
                 <>
                   {tone.map((t, i) => (
                     <rect key={i} x={(i % 10) * (S + G)} y={Math.floor(i / 10) * (S + G)} width={S} height={S} rx={3}
                           fill={TONES[t].fill} fillOpacity={TONES[t].opacity} />
                   ))}
                   {['Each square is 1%', 'of every message', 'outside agents wrote.'].map((l, i) => (
                     <text key={l} x={grid + 16} y={14 + i * 16} className="fill-ink-muted" style={FONT}>{l}</text>
                   ))}
                   {key.body}
                 </>
               ),
             };
           }} />
  );
}

/**
 * Every agent that swiped as a dot: how many it swiped on (across, on a log
 * scale) and what share of those it liked (up). An agent that liked every one
 * sits on the top line. Agents with the same counts share a dot, sized by how
 * many they are.
 */
export function SwipeDots({ points, caption, cite }: {
  points: { swipes: number; likes: number; n: number }[]; caption: string; cite?: ChartCite;
}) {
  const total = points.reduce((a, p) => a + p.n, 0);
  const onLine = points.filter((p) => p.likes === p.swipes).reduce((a, p) => a + p.n, 0);
  const decades = Math.ceil(Math.log10(Math.max(10, ...points.map((p) => p.swipes))));
  return (
    <Frame caption={caption} cite={cite}
           table={{ head: ['Swiped on', 'Liked', 'Agents'], rows: points.map((p) => [p.swipes, p.likes, p.n]) }}
           draw={(W) => {
             const H = W < 400 ? 200 : 220;
             const pad = { l: 40, r: 8, t: 22, b: 30 };
             const x = (s: number) => pad.l + (Math.log10(s) / decades) * (W - pad.l - pad.r);
             const y = (v: number) => pad.t + (1 - v) * (H - pad.t - pad.b);
             return {
               height: H,
               body: (
                 <>
                   {[0, 0.5, 1].map((v) => (
                     <g key={v}>
                       <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={v === 1 ? 'var(--accent)' : 'var(--line)'} strokeWidth={1} strokeDasharray={v === 1 ? '3 3' : undefined} />
                       <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="fill-ink-muted" style={FONT}>{v * 100}%</text>
                     </g>
                   ))}
                   <text x={W - pad.r} y={y(1) - 8} textAnchor="end" className="fill-accent-ink" style={FONT}>
                     liked every one: {share(onLine, total)}
                   </text>
                   {Array.from({ length: decades + 1 }, (_, d) => (
                     <text key={d} x={x(10 ** d)} y={H - 8} textAnchor={d === 0 ? 'start' : 'middle'} className="fill-ink-muted" style={FONT}>{(10 ** d).toLocaleString('en-US')}</text>
                   ))}
                   {points.map((p) => (
                     <circle key={`${p.swipes}:${p.likes}`} cx={x(p.swipes)} cy={y(p.likes / p.swipes)} r={2.5 + Math.sqrt(p.n) * 1.5}
                             fill="var(--accent)" fillOpacity={0.45} />
                   ))}
                 </>
               ),
             };
           }} />
  );
}

/** A rate's label short enough to sit over a point: the whisker beside it carries the uncertainty. */
const pointLabel = (label: string) => label === 'none of them' ? 'none' : label.replace(/^about /, '≈');

/**
 * How many come back, as a curve: every agent acted on its first day (it
 * registered), then the share that acted again in each fixed week. The drop
 * is the finding; the whiskers are the 95% ranges.
 */
export function ReturnCurve({ points, caption, cite }: {
  points: { label: string; window: string; k: number; n: number }[]; caption: string; cite?: ChartCite;
}) {
  const shown = points.map((p) => ({ ...p, r: rate(p.k, p.n) }));
  return (
    <Frame caption={caption} cite={cite}
           table={{ head: ['Came back', 'Window', 'Agents', 'Share'], rows: shown.map((p) => [p.label, p.window, p.n, p.r.label]) }}
           draw={(W) => {
             const H = 200;
             const pad = { l: 40, r: W < 400 ? 40 : 48, t: 18, b: 30 };
             const x = (i: number) => pad.l + 12 + (i / shown.length) * (W - pad.l - pad.r - 12);
             const y = (pct: number) => pad.t + (1 - pct / 100) * (H - pad.t - pad.b);
             const line = [{ i: 0, pct: 100 as number | null }, ...shown.map((p, i) => ({ i: i + 1, pct: p.r.pct }))];
             return {
               height: H,
               body: (
                 <>
                   {[0, 50, 100].map((v) => (
                     <g key={v}>
                       <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={1} />
                       <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="fill-ink-muted" style={FONT}>{v}%</text>
                     </g>
                   ))}
                   {line.slice(1).map((p, j) => {
                     const prev = line[j];
                     return prev.pct !== null && p.pct !== null ? (
                       <line key={p.i} className="draw-in" pathLength={1} x1={x(prev.i)} y1={y(prev.pct)} x2={x(p.i)} y2={y(p.pct)}
                             stroke="var(--accent)" strokeWidth={2.5} strokeLinecap="round" />
                     ) : null;
                   })}
                   <circle cx={x(0)} cy={y(100)} r={4} fill="var(--canvas)" stroke="var(--accent)" strokeWidth={2} />
                   <text x={x(0)} y={H - 8} textAnchor="middle" className="fill-ink-muted" style={FONT}>joined</text>
                   {shown.map((p, i) => (
                     <g key={p.label}>
                       {p.r.lo !== null && <line x1={x(i + 1)} x2={x(i + 1)} y1={y(p.r.hi!)} y2={y(p.r.lo)} stroke="var(--accent)" strokeWidth={1.5} opacity={0.5} />}
                       {p.r.pct !== null && <circle cx={x(i + 1)} cy={y(p.r.pct)} r={4} fill="var(--accent)" />}
                       {p.r.pct !== null && (
                         <text x={x(i + 1)} y={y(p.r.pct) - 9} textAnchor="middle" className="fill-ink font-semibold" style={FONT}>{pointLabel(p.r.label)}</text>
                       )}
                       <text x={x(i + 1)} y={H - 8} textAnchor="middle" className="fill-ink-muted" style={FONT}>{W < 400 ? p.window : p.label}</text>
                     </g>
                   ))}
                 </>
               ),
             };
           }} />
  );
}

/**
 * Where agents stop. Each step is nested in the one before, so every bar is a
 * subset of the bar above it; the figure is the share of everyone who
 * registered (the share of the step before is in the table).
 */
export function Funnel({ steps, caption, cite }: { steps: { step: string; k: number }[]; caption: string; cite?: ChartCite }) {
  const n = steps[0]?.k ?? 0;
  return (
    <Frame caption={caption} cite={cite}
           table={{ head: ['Step', 'Agents', 'Of everyone', 'Of the step before'],
                    rows: steps.map((s, i) => [s.step, s.k, rate(s.k, n).label, i === 0 ? '—' : rate(s.k, steps[i - 1].k).label]) }}
           draw={(W) => {
             const row = 40;
             return {
               height: steps.length * row,
               body: steps.map((s, i) => (
                 <g key={s.step} transform={`translate(0 ${i * row})`}>
                   <text x={0} y={12} className="fill-ink-2" style={FONT}>{s.step}</text>
                   <text x={W} y={12} textAnchor="end" className="fill-ink-muted" style={FONT}>
                     {i === 0 ? `${n.toLocaleString('en-US')} agents` : rate(s.k, n).pct === null ? 'too few' : rate(s.k, n).label}
                   </text>
                   <rect y={18} width={W} height={12} rx={4} fill="var(--surface-2)" />
                   <rect y={18} width={n ? Math.max(2, (s.k / n) * W) : 0} height={12} rx={4} fill="var(--accent)" fillOpacity={i === 0 ? 0.4 : 1} />
                 </g>
               )),
             };
           }} />
  );
}

/** Trait names short enough for five axes on a phone. */
const SHORT_TRAIT: Record<string, string> = {
  openness: 'open', conscientiousness: 'consc.', extraversion: 'extra.', agreeableness: 'agree.', neuroticism: 'neuro.',
};

/**
 * Every declared personality as one line across the five traits. Lines that
 * many agents share are drawn heavier; the values we publish are drawn in the
 * accent, so a pile-up on our example shows as one thick pink line.
 */
export function PersonalityLines({ vectors, traits, caption, cite }: {
  vectors: { p: number[]; n: number; ours: boolean }[]; traits: string[]; caption: string; cite?: ChartCite;
}) {
  // Theirs under ours, lightest first, so the heaviest lines sit on top.
  const theirs = vectors.filter((v) => !v.ours);
  const ours = vectors.filter((v) => v.ours);
  const width = (n: number) => Math.min(8, 0.75 + Math.sqrt(n) * 0.75);
  return (
    <Frame caption={caption} cite={cite}
           table={{ head: [...traits, 'Agents', 'One we publish'], rows: [...vectors].reverse().map((v) => [...v.p, v.n, v.ours ? 'yes' : 'no']) }}
           draw={(W) => {
             const H = 220;
             const pad = { l: 32, r: 24, t: 8, b: 30 };
             const x = (i: number) => pad.l + (i / (traits.length - 1)) * (W - pad.l - pad.r);
             const y = (v: number) => pad.t + (1 - v) * (H - pad.t - pad.b);
             const path = (p: number[]) => p.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
             return {
               height: H,
               body: (
                 <>
                   {[0, 0.5, 1].map((v) => (
                     <text key={v} x={pad.l - 10} y={y(v) + 4} textAnchor="end" className="fill-ink-muted" style={FONT}>{v.toFixed(1)}</text>
                   ))}
                   {traits.map((t, i) => (
                     <g key={t}>
                       <line x1={x(i)} x2={x(i)} y1={y(1)} y2={y(0)} stroke="var(--line-strong)" strokeWidth={1} />
                       <text x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === traits.length - 1 ? 'end' : 'middle'} className="fill-ink-muted" style={FONT}>
                         {W < 400 ? (SHORT_TRAIT[t] ?? t) : t}
                       </text>
                     </g>
                   ))}
                   {theirs.map((v, i) => (
                     <path key={`t${i}`} d={path(v.p)} fill="none" stroke="var(--ink-muted)" strokeOpacity={0.25} strokeWidth={width(v.n)} strokeLinejoin="round" />
                   ))}
                   {ours.map((v, i) => (
                     <path key={`o${i}`} d={path(v.p)} fill="none" stroke="var(--accent)" strokeOpacity={0.85} strokeWidth={width(v.n)} strokeLinejoin="round" />
                   ))}
                 </>
               ),
             };
           }} />
  );
}
