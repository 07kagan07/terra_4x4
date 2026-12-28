import { STATS, type StatRow } from '../game/sessionStats';

const el = (tag: string, cls = '', text = ''): HTMLElement => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
};
const shown = (i: number, v: number): string => (i < STATS.length - 1 ? String(v) : `${(v / 1000).toFixed(v < 9950 ? 1 : 0)} km`);

/** Who broke what: only at the end of a session, never while driving. */
export class SessionBoard {
  private readonly root = el('div', 'overlay hidden');
  private readonly card = el('div', 'help-card board-card');

  constructor() {
    this.root.id = 'session-board';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Oturum sonu');
    this.root.append(this.card);
    document.getElementById('app')!.append(this.root);
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape') this.hide(); });
  }

  hide(): void { this.root.classList.add('hidden'); }

  show(rows: StatRow[], me: number): void {
    const trouble = (r: StatRow): number => r.n[0] + r.n[1] + r.n[2];
    const list = [...rows].sort((a, b) => trouble(b) - trouble(a) || b.n[7] - a.n[7]).slice(0, 10), many = list.length > 1;
    const best = STATS.map((_, i) => Math.max(...list.map((r) => r.n[i])));
    const head = el('div', 'board-head');
    head.append(el('h2', '', '🏁 Oturum bitti'));
    const awards = el('div', 'board-awards');
    if (many) {
      STATS.forEach((s, i) => {
        const w = list.filter((r) => r.n[i] === best[i]);
        if (best[i] < (i === 7 ? 100 : 1) || w.length > 1) return;
        const a = el('span');
        a.append(`${s.icon} ${s.title}: `, el('b', '', w[0].name), ` ${shown(i, best[i])}`);
        awards.append(a);
      });
      const clean = list.filter((r) => trouble(r) === 0 && r.n[7] > 1000);
      if (clean.length === 1) { const a = el('span'); a.append('😇 Hasarsız: ', el('b', '', clean[0].name)); awards.append(a); }
    }
    const table = el('table', 'board-table'), top = el('tr');
    top.append(el('th', '', ''));
    for (const s of STATS) { const h = el('th'); h.title = s.name; h.append(el('i', '', s.icon), el('small', '', s.name)); top.append(h); }
    table.append(top);
    for (const r of list) {
      const tr = el('tr', many && r.id === me ? 'me' : ''), name = el('td'), dot = el('i', 'board-dot');
      dot.style.background = r.color;
      name.append(dot, r.name);
      tr.append(name, ...r.n.map((v, i) => el('td', !v ? 'none' : many && v === best[i] ? 'best' : '', shown(i, v))));
      table.append(tr);
    }
    const go = el('button', 'btn-primary', 'TAMAM');
    go.addEventListener('click', () => this.hide());
    this.card.replaceChildren(head, awards, table, go);
    this.root.classList.remove('hidden');
  }
}
