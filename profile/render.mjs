import fs from 'node:fs';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('.', import.meta.url));
const cfg = JSON.parse(fs.readFileSync(dir + 'config.json'));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// Marching squares: returns polylines where field crosses level
function march(f, w, h, level) {
  const pts = new Map(), adj = new Map();
  const cross = (a, b) => {
    const k = a + '_' + b, t = (level - f[a]) / (f[b] - f[a]);
    pts.set(k, [a % w + t * (b % w - a % w), (a / w | 0) + t * ((b / w | 0) - (a / w | 0))]);
    return k;
  };
  const link = (a, b) => { (adj.get(a) ?? adj.set(a, []).get(a)).push(b); (adj.get(b) ?? adj.set(b, []).get(b)).push(a); };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x, edges = [[i, i + 1], [i + 1, i + w + 1], [i + w, i + w + 1], [i, i + w]];
    const k = edges.filter(([a, b]) => (f[a] > level) !== (f[b] > level)).map(([a, b]) => cross(a, b));
    for (let j = 0; j + 1 < k.length; j += 2) link(k[j], k[j + 1]);
  }
  const seen = new Set(), lines = [];
  const starts = [...adj.keys()].sort((a, b) => adj.get(a).length - adj.get(b).length);
  for (let k of starts) {
    if (seen.has(k)) continue;
    const line = [];
    while (k) { seen.add(k); line.push(pts.get(k)); k = adj.get(k).find(n => !seen.has(n)); }
    lines.push(line);
  }
  return lines;
}
function rdp(p, e) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p.at(-1)], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let max = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = L ? Math.abs(dy * (p[i][0] - a[0]) - dx * (p[i][1] - a[1])) / L : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    if (d > max) { max = d; at = i; }
  }
  return max > e ? [...rdp(p.slice(0, at + 1), e).slice(0, -1), ...rdp(p.slice(at), e)] : [a, b];
}
async function trace(file) {
  const img = sharp(file).rotate().resize({ width: 360 });
  const { data, info } = await img.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info, n = w * h;
  const alpha = data.some((v, i) => i % 4 === 3 && v < 250);
  const rgb = i => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
  const inside = new Float32Array(n).fill(1);
  if (alpha) for (let i = 0; i < n; i++) inside[i] = data[i * 4 + 3] / 255;
  else {
    const stack = [];
    for (let i = 0; i < n; i++) if (i < w || i % w === 0 || i % w === w - 1) stack.push(i);
    while (stack.length) {
      const i = stack.pop(), c = rgb(i);
      if (!inside[i] || Math.min(...c) < 215 || Math.max(...c) - Math.min(...c) > 25) continue;
      inside[i] = 0;
      for (const j of [i - 1, i + 1, i - w, i + w]) if (j >= 0 && j < n) stack.push(j);
    }
  }
  const soft = await img.clone().flatten({ background: '#fff' }).blur(1.2).toColourspace('srgb').raw().toBuffer();
  const lum = new Float32Array(n), lip = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = [soft[i * 3], soft[i * 3 + 1], soft[i * 3 + 2]];
    lum[i] = inside[i] ? (0.299 * r + 0.587 * g + 0.114 * b) / 255 : 1;
    lip[i] = inside[i] && r > 60 ? (r - g) / 255 : 0;
  }
  const keep = [[march(inside, w, h, 0.5), 80], [march(lum, w, h, 0.36), 45], [march(lip, w, h, 0.3), 20]]
    .flatMap(([ls, min]) => ls.filter(l => l.length > min)).map(l => rdp(l, 1.4))
    .sort((a, b) => Math.min(...a.map(p => p[1])) - Math.min(...b.map(p => p[1])));
  const s = Math.min(400 / h, 420 / w);
  return keep.map(l => {
    const q = l.map(([x, y]) => [40 + x * s, 20 + y * s]), f = v => v.toFixed(1);
    let d = `M${f(q[0][0])} ${f(q[0][1])}`;
    for (let i = 1; i < q.length - 1; i++) d += `Q${f(q[i][0])} ${f(q[i][1])} ${f((q[i][0] + q[i + 1][0]) / 2)} ${f((q[i][1] + q[i + 1][1]) / 2)}`;
    return d + `L${f(q.at(-1)[0])} ${f(q.at(-1)[1])}`;
  });
}
// Single-stroke tube letters on a 60x100 grid
const G = { H: 'M0 0V100M60 0V100M0 50H60', A: 'M0 100L30 0L60 100M12 62H48', R: 'M0 100V0H35C68 0 68 50 35 50H0M32 50L60 100', S: 'M58 12C40-8 0-2 2 25C4 52 60 46 58 76C56 104 15 106 0 87' };

