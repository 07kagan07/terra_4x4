import type { Jobs } from '../game/jobs';

type Row = Jobs['projects'][number];
const bars = (needs: Row['needs']): string => needs.map((n) => `<small class="rg-need">${n.icon} ${n.name} <i><u style="width:${(n.have / n.count) * 100}%"></u></i> ${n.have}/${n.count}</small>`).join('');
const card = (icon: string, name: string, gain: string, extra: string, cls = ''): string => `<div class="work-part${cls}"><span class="wj-i">${icon}</span><span class="wj-t"><b>${name}</b><small>${gain}</small>${extra}</span></div>`;

/** Page of the region behind the J key: what is broken, what it needs, and what everybody gains from it */
export function regionPage(jobs: Jobs): HTMLElement {
  const box = document.createElement('div'), list = document.createElement('div'), all = jobs.projects;
  if (jobs.grows) return growPage(jobs, box);
  box.innerHTML = `<p class="work-note">Onarılan: <b>${all.filter((o) => o.done).length}/${all.length}</b>. Malzemeyi <b>İşler</b> sayfasındaki onarım işleriyle taşırsınız. İlerleme kaydedilir, yarın kaldığınız yerden devam edersiniz.</p>`;
  list.className = 'work-list region-list';
  list.innerHTML = all.map(({ p, done, needs }) => card(done ? '✅' : p.icon, p.name, p.gain, done ? '' : bars(needs), done ? ' own' : '')).join('');
  box.append(list);
  return box;
}

/** The large map: every land with its repairs and its places, each place with the stage it is working on */
function growPage(jobs: Jobs, box: HTMLElement): HTMLElement {
  const all = jobs.projects.filter((o) => o.p.place !== 'ticaret'), [trade, works] = jobs.projects.filter((o) => o.p.place === 'ticaret');
  // Repairs carry the number of their part in the counter, places its letter
  const land = (o: Row): string => (o.p.place ? (o.p.place === 'kamp' ? 'm' : o.p.place[0]) : 'bvok'[Math.floor(Number(o.p.needs[0].slot.slice(1)) / 6)]);
  const shut = (o: Row): string => (!o.done && o.p.after && !jobs.opened(o.p) ? ` • ${o.p.after}` : '');
  const html = [['m', '🏘️ Kasaba'], ['o', '🌲 Orman'], ['v', '🌧️ Yağmur Vadisi'], ['b', '❄️ Buzul'], ['k', '🏜️ Kızıl Kanyon']].map(([key, title]) => {
    const mine = all.filter((o) => land(o) === key), rows: Array<{ v: number; html: string }> = [];
    for (const o of mine.filter((q) => !q.p.place)) rows.push({ v: o.done ? 3 : jobs.waits(o.p) ? 1 : 0, html: card(o.done ? '✅' : o.p.icon, o.p.name, `${o.p.gain}${shut(o)}`, o.done ? '' : bars(o.needs), o.done ? ' own' : '') });
    for (const place of new Set(mine.filter((q) => q.p.place).map((q) => q.p.place!))) {
      const steps = mine.filter((q) => q.p.place === place), now = steps.find((q) => !q.done), dots = `<em class="rg-dots">${steps.map((q) => (q.done ? '●' : '○')).join('')}</em>`, o = now ?? steps[steps.length - 1], waits = now !== undefined && jobs.waits(now.p);
      rows.push({ v: now ? (waits ? 1 : 0) : 3, html: card(now ? o.p.icon : '✅', `${now ? o.p.name : o.p.name.split(':')[0]} ${dots}`, now ? `${o.p.gain}${now && shut(now) ? shut(now) : waits ? ' • malzemesi henüz üretilmiyor' : ''}` : 'Tamamlandı', now ? bars(o.needs) : '', now ? '' : ' own') });
    }
    return `<h4 class="rg-land">${title} <span>${mine.filter((o) => o.done).length}/${mine.length}</span></h4><div class="work-list region-list">${rows.sort((a, b) => a.v - b.v).map((r) => r.html).join('')}</div>`;
  }).join('');
  const done = all.filter((o) => o.done).length;
  box.innerHTML = `<p class="work-note">Diyarın tamamı: <b>%${Math.floor((done / all.length) * 100)}</b> (${done}/${all.length}). Taşıdığınız her yük bir yeri onarır ya da büyütür. İlerleme kaydedilir, yarın kaldığınız yerden devam edersiniz.</p>${trade && !jobs.waits(trade.p) ? card(trade.p.icon, trade.p.name, trade.p.gain, '') : ''}${works && jobs.opened(works.p) ? card(works.done ? '✅' : works.p.icon, works.p.name, `${works.p.gain}${works.done ? '' : ' • 3.000 kg taşıyan römork ister'}`, works.done ? '' : bars(works.needs), works.done ? ' own' : '') : ''}${html}`;
  return box;
}
