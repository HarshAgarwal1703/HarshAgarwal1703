import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('.', import.meta.url));
const cfg = JSON.parse(fs.readFileSync(dir + 'config.json'));
const token = process.env.GITHUB_TOKEN;
if (!token) { console.log('No GITHUB_TOKEN: live cards are drawn on GitHub only.'); process.exit(0); }
const query = `query($u:String!){user(login:$u){followers{totalCount}
 repositories(ownerAffiliations:OWNER,privacy:PUBLIC,isFork:false,first:100,orderBy:{field:PUSHED_AT,direction:DESC}){totalCount nodes{name url description stargazerCount primaryLanguage{name} languages(first:10){edges{size node{name}}}}}
 contributionsCollection{totalCommitContributions totalPullRequestContributions totalIssueContributions contributionCalendar{totalContributions weeks{contributionDays{date contributionCount weekday}}}}}}`;
const res = await (await fetch('https://api.github.com/graphql', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ query, variables: { u: cfg.username } }) })).json();
if (!res.data?.user) throw new Error(JSON.stringify(res.errors ?? res));
const me = res.data.user, repos = me.repositories.nodes.filter(r => r.name !== cfg.username);
const cc = me.contributionsCollection, cal = cc.contributionCalendar;
const days = cal.weeks.flatMap(w => w.contributionDays);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\|/g, '&#124;').replace(/\s+/g, ' ');
const txt = (x, y, s, size = 22, fill = '#ffe5ea', extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${esc(s)}</text>`;
const save = (name, h, title, body) => fs.writeFileSync(`${dir}cards/${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 ${h}" font-family="ui-monospace,Consolas,monospace"><style>.g{animation:in 1.5s ease-out both;transform-box:fill-box;transform-origin:left bottom}@keyframes in{from{opacity:0;transform:scale(.2)}}@media (prefers-reduced-motion:reduce){.g{animation:none}}</style><rect width="1280" height="${h}" rx="24" fill="#0b0710"/>${txt(40, 55, title, 30, '#ff1744', 'font-weight="700"')}${body}</svg>`);

// streaks
let run = 0, best = 0;
for (const d of days) { run = d.contributionCount ? run + 1 : 0; best = Math.max(best, run); }
let now = 0, i = days.length - 1;
if (!days[i].contributionCount) i--;
while (i >= 0 && days[i--].contributionCount) now++;
const stats = [['Contributions', cal.totalContributions], ['Commits', cc.totalCommitContributions], ['Pull requests', cc.totalPullRequestContributions], ['Issues', cc.totalIssueContributions], ['Repos', me.repositories.totalCount], ['Stars', repos.reduce((a, r) => a + r.stargazerCount, 0)], ['Current streak', now], ['Best streak', best]];
save('stats', 320, 'My GitHub in numbers (activity: last 12 months)', stats.map(([l, v], n) => { const x = 40 + (n % 4) * 305, y = 140 + (n / 4 | 0) * 110; return txt(x, y, v, 52, '#ff5c75') + txt(x, y + 32, l, 20); }).join(''));

// heatmap
const shade = c => !c ? '#1d1620' : c < 3 ? '#ffc1cc' : c < 6 ? '#ff7a90' : c < 10 ? '#ff1744' : '#b00020';
save('calendar', 250, 'All contributions', cal.weeks.map((w, x) => w.contributionDays.map(d => `<rect class="g" style="animation-delay:${x * 30}ms" x="${42 + x * 22.5}" y="${80 + d.weekday * 22}" width="18" height="18" rx="4" fill="${shade(d.contributionCount)}"/>`).join('')).join(''));

const bars = (name, title, data) => {
  const max = Math.max(1, ...data.map(d => d[1])), w = 1200 / data.length;
  save(name, 340, title, data.map(([l, v], n) => `<rect class="g" x="${40 + n * w + 8}" y="${290 - v / max * 180}" width="${w - 16}" height="${v / max * 180 + 2}" rx="6" fill="#ff1744"/>` + txt(40 + n * w + w / 2, 280 - v / max * 180, v, 18, '#ffc1cc', 'text-anchor="middle"') + txt(40 + n * w + w / 2, 320, l, 18, '#ff8a9b', 'text-anchor="middle"')).join(''));
};
const months = {};
for (const d of days) months[d.date.slice(0, 7)] = (months[d.date.slice(0, 7)] ?? 0) + d.contributionCount;
bars('monthly', 'Contributions by month', Object.entries(months).slice(-12).map(([m, v]) => [new Date(m + '-02').toLocaleString('en', { month: 'short' }), v]));
bars('weekday', 'Which days I code', ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((n, k) => [n, days.filter(d => d.weekday === k).reduce((a, d) => a + d.contributionCount, 0)]));

const size = {};
for (const r of repos) for (const e of r.languages.edges) size[e.node.name] = (size[e.node.name] ?? 0) + e.size;
const total = Object.values(size).reduce((a, b) => a + b, 0) || 1;
const top = Object.entries(size).sort((a, b) => b[1] - a[1]).slice(0, 6);
save('languages', 90 + top.length * 45, 'Languages across my repos', top.map(([l, v], n) => { const y = 90 + n * 45, p = v / total * 100; return txt(40, y + 16, l, 20) + `<rect class="g" x="300" y="${y}" width="${Math.max(6, p * 8)}" height="20" rx="10" fill="${['#ffc1cc', '#ff8a9b', '#ff5c75', '#ff1744', '#d50032', '#9b0024'][n]}"/>` + txt(1140, y + 16, p.toFixed(1) + '%', 20); }).join(''));

const img = (n, alt) => `<img src="profile/cards/${n}.svg" width="100%" alt="${alt}">`;
const skills = [['Languages', 'python,java,c,cpp,js'], ['Web Development', 'html,css,react,nodejs,nextjs'], ['Data and Databases', 'python,mysql'], ['Tools', 'git,github,vscode']];
const u = cfg.username, raw = `https://raw.githubusercontent.com/${u}/${u}/output`;
const role = esc(`${cfg.role} · ${cfg.location} · @${u}`);
const pic = n => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${n}-dark.svg"><img src="profile/cards/${n}-light.svg" width="100%" alt="${n}: ${role}"></picture>`;
fs.writeFileSync(dir + '../README.md', `${pic('header')}

${pic('about')}

## Skills
| Area | Tools |
|---|---|
${skills.map(([a, s]) => `| **${a}** | <img src="https://skillicons.dev/icons?i=${s}" height="40" alt="${s}"> |`).join('\n')}

## Analytics
${[['stats', 'GitHub numbers'], ['calendar', 'Contribution calendar'], ['monthly', 'Contributions by month'], ['weekday', 'Contributions by weekday'], ['languages', 'Languages']].map(([n, a]) => img(n, a)).join('\n')}

## Projects and Repositories
| Repository | About | Language | Stars |
|---|---|---|---|
${repos.slice(0, 8).map(r => `| [${r.name}](${r.url}) | ${esc(r.description ?? '')} | ${r.primaryLanguage?.name ?? ''} | ${r.stargazerCount} |`).join('\n')}

[See all my repositories](https://github.com/${u}?tab=repositories)

## The Snake
<picture><source media="(prefers-color-scheme: dark)" srcset="${raw}/github-snake-dark.svg"><img src="${raw}/github-snake.svg" width="100%" alt="Red snake eating my contributions"></picture>

## Connect
[Instagram](https://www.instagram.com/harsh__agarwal___19/) · [LinkedIn](https://www.linkedin.com/in/harsh-agarwal-0326aa222/) · [GitHub](https://github.com/${u})
`);
console.log('live cards and README written');
