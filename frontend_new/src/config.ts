/**
 * Application configuration
 * Reads from environment variables with sensible defaults
 */

export const config = {
  /**
   * WebSocket server URL
   * Override with VITE_WS_URL_NEW (preferred) or VITE_WS_URL.
   */
  wsUrl: import.meta.env.VITE_WS_URL_NEW || import.meta.env.VITE_WS_URL || 'ws://localhost:8765',
  
  /**
   * Reconnection delay in milliseconds
   */
  reconnectDelay: 2000,
  
  /**
   * Maximum team name length
   */
  maxTeamNameLength: 100,
  
  /**
   * Maximum client ID length
   */
  maxClientIdLength: 64,
} as const;

/**
 * Generate a unique client ID
 */
export function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `user_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `user_${Math.random().toString(36).substring(2, 18)}`;
}

/**
 * Get stored client ID or generate a new one.
 *
 * Uses localStorage for persistence across refreshes and browser restarts.
 * Falls back to sessionStorage when localStorage is unavailable.
 */
export function getOrCreateClientId(): string {
  const storageKey = 'chrono-buzz-client-id';
  try {
    let clientId = localStorage.getItem(storageKey);

    // One-time migration from legacy sessionStorage key.
    if (!clientId) {
      clientId = sessionStorage.getItem(storageKey);
    }

    if (!clientId) {
      clientId = generateClientId();
    }

    localStorage.setItem(storageKey, clientId);

    return clientId;
  } catch {
    let clientId = sessionStorage.getItem(storageKey);

    if (!clientId) {
      clientId = generateClientId();
      sessionStorage.setItem(storageKey, clientId);
    }

    return clientId;
  }
}