function card(name, H, mode, loop, off, tubes, extra) {
  const dark = mode === 'dark', c = cfg.color[mode];
  const [bg, edge, text] = dark ? ['#0B0710', '#24131E', '#F7E8F0'] : ['#FFF8FB', '#F0D9E5', '#1E0E17'];
  let css = `.t{fill:none;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1 1}`;
  const pc = s => (s / loop * 100).toFixed(2);
  const paths = tubes.map((t, i) => {
    css += `.p${i}{animation:k${i} ${loop}s linear infinite}@keyframes k${i}{0%,${pc(t.at)}%{opacity:0;stroke-dashoffset:1}${pc(t.at + 0.01)}%{opacity:1}${pc(t.at + t.dur)}%,${off}%{opacity:1;stroke-dashoffset:0}${Math.min(off + 500 / loop / 10, 99.8).toFixed(2)}%{opacity:1;stroke-dashoffset:1}100%{opacity:0;stroke-dashoffset:1}}`;
    return `<path class="t p${i}" pathLength="1" d="${t.d}" stroke="${c}"${t.tf ? ` transform="${t.tf}"` : ''}/>`;
  }).join('');
  const glow = dark ? `<filter id="g" filterUnits="userSpaceOnUse" x="0" y="0" width="1280" height="${H}"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 ${H}" font-family="ui-monospace,Menlo,Consolas,monospace" fill="${text}"><style>${css}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>${glow}<rect x="1" y="1" width="1278" height="${H - 2}" rx="24" fill="${bg}" stroke="${edge}"/><g${dark ? ' filter="url(#g)"' : ''}>${paths}</g>${extra}</svg>`;
  fs.writeFileSync(`${dir}cards/${name}-${mode}.svg`, svg);
}

fs.mkdirSync(dir + 'cards', { recursive: true });
const photo = dir + cfg.portrait;
const drawn = dir + 'face.json';
const face = fs.existsSync(drawn) ? JSON.parse(fs.readFileSync(drawn)) : fs.existsSync(photo) ? await trace(photo) : [];
const head = face.map((d, i) => ({ d, at: i * 3.6 / face.length, dur: 0.6 }));
[...cfg.name].forEach((ch, i) => G[ch] && head.push({ d: G[ch], at: 1 + i * 0.6, dur: 0.9, tf: `translate(${560 + i * 120},100) scale(1.35)` }));
const role = `${cfg.role} · ${cfg.location} · @${cfg.username}`;
for (const mode of ['dark', 'light']) {
  card('header', 440, mode, 7.2, 91.7, head, `<text x="560" y="325" font-size="26">${esc(role)}</text>` + (face.length ? '' : `<text x="80" y="225" font-size="24">Add profile/portrait.jpg</text>`));
  const tubes = [{ d: 'M70 100V' + (100 + cfg.about.length * 70), at: 0, dur: 1.5 }, ...cfg.about.map((_, i) => ({ d: `M70 ${132 + i * 70}a10 10 0 1 0 .1 0`, at: 0.4 + i * 0.5, dur: 0.5 }))];
  card('about', 130 + cfg.about.length * 70, mode, 6.7, 91.8, tubes, `<text x="55" y="68" font-size="34" font-weight="700">About</text>` + cfg.about.map(([w, t], i) => `<text x="110" y="${150 + i * 70}" font-size="26"><tspan fill="${cfg.color[mode]}">${esc(w)}</tspan>  ${esc(t)}</text>`).join(''));
}

const u = cfg.username, raw = `https://raw.githubusercontent.com/${u}/${u}/output`;
const pic = (d, l, alt) => `<picture><source media="(prefers-color-scheme: dark)" srcset="${d}"><img src="${l}" width="100%" alt="${alt}"></picture>`;
const own = (n, alt) => pic(`profile/cards/${n}-dark.svg`, `profile/cards/${n}-light.svg`, alt);
fs.writeFileSync(dir + '../README.md', `${own('header', esc(role))}

${own('about', esc('About: ' + cfg.about.map(a => a.join(', ')).join('; ')))}

## Tech Stack
<p align="center"><img src="https://skillicons.dev/icons?i=${cfg.stack}&perline=7" alt="${cfg.stack}"></p>

## The Snake
${pic(raw + '/github-snake-dark.svg', raw + '/github-snake.svg', 'Red snake eating my contributions')}

<p align="center"><a href="https://www.instagram.com/harsh__agarwal___19/">Instagram</a> · <a href="https://github.com/${u}">GitHub</a> · <a href="https://www.linkedin.com/in/harsh-agarwal-0326aa222/">LinkedIn</a></p>
`);
fs.writeFileSync(dir + '../preview.html', ['dark', 'light'].map(m => `<div style="background:${m === 'dark' ? '#0d1117' : '#fff'};padding:16px;max-width:846px">` + ['header', 'about'].map(n => `<img width="100%" src="profile/cards/${n}-${m}.svg">`).join('') + '</div>').join(''));
console.log('traced lines:', face.length);
