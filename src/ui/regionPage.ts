import type { Jobs } from '../game/jobs';

/** Page of the region behind the J key: what is broken, what it needs, and what everybody gains from it */
export function regionPage(jobs: Jobs): HTMLElement {
  const box = document.createElement('div'), list = document.createElement('div'), all = jobs.projects;
  box.innerHTML = `<p class="work-note">Onarılan: <b>${all.filter((o) => o.done).length}/${all.length}</b>. Malzemeyi <b>İşler</b> sayfasındaki onarım işleriyle taşırsınız. İlerleme kaydedilir, yarın kaldığınız yerden devam edersiniz.</p>`;
  list.className = 'work-list region-list';
  list.innerHTML = all.map(({ p, done, needs }) => `<div class="work-part${done ? ' own' : ''}"><span class="wj-i">${done ? '✅' : p.icon}</span><span class="wj-t"><b>${p.name}</b><small>${p.gain}</small>${done ? '' : needs.map((n) => `<small class="rg-need">${n.icon} ${n.name} <i><u style="width:${(n.have / n.count) * 100}%"></u></i> ${n.have}/${n.count}</small>`).join('')}</span></div>`).join('');
  box.append(list);
  return box;
}
