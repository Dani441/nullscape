/** Client-side application state shared by UI and game. */
import type { IntermissionInfo, LobbyInfo, Profile, RunInfo, RunSummary } from '@shared/protocol';
import { defaultProfile } from '@shared/protocol';

export const app = {
  status: 'connecting' as 'connecting' | 'online' | 'offline',
  profile: defaultProfile() as Profile,
  lobby: null as LobbyInfo | null,
  run: null as RunInfo | null,
  inter: null as IntermissionInfo | null,
  summary: null as RunSummary | null,
  screen: 'main' as 'main' | 'lobby' | 'game' | 'summary',
  menuTab: 'play' as 'play' | 'classes' | 'codex' | 'stats' | 'leaderboard' | 'settings' | 'join',
  paused: false,
  error: '' as string,
};

export type App = typeof app;
