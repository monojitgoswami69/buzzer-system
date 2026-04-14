export const config = {
  wsUrl: import.meta.env.VITE_WS_URL_NEW || import.meta.env.VITE_WS_URL || 'ws://localhost:8765',
  reconnectDelay: 2000,
  maxTeamNameLength: 30,
} as const;
