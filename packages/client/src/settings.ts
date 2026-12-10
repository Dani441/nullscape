/** Persistent client settings (localStorage). */
import type { ClassId } from '@shared/content/types';

export type Action = 'forward' | 'back' | 'left' | 'right' | 'jump' | 'sprint' | 'ability' | 'alt' | 'interact' | 'players' | 'spectateNext' | 'menu';

/** Original Nullscape controls: WASD, Space jump, Shift sprint, E ability, R alt-ability. Interact is ours (original uses touch/prompts). */
export const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', sprint: 'ShiftLeft',
  ability: 'KeyE', alt: 'KeyR', interact: 'KeyF', players: 'Tab', spectateNext: 'KeyQ', menu: 'Escape',
};

export const ACTION_LABEL: Record<Action, string> = {
  forward: 'Move forward', back: 'Move back', left: 'Move left', right: 'Move right', jump: 'Jump', sprint: 'Sprint',
  ability: 'Ability', alt: 'Alt ability', interact: 'Interact (altars)', players: 'Player list', spectateNext: 'Spectate next', menu: 'Pause menu',
};

export type Quality = 'low' | 'medium' | 'high';
export type LayoutPref = 'auto' | 'desktop' | 'touch';

export interface Settings {
  name: string;
  cls: ClassId;
  keys: Record<Action, string>;
  sensitivity: number;
  invertY: boolean;
  autosprint: boolean | null; // null = device default
  quality: Quality | null; // null = auto
  layout: LayoutPref;
  music: number;
  sfx: number;
  ambient: number;
  fov: number;
  /** Third-person camera distance (scroll wheel / slider). */
  camDist: number;
  showFps: boolean;
}

const KEY = 'nullscape.settings.v1';
const TOKEN = 'nullscape.token.v1';

function defaults(): Settings {
  return { name: '', cls: 'charger', keys: { ...DEFAULT_KEYS }, sensitivity: 1, invertY: false, autosprint: null, quality: null, layout: 'auto', music: 0.5, sfx: 0.8, ambient: 0.6, fov: 70, camDist: 6, showFps: false };
}

export const settings: Settings = (() => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const d = defaults();
    // Roblox's default camera FOV is 70; move people still on our old default (75) to it.
    if (s.fov === 75) s.fov = 70;
    return { ...d, ...s, keys: { ...d.keys, ...(s.keys ?? {}) } };
  } catch { return defaults(); }
})();

const listeners = new Set<() => void>();
export function saveSettings() {
  localStorage.setItem(KEY, JSON.stringify(settings));
  for (const l of listeners) l();
}
export function onSettings(fn: () => void) { listeners.add(fn); }

export function getToken(): string | undefined { return localStorage.getItem(TOKEN) ?? undefined; }
export function setToken(t: string) { localStorage.setItem(TOKEN, t); }

/** Per-tab session id: survives a reload of this tab, differs between tabs. */
export function getTabId(): string {
  const KEY = 'nullscape.tab.v1';
  let id = sessionStorage.getItem(KEY);
  if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem(KEY, id); }
  return id;
}

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return ({ Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', Escape: 'Esc', Tab: 'Tab', Mouse0: 'LMB', Mouse2: 'RMB' } as Record<string, string>)[code] ?? code;
}
