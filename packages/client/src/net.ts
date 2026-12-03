/** WebSocket client with automatic reconnection and server-clock sync. */
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from '@shared/protocol';
import { getTabId, getToken, setToken, settings } from './settings';
import { guard } from './diag';

type Handler = (m: ServerMsg) => void;

export class Net {
  ws: WebSocket | null = null;
  id = '';
  connected = false;
  private handlers = new Set<Handler>();
  private retry = 0;
  private offset = 0; // serverTime - localTime
  private rtt = 0.1;
  private pingTimer = 0;
  private wantOpen = true;
  device: 'desktop' | 'touch' = 'desktop';
  onStatus: (s: 'connecting' | 'online' | 'offline') => void = () => {};

  url() {
    const env = import.meta.env.VITE_SERVER_URL as string | undefined;
    if (env) return env.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws';
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }

  connect() {
    this.wantOpen = true;
    this.onStatus('connecting');
    const ws = new WebSocket(this.url());
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.connected = true;
      this.onStatus('online');
      this.rehello();
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ t: 'ping', at: performance.now() / 1000 }), 2000);
      this.send({ t: 'ping', at: performance.now() / 1000 });
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'welcome') { this.id = m.id; setToken(m.token); this.offset = m.serverTime - performance.now() / 1000; }
      if (m.t === 'pong') {
        const t = performance.now() / 1000;
        const rtt = t - m.at;
        this.rtt = this.rtt * 0.8 + rtt * 0.2;
        const off = m.serverTime + rtt / 2 - t;
        this.offset = Math.abs(off - this.offset) > 0.5 ? off : this.offset * 0.9 + off * 0.1;
      }
      for (const h of this.handlers) guard(`msg ${m.t}`, () => h(m));
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.connected = false;
      clearInterval(this.pingTimer);
      this.onStatus('offline');
      // 4000 = this session was taken over by a newer connection of the same tab; don't fight over it.
      if (!this.wantOpen || ev.code === 4000) return;
      const delay = Math.min(8000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  /** Re-send hello (e.g. after name/class change). */
  rehello() { this.send({ t: 'hello', v: PROTOCOL_VERSION, name: settings.name || 'Player', token: getToken(), tab: getTabId(), cls: settings.cls, device: this.device }); }

  on(h: Handler) { this.handlers.add(h); return () => this.handlers.delete(h); }
  send(m: ClientMsg) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  /** Current server time in seconds. */
  serverNow() { return performance.now() / 1000 + this.offset; }
  get ping() { return Math.round(this.rtt * 1000); }
}

export const net = new Net();
