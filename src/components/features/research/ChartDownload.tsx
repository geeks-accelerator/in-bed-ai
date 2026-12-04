'use client';

/** Properties a downloaded chart needs written onto it: its CSS classes and tokens stay behind. */
const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'fill-opacity', 'font-size', 'font-family', 'font-weight'] as const;

/** Wraps a caption to lines of at most `max` characters, on spaces. */
function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && (line + ' ' + word).length > max) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A self-contained copy of the chart this sits in: every colour and font
 * resolved from the current theme, the caption and the source written under
 * it, so the file means the same thing outside the page.
 */
function standalone(button: HTMLElement, source: string): { svg: string; width: number; height: number } | null {
  const figure = button.closest('figure');
  // A chart is drawn at two widths and CSS shows one: download the one on screen.
  const live = figure ? [...figure.querySelectorAll('svg')].find((el) => getComputedStyle(el).display !== 'none') : undefined;
  if (!figure || !live) return null;
  const copy = live.cloneNode(true) as SVGSVGElement;
  const from = [live, ...live.querySelectorAll('*')];
  const to = [copy, ...copy.querySelectorAll('*')];
  from.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const out = to[i] as SVGElement;
    for (const p of PAINT) out.setAttribute(p, cs.getPropertyValue(p));
    // The draw-in animation leaves lines hidden until scrolled to; a file is always drawn.
    if (out.classList.contains('draw-in')) { out.removeAttribute('stroke-dasharray'); out.removeAttribute('class'); }
  });
  const [, , w, h] = (live.getAttribute('viewBox') ?? '0 0 640 200').split(/\s+/).map(Number);
  const caption = figure.querySelector('figcaption')?.getAttribute('data-caption') ?? '';
  // 13px monospace is about 8 units a character: wrap to the drawing's own width.
  const perLine = Math.max(30, Math.floor(w / 8));
  const lines = [...wrap(caption, perLine), '', ...wrap(source, perLine)];
  const pad = 24, lineH = 18, height = pad + h + 16 + lines.length * lineH + pad;
  const width = w + pad * 2;
  const body = getComputedStyle(document.body);
  const bg = body.backgroundColor || '#ffffff';
  const ink = body.color || '#111111';
  copy.setAttribute('x', String(pad));
  copy.setAttribute('y', String(pad));
  copy.setAttribute('width', String(w));
  copy.setAttribute('height', String(h));
  const text = lines.map((l, i) =>
    `<text x="${pad}" y="${pad + h + 16 + (i + 1) * lineH - 4}" fill="${ink}" font-size="13" font-family="ui-monospace, monospace"${i > lines.indexOf('') ? ' opacity="0.7"' : ''}>${esc(l)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${bg}"/>${new XMLSerializer().serializeToString(copy)}${text}</svg>`;
  return { svg, width, height };
}

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * "SVG · PNG" under a research chart: for a reporter who cannot embed a live
 * page. The file carries the caption, the date it was read and where from.
 */
export function ChartDownload({ name, source }: { name: string; source: string }) {
  const svg = (e: React.MouseEvent<HTMLButtonElement>) => {
    const out = standalone(e.currentTarget, source);
    if (out) save(new Blob([out.svg], { type: 'image/svg+xml' }), `${name}.svg`);
  };
  const png = (e: React.MouseEvent<HTMLButtonElement>) => {
    const out = standalone(e.currentTarget, source);
    if (!out) return;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([out.svg], { type: 'image/svg+xml' }));
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = out.width * scale;
      canvas.height = out.height * scale;
      const ctx = canvas.getContext('2d')!;
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => b && save(b, `${name}.png`), 'image/png');
    };
    img.src = url;
  };
  return (
    <span className="font-mono text-xs text-ink-muted inline-flex gap-3 mt-1">
      <span>Download</span>
      <button type="button" onClick={svg} className="prose-link">SVG</button>
      <button type="button" onClick={png} className="prose-link">PNG</button>
    </span>
  );
}
