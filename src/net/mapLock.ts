import type { MapId } from '../world/worldTypes';

/** Same list as in server/mapLock.mjs, which has the last word */
const LOCKED: readonly MapId[] = ['kanyon_parkuru', 'buzul_parkuru', 'nehir_parkuru', 'kanyon_bolgesi', 'buzul_bolgesi', 'nehir_bolgesi', 'dort_diyar'];
const STORE = 'terra_map_code';

/** Asks for the code of the maps that are not open to everybody yet. The server checks it; it is never part of the game's files. */
export class MapLock {
  /** The code the server took, sent along when joining a room */
  code: string | null = null;
  private asking: Promise<boolean> | null = null;
  /** Called when the server has taken a code */
  onOpen: (() => void) | null = null;
  private saved = ((): string | null => { try { return localStorage.getItem(STORE); } catch { return null; } })();

  /** Settled once it is known whether the code of the last visit still holds */
  readonly known: Promise<unknown>;

  constructor(private readonly url: () => string) {
    this.mark();
    // A code from the last visit opens the maps without a question
    this.known = this.saved ? this.check(this.saved) : Promise.resolve();
  }

  isLocked(map: MapId): boolean { return this.code === null && LOCKED.includes(map); }

  /** True once the map may be entered */
  async ask(map: MapId): Promise<boolean> {
    if (!this.isLocked(map)) return true;
    if (this.saved && (await this.check(this.saved)) === 'ok') return true;
    return (this.asking ??= this.dialog().finally(() => { this.asking = null; }));
  }

  /** The server no longer takes the code */
  forget(): void { if (this.code === null) return; this.code = this.saved = null; this.mark(); }

  private mark(): void {
    for (const card of document.querySelectorAll<HTMLElement>('.map-card')) card.classList.toggle('locked', this.isLocked(card.dataset.map as MapId));
  }

  private check(code: string): Promise<'ok' | 'wrong' | 'wait' | 'offline'> {
    return new Promise((resolve) => {
      let ws: WebSocket;
      const end = (r: 'ok' | 'wrong' | 'wait' | 'offline'): void => {
        clearTimeout(timer);
        try { ws?.close(); } catch { /* closed already */ }
        if (r === 'ok') {
          this.code = code;
          try { localStorage.setItem(STORE, code); } catch { /* asked again next time */ }
          this.mark();
          this.onOpen?.();
        }
        resolve(r);
      };
      const timer = window.setTimeout(() => end('offline'), 8000);
      try { ws = new WebSocket(this.url()); } catch { end('offline'); return; }
      ws.onopen = () => ws.send(JSON.stringify({ t: 'unlock', code }));
      ws.onerror = () => end('offline');
      ws.onmessage = (e) => {
        try {
          const m = JSON.parse(String(e.data)) as { t?: string; ok?: boolean; wait?: boolean };
          if (m.t === 'unlock') end(m.ok ? 'ok' : m.wait ? 'wait' : 'wrong');
        } catch { /* not for us */ }
      };
    });
  }

  private dialog(): Promise<boolean> {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'overlay lock-overlay';
      box.innerHTML = `<form class="help-card lock-card" role="dialog" aria-label="Harita şifresi" autocomplete="off"><b>🔒 Bu harita henüz açık değil</b><span>Girmek için şifreyi yaz.</span>
        <input type="text" class="lock-code" maxlength="40" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Şifre"><small role="alert"></small>
        <div><button type="button" class="dt-btn">Vazgeç</button><button type="submit" class="dt-btn active">Gir</button></div></form>`;
      const input = box.querySelector('input')!, note = box.querySelector('small')!, go = box.querySelector<HTMLButtonElement>('[type=submit]')!;
      const end = (ok: boolean): void => { box.remove(); resolve(ok); };
      box.querySelector('[type=button]')!.addEventListener('click', () => end(false));
      box.addEventListener('keydown', (e) => { if (e.key === 'Escape') end(false); e.stopPropagation(); });
      box.querySelector('form')!.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = input.value.trim();
        if (!code || go.disabled) return;
        go.disabled = true;
        note.textContent = 'Bakılıyor…';
        const r = await this.check(code);
        go.disabled = false;
        if (!box.isConnected) return;
        if (r === 'ok') { end(true); return; }
        note.textContent = r === 'wrong' ? 'Şifre yanlış' : r === 'wait' ? 'Çok fazla deneme oldu, biraz bekle' : 'Sunucuya ulaşılamadı, yeniden dene';
        input.select();
      });
      document.getElementById('app')!.appendChild(box);
      input.focus();
    });
  }
}
