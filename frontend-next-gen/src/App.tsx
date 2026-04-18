import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { config } from './config';
import { useWebSocket } from './hooks/useWebSocket';
import type {
  BuzzerStatus,
  BuzzResult,
  BuzzRejectedCode,
  ConnectedClient,
  ConnectionStatus,
  ServerMessage,
} from './types';
import './App.css';

const MID_ROUND_ENTRY_MESSAGE = "you aren't allowed to enter mid-round";
const CLIENT_TEAM_NAME_STORAGE_KEY = 'buzzer_client_team_name';
const ADMIN_USERNAME_STORAGE_KEY = 'buzzer_admin_username';
const ADMIN_PASSWORD_STORAGE_KEY = 'buzzer_admin_password';
const reactionTimeFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const AUTO_CLICK_SAMPLE_SIZE = 10;
const AUTO_CLICK_BLOCK_MS = 5000;
const AUTO_CLICK_MAX_BLOCKED_GAP_MS = 100;
const AUTO_CLICK_BLOCK_MESSAGE = 'Auto-clicker pattern detected. Buzzing is blocked for 5 seconds.';

function readStoredAdminCredentials(): { username: string; password: string } {
  try {
    return {
      username: localStorage.getItem(ADMIN_USERNAME_STORAGE_KEY) ?? '',
      password: localStorage.getItem(ADMIN_PASSWORD_STORAGE_KEY) ?? '',
    };
  } catch {
    return { username: '', password: '' };
  }
}

function writeStoredAdminCredentials(username: string, password: string): void {
  try {
    localStorage.setItem(ADMIN_USERNAME_STORAGE_KEY, username);
    localStorage.setItem(ADMIN_PASSWORD_STORAGE_KEY, password);
  } catch {
    // Ignore browser storage restrictions and continue normal login flow.
  }
}

function readStoredClientTeamName(): string {
  try {
    const teamName = localStorage.getItem(CLIENT_TEAM_NAME_STORAGE_KEY) ?? '';
    return teamName.toUpperCase().trim().slice(0, config.maxTeamNameLength);
  } catch {
    return '';
  }
}

function writeStoredClientTeamName(teamName: string): void {
  try {
    localStorage.setItem(CLIENT_TEAM_NAME_STORAGE_KEY, teamName);
  } catch {
    // Ignore browser storage restrictions and continue normal join flow.
  }
}

function mapBuzzRejection(code: BuzzRejectedCode, reason: string): string {
  switch (code) {
    case 'TIMESTAMP_TOO_LATE':
      return 'Your enable signal arrived too late for this round. Try the next round.';
    case 'TIMESTAMP_BEFORE_ENABLE':
      return 'Clock mismatch detected. Please refresh and try again.';
    case 'RATE_LIMITED':
      return 'Too many buzz attempts. Please wait a moment.';
    case 'INVALID_CHALLENGE':
      return 'Round token expired. Wait for the next enable signal.';
    default:
      return reason || 'Buzz rejected. Please try again next round.';
  }
}

function getCurrentTimestamp(): number {
  if (typeof performance !== 'undefined' && Number.isFinite(performance.timeOrigin)) {
    return (performance.timeOrigin + performance.now()) / 1000;
  }

  return Date.now() / 1000;
}

function formatReactionTime(ms: number): string {
  if (!Number.isFinite(ms)) {
    return '0';
  }

  const normalized = Math.round(ms * 100) / 100;
  return reactionTimeFormatter.format(normalized);
}

function getWholeMilliseconds(ms: number): number {
  if (!Number.isFinite(ms)) {
    return 0;
  }

  return Math.max(0, Math.trunc(ms));
}

function isSuspiciousAutoClickPattern(gapsMs: number[]): boolean {
  if (gapsMs.length < AUTO_CLICK_SAMPLE_SIZE) {
    return false;
  }

  const roundedGaps = gapsMs.map((gapMs) => Math.round(gapMs));
  const firstRoundedGap = roundedGaps[0];

  if (firstRoundedGap < 0 || firstRoundedGap > AUTO_CLICK_MAX_BLOCKED_GAP_MS) {
    return false;
  }

  if (!roundedGaps.every((gapMs) => gapMs === firstRoundedGap)) {
    return false;
  }

  return true;
}

function pseudoRandom(seed: number): number {
  const value = Math.sin(seed) * 10000;
  return value - Math.floor(value);
}

function ScaledText({ text, maxFontSizeRem = 1.4, minFontSizeRem = 0.6 }: { text: string, maxFontSizeRem?: number, minFontSizeRem?: number }) {
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (containerRef.current) {
      const el = containerRef.current;
      el.style.fontSize = `${maxFontSizeRem}rem`;

      let size = maxFontSizeRem;
      while (size > minFontSizeRem) {
        if (el.scrollWidth > el.clientWidth) {
          size -= 0.05;
          el.style.fontSize = `${size}rem`;
        } else {
          break;
        }
      }
    }
  }, [text, maxFontSizeRem, minFontSizeRem]);

  return <span ref={containerRef}>{text}</span>;
}

function App() {
  const storedAdminCredentialsRef = useRef(readStoredAdminCredentials());

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');

  const [draftTeamName, setDraftTeamName] = useState(() => readStoredClientTeamName());
  const [lockedTeamName, setLockedTeamName] = useState('');
  const [isJoined, setIsJoined] = useState(false);
  const [entryMessage, setEntryMessage] = useState<string | null>(null);

  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [adminUsername, setAdminUsername] = useState(storedAdminCredentialsRef.current.username);
  const [adminPassword, setAdminPassword] = useState(storedAdminCredentialsRef.current.password);
  const adminUsernameRef = useRef(storedAdminCredentialsRef.current.username);
  const adminPasswordRef = useRef(storedAdminCredentialsRef.current.password);
  const adminTokenRef = useRef<string | null>(null);

  const isAdminRoute = new URLSearchParams(window.location.search).get('admin') === 'trustmebro';

  const [buzzerStatus, setBuzzerStatus] = useState<BuzzerStatus>('disabled');
  const [connectedClients, setConnectedClients] = useState<ConnectedClient[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);
  const [timeline, setTimeline] = useState<BuzzResult[]>([]);

  const wholeMsCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const item of timeline) {
      const wholeMs = getWholeMilliseconds(item.reaction_time_ms);
      counts.set(wholeMs, (counts.get(wholeMs) ?? 0) + 1);
    }
    return counts;
  }, [timeline]);

  const [hasBuzzed, setHasBuzzed] = useState(false);
  const [pendingBuzz, setPendingBuzz] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isEnabling, setIsEnabling] = useState(false);
  const [isRoundArmed, setIsRoundArmed] = useState(false);
  const [buzzMessage, setBuzzMessage] = useState<string | null>(null);
  const [autoClickBlockedUntilMs, setAutoClickBlockedUntilMs] = useState<number | null>(null);

  const challengeRef = useRef<string | null>(null);
  const clientReceivedAtRef = useRef<number | null>(null);
  const recentBuzzGapHistoryMsRef = useRef<number[]>([]);
  const teamNameRef = useRef<HTMLDivElement>(null);
  const clickAnimationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enablingAnimationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBuzzCycleRefs = useCallback(() => {
    challengeRef.current = null;
    clientReceivedAtRef.current = null;
    setIsRoundArmed(false);
    setHasBuzzed(false);
    setPendingBuzz(false);
    setIsAnimating(false);
    setBuzzMessage(null);
  }, []);

  const handleMessage = useCallback(
    (message: ServerMessage) => {
      switch (message.type) {
        case 'registration_bootstrap': {
          setBuzzerStatus(message.status);
          setConnectedClients(message.clients);
          setConnectedCount(message.connected_clients_count);
          setTimeline(message.timeline);

          const selfClient = message.clients.find((client) => client.is_you);
          if (selfClient && isJoined) {
            setLockedTeamName(selfClient.team_name);
          }

          if (message.status !== 'enabled') {
            clearBuzzCycleRefs();
          }

          if (!isJoined) {
            if (message.status === 'unavailable') {
              setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
            } else if (message.status === 'disabled') {
              setEntryMessage(null);
            }
          }
          break;
        }
        case 'connected_clients_update': {
          setConnectedClients(message.clients);
          setConnectedCount(message.connected_clients_count);

          const selfClient = message.clients.find((client) => client.is_you);
          if (selfClient && isJoined) {
            setLockedTeamName(selfClient.team_name);
          }
          break;
        }
        case 'buzz_timeline_update': {
          setTimeline(message.timeline);
          break;
        }
        case 'buzzer_enabled': {
          setBuzzerStatus('enabled');
          const challenge = message.challenge ?? null;
          challengeRef.current = challenge;
          // Use local receive timestamp for fairness and backend latency validation.
          clientReceivedAtRef.current = getCurrentTimestamp();
          setIsRoundArmed(challenge !== null);
          setHasBuzzed(false);
          setPendingBuzz(false);
          setIsAnimating(false);
          setBuzzMessage(null);

          setIsEnabling(true);
          if (enablingAnimationTimerRef.current) {
            clearTimeout(enablingAnimationTimerRef.current);
          }
          enablingAnimationTimerRef.current = setTimeout(() => {
            setIsEnabling(false);
          }, 500);
          break;
        }
        case 'buzzer_disabled': {
          setBuzzerStatus('disabled');
          clearBuzzCycleRefs();
          setIsEnabling(false);
          if (!isJoined) {
            setEntryMessage(null);
          }
          break;
        }
        case 'buzzer_unavailable': {
          setBuzzerStatus('unavailable');
          clearBuzzCycleRefs();
          setIsEnabling(false);
          if (!isJoined && !isAdminRoute) {
            setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
          }
          break;
        }
        case 'buzz_accepted': {
          setHasBuzzed(true);
          setPendingBuzz(false);
          setBuzzMessage(null);
          setIsAnimating(true);

          if (clickAnimationTimerRef.current) {
            clearTimeout(clickAnimationTimerRef.current);
          }
          clickAnimationTimerRef.current = setTimeout(() => {
            setIsAnimating(false);
          }, 900);
          break;
        }
        case 'buzz_rejected': {
          setPendingBuzz(false);
          setBuzzMessage(mapBuzzRejection(message.code, message.reason));
          break;
        }
        case 'admin_login_success': {
          adminTokenRef.current = message.token;
          setIsAdminAuthenticated(true);
          setEntryMessage(null);

          const usernameToSave = adminUsernameRef.current.trim();
          const passwordToSave = adminPasswordRef.current;
          if (usernameToSave && passwordToSave) {
            storedAdminCredentialsRef.current = {
              username: usernameToSave,
              password: passwordToSave,
            };
            writeStoredAdminCredentials(usernameToSave, passwordToSave);
          }
          break;
        }
        case 'admin_login_failed': {
          setEntryMessage(message.message || 'Invalid credentials');
          setIsAdminAuthenticated(false);
          adminTokenRef.current = null;
          break;
        }
        case 'error': {
          if (
            message.code === 'TOKEN_INVALID_OR_EXPIRED' ||
            message.code === 'AUTH_FAILED' ||
            message.code === 'TOKEN_REQUIRED'
          ) {
            setIsAdminAuthenticated(false);
            adminTokenRef.current = null;
            setEntryMessage(message.message || 'Session expired. Please log in again.');
          } else if (message.code === 'NAME_CHANGE_NOT_ALLOWED') {
            setIsJoined(false);
            setLockedTeamName('');
            setBuzzerStatus('unavailable');
            setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
          } else if (!isJoined) {
            setEntryMessage(message.message);
          }
          break;
        }
        case 'pong':
          break;
      }
    },
    [clearBuzzCycleRefs, isJoined, isAdminRoute]
  );

  const handleConnect = useCallback(() => {
    setConnectionStatus('connected');
  }, []);

  const handleDisconnect = useCallback(() => {
    setConnectionStatus('disconnected');
    setIsJoined(false);
    setIsAdminAuthenticated(false);
    setLockedTeamName('');
    setBuzzerStatus('disabled');
    setIsEnabling(false);
    setAutoClickBlockedUntilMs(null);
    adminTokenRef.current = null;
    recentBuzzGapHistoryMsRef.current = [];
    clearBuzzCycleRefs();
  }, [clearBuzzCycleRefs]);

  const { send, connect } = useWebSocket({
    onMessage: handleMessage,
    onConnect: handleConnect,
    onDisconnect: handleDisconnect,
    autoReconnect: true,
  });

  useEffect(() => {
    connect();
  }, [connect]);

  useEffect(() => {
    adminUsernameRef.current = adminUsername;
  }, [adminUsername]);

  useEffect(() => {
    adminPasswordRef.current = adminPassword;
  }, [adminPassword]);

  useEffect(() => {
    if (connectionStatus === 'connected') {
      if (!isAdminRoute) {
        send({
          type: 'register_client',
          timestamp: getCurrentTimestamp(),
        });
      }
    }
  }, [connectionStatus, send, isAdminRoute]);

  useEffect(() => {
    return () => {
      if (clickAnimationTimerRef.current) {
        clearTimeout(clickAnimationTimerRef.current);
      }

      if (enablingAnimationTimerRef.current) {
        clearTimeout(enablingAnimationTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (autoClickBlockedUntilMs === null) {
      return;
    }

    const remainingMs = autoClickBlockedUntilMs - Date.now();
    if (remainingMs <= 0) {
      setAutoClickBlockedUntilMs(null);
      setBuzzMessage((currentMessage) =>
        currentMessage === AUTO_CLICK_BLOCK_MESSAGE ? null : currentMessage
      );
      return;
    }

    const timerId = window.setTimeout(() => {
      setAutoClickBlockedUntilMs(null);
      setBuzzMessage((currentMessage) =>
        currentMessage === AUTO_CLICK_BLOCK_MESSAGE ? null : currentMessage
      );
    }, remainingMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [autoClickBlockedUntilMs]);

  useEffect(() => {
    if (isJoined && teamNameRef.current) {
      const el = teamNameRef.current;
      el.style.fontSize = '4.5rem';

      let size = 4.5;
      while (size > 1.0) {
        if (el.scrollWidth > el.clientWidth) {
          size -= 0.1;
          el.style.fontSize = `${size}rem`;
        } else {
          break;
        }
      }
    }
  }, [isJoined, lockedTeamName]);

  const isAutoClickBlocked =
    autoClickBlockedUntilMs !== null &&
    autoClickBlockedUntilMs > Date.now();

  const isBuzzAllowed =
    buzzerStatus === 'enabled' &&
    !hasBuzzed &&
    !pendingBuzz &&
    isRoundArmed &&
    !isAutoClickBlocked;

  const buzzerDisabled = !isBuzzAllowed;

  const trackBuzzGapAndMaybeBlockAutoClicker = useCallback((gapMs: number): boolean => {
    if (!Number.isFinite(gapMs) || gapMs < 0) {
      recentBuzzGapHistoryMsRef.current = [];
      return false;
    }

    const updatedGapHistory = [...recentBuzzGapHistoryMsRef.current, gapMs];
    if (updatedGapHistory.length > AUTO_CLICK_SAMPLE_SIZE) {
      updatedGapHistory.shift();
    }
    recentBuzzGapHistoryMsRef.current = updatedGapHistory;

    if (!isSuspiciousAutoClickPattern(updatedGapHistory)) {
      return false;
    }

    recentBuzzGapHistoryMsRef.current = [];
    setAutoClickBlockedUntilMs(Date.now() + AUTO_CLICK_BLOCK_MS);
    setBuzzMessage(AUTO_CLICK_BLOCK_MESSAGE);
    return true;
  }, []);

  const handleAdminLogin = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      if (connectionStatus !== 'connected') {
        setEntryMessage('Connecting to server...');
        return;
      }

      send({
        type: 'admin_login',
        username: adminUsername,
        password: adminPassword,
      });
      setEntryMessage('Logging in...');
    },
    [connectionStatus, adminUsername, adminPassword, send]
  );

  const handleAdminAction = useCallback(
    (actionType: 'enable_buzzer' | 'disable_buzzer' | 'reset_timeline') => {
      if (!adminTokenRef.current || connectionStatus !== 'connected') return;
      send({
        type: actionType,
        token: adminTokenRef.current,
      });
    },
    [send, connectionStatus]
  );

  const handleDisconnectClient = useCallback(
    (client: ConnectedClient) => {
      const token = adminTokenRef.current;
      if (!token || connectionStatus !== 'connected' || !client.client_id) {
        return;
      }

      const label = client.team_name.trim() || client.client_id;
      const shouldDisconnect = window.confirm(`Disconnect ${label}?`);
      if (!shouldDisconnect) {
        return;
      }

      send({
        type: 'disconnect_client',
        token,
        client_id: client.client_id,
      });
    },
    [connectionStatus, send]
  );

  const handleJoin = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();

      const trimmedName = draftTeamName.trim();
      if (!trimmedName) {
        setEntryMessage('Please enter your warrior name.');
        return;
      }

      if (connectionStatus !== 'connected') {
        setEntryMessage('Connecting to server...');
        return;
      }

      if (buzzerStatus === 'unavailable') {
        setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
        return;
      }

      send({
        type: 'set_name',
        name: trimmedName,
      });

      writeStoredClientTeamName(trimmedName);
      setLockedTeamName(trimmedName);
      setIsJoined(true);
      setEntryMessage(null);
    },
    [buzzerStatus, connectionStatus, draftTeamName, send]
  );

  const handleBuzz = useCallback(() => {
    if (autoClickBlockedUntilMs !== null && autoClickBlockedUntilMs > Date.now()) {
      setBuzzMessage(AUTO_CLICK_BLOCK_MESSAGE);
      return;
    }

    if (
      hasBuzzed ||
      pendingBuzz ||
      buzzerStatus !== 'enabled' ||
      !challengeRef.current ||
      clientReceivedAtRef.current === null
    ) {
      return;
    }

    const buzzedAt = getCurrentTimestamp();
    const localReactionGapMs = (buzzedAt - clientReceivedAtRef.current) * 1000.0;
    if (trackBuzzGapAndMaybeBlockAutoClicker(localReactionGapMs)) {
      return;
    }

    setPendingBuzz(true);

    send({
      type: 'buzz',
      challenge: challengeRef.current,
      client_received_at: clientReceivedAtRef.current,
      buzzed_at: buzzedAt,
    });
  }, [
    autoClickBlockedUntilMs,
    buzzerStatus,
    hasBuzzed,
    pendingBuzz,
    send,
    trackBuzzGapAndMaybeBlockAutoClicker,
  ]);

  const isClickInsideBuzzerCircle = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0) {
        return true;
      }

      const rect = event.currentTarget.getBoundingClientRect();
      const radius = Math.min(rect.width, rect.height) / 2;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const deltaX = event.clientX - centerX;
      const deltaY = event.clientY - centerY;

      return deltaX * deltaX + deltaY * deltaY <= radius * radius;
    },
    []
  );

  const handleBuzzerButtonClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!isClickInsideBuzzerCircle(event)) {
        return;
      }

      handleBuzz();
    },
    [handleBuzz, isClickInsideBuzzerCircle]
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space' && document.activeElement?.tagName !== 'INPUT') {
        event.preventDefault();
        handleBuzz();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleBuzz]);

  useEffect(() => {
    const handleDragStart = (event: DragEvent) => {
      if (event.target instanceof HTMLImageElement) {
        event.preventDefault();
      }
    };

    document.addEventListener('dragstart', handleDragStart);
    return () => document.removeEventListener('dragstart', handleDragStart);
  }, []);

  const particles = useMemo(
    () =>
      Array.from({ length: 30 }).map((_, index) => {
        const seed = index + 1;
        const angle = pseudoRandom(seed * 11.73) * Math.PI * 2;
        const distance = 50 + pseudoRandom(seed * 23.91) * 100;
        const size = pseudoRandom(seed * 37.19) * 4 + 2;
        const duration = 2 + pseudoRandom(seed * 41.53) * 3;
        const delay = pseudoRandom(seed * 53.11) * 2;

        return {
          id: index,
          x: Math.cos(angle) * distance,
          y: Math.sin(angle) * distance,
          size,
          duration,
          delay,
        };
      }),
    []
  );

  const connectionLabel =
    connectionStatus === 'connected'
      ? 'CONNECTED'
      : connectionStatus === 'connecting'
        ? 'CONNECTING'
        : 'DISCONNECTED';

  const statusText = hasBuzzed
    ? 'STRIKE SUCCESSFUL'
    : isAutoClickBlocked
      ? 'AUTO-CLICK BLOCKED'
    : pendingBuzz
      ? 'STRIKE SENT...'
      : buzzerStatus === 'enabled'
        ? 'STRIKE NOW'
        : buzzerStatus === 'unavailable'
          ? 'JOIN NEXT ROUND'
          : 'WAITING FOR BATTLE...';

  const isAdminLoginView = isAdminRoute && !isAdminAuthenticated;

  const visibleConnectedClients = useMemo(
    () => {
      if (isAdminRoute) {
        return isAdminAuthenticated ? connectedClients : [];
      }
      return connectedClients.filter((client) => !client.is_hidden);
    },
    [connectedClients, isAdminRoute, isAdminAuthenticated]
  );

  return (
    <>
      <svg style={{ width: 0, height: 0, position: 'absolute', zIndex: -1 }}>
        <defs>
          <filter id="charred-edge" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves={5} result="noise" />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="35"
              xChannelSelector="R"
              yChannelSelector="G"
              result="displaced"
            />
          </filter>
        </defs>
      </svg>

      <div id="backdrop-container">
        <div id="left-col" className="column">
          <h2 className="panel-title">CONNECTED WARRIORS</h2>
          {!isAdminLoginView ? (
            <div className="panel-subtitle">
              <span id="active-count">{String(connectedCount).padStart(2, '0')}</span> ACTIVE
            </div>
          ) : null}

          <ul id="warriors-list" className="warriors-list">
            {isAdminLoginView ? (
              <li className="warrior-item">
                <span>LOGIN TO VIEW</span>
              </li>
            ) : visibleConnectedClients.length === 0 ? (
              <li className="warrior-item">
                <span>NO WARRIORS</span>
              </li>
            ) : (
              visibleConnectedClients.map((client, index) => (
                <li
                  key={`${client.client_id ?? client.team_name}-${index}`}
                  className={`warrior-item${client.is_you ? ' is-you' : ''}${isAdminRoute ? ' admin-manageable' : ''}`}
                >
                  <span className="warrior-name">
                    <ScaledText text={client.team_name} maxFontSizeRem={1.4} minFontSizeRem={0.6} />
                  </span>
                  {isAdminRoute && (
                    <button
                      type="button"
                      className="disconnect-client-button"
                      onClick={() => handleDisconnectClient(client)}
                      disabled={!client.client_id || connectionStatus !== 'connected' || !isAdminAuthenticated}
                      aria-label={`Disconnect ${client.team_name}`}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <circle
                          cx="12"
                          cy="12"
                          r="8"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                        <path
                          d="M8 16L16 8"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  )}
                </li>
              ))
            )}
          </ul>
        </div>

        <div id="middle-col" className="column">
          <div className={`connection-status ${connectionStatus}`} aria-label="Connection state">
            {connectionLabel}
          </div>

          {isAdminRoute ? (
            !isAdminAuthenticated ? (
              <div className="login-container">
                <h2>ADMIN COMMAND</h2>
                <form onSubmit={handleAdminLogin}>
                  <input
                    type="text"
                    value={adminUsername}
                    onChange={(event) => setAdminUsername(event.target.value)}
                    placeholder="USERNAME"
                    required
                    autoFocus
                  />
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(event) => setAdminPassword(event.target.value)}
                    placeholder="PASSWORD"
                    required
                  />
                  <button
                    type="submit"
                    className="join-button"
                    disabled={connectionStatus !== 'connected'}
                  >
                    LOGIN
                  </button>
                </form>
                <p className="entry-message">
                  {entryMessage ?? (connectionStatus === 'connected' ? '' : 'Connecting to server...')}
                </p>
              </div>
            ) : (
              <div className="admin-controls" style={{ display: 'flex', flexDirection: 'column', gap: 'clamp(1rem, 2.2vmin, 2rem)', width: '100%', maxWidth: 'min(420px, 50vmin)', margin: 'auto', alignItems: 'center' }}>
                <h2 style={{ fontFamily: '"Norse", "Cinzel", serif', letterSpacing: 'clamp(2px, 0.6vmin, 5px)', fontSize: 'clamp(1.4rem, 3.3vmin, 2.5rem)', margin: 0, marginBottom: 'clamp(0.5rem, 1.6vmin, 1rem)', textShadow: '2px 2px 4px rgba(0,0,0,0.5)', color: 'var(--paper-light)', textAlign: 'center' }}>
                  {buzzerStatus === 'enabled' ? 'BATTLE IS ACTIVE' : 'BATTLE PAUSED'}
                </h2>
                
                <button
                  type="button"
                  aria-label={buzzerStatus === 'enabled' ? "Disable Buzzer" : "Enable Buzzer"}
                  onClick={() => handleAdminAction(buzzerStatus === 'enabled' ? 'disable_buzzer' : 'enable_buzzer')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                    transition: 'transform 0.1s, filter 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
                    position: 'relative',
                    width: '100%',
                    filter: buzzerStatus === 'enabled' ? 'drop-shadow(0 0 20px rgba(0, 255, 0, 0.5))' : 'drop-shadow(0 0 20px rgba(255, 0, 0, 0.5))'
                  }}
                  onMouseDown={(e) => e.currentTarget.style.transform = 'scale(0.98)'}
                  onMouseUp={(e) => e.currentTarget.style.transform = 'scale(1)'}
                  onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                >
                  {/* Disabled state base (Red) */}
                  <div style={{ position: 'relative' }}>
                    <img src="/disable_button.png" alt="Disabled Base" style={{ width: '100%', display: 'block' }} />
                    <div style={{
                      position: 'absolute', top: '-2%', left: 0, width: '100%', height: '100%',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
                      fontFamily: '"Norse", "Cinzel", serif', color: '#ffecd4', fontSize: '2.6rem', fontWeight: 'bold',
                      paddingLeft: '16%', letterSpacing: '5px',
                      textShadow: '2px 2px 4px rgba(0, 0, 0, 0.6)'
                    }}>
                      DISABLED
                    </div>
                  </div>
                  
                  {/* Enabled state base (Green) wiping over the Red base as the ruby slides */}
                  <div style={{
                    position: 'absolute',
                    top: 0, left: 0, width: '100%', height: '100%',
                    clipPath: buzzerStatus === 'enabled' ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)',
                    transition: 'clip-path 0.5s cubic-bezier(0.4, 0, 0.2, 1)'
                  }}>
                    <img src="/enable_button.png" alt="Enabled Base" style={{ width: '100%', display: 'block' }} />
                    <div style={{
                      position: 'absolute', top: '-2%', left: 0, width: '100%', height: '100%',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
                      fontFamily: '"Norse", "Cinzel", serif', color: '#ffecd4', fontSize: '2.6rem', fontWeight: 'bold',
                      paddingRight: '16%', letterSpacing: '5px',
                      textShadow: '2px 2px 4px rgba(0, 0, 0, 0.6)'
                    }}>
                      ENABLED
                    </div>
                  </div>

                  {/* Sliding and Animating Gem Container */}
                  <div style={{
                    position: 'absolute',
                    height: '130%',
                    top: '-15%',
                    left: buzzerStatus === 'enabled' ? '90%' : '10%',
                    transform: 'translateX(-50%)',
                    transition: 'left 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
                    pointerEvents: 'none',
                    aspectRatio: '1 / 1'
                  }}>
                    {/* Rotating Inner Container */}
                    <div style={{
                      position: 'relative',
                      width: '100%',
                      height: '100%',
                      transform: buzzerStatus === 'enabled' ? 'rotate(360deg)' : 'rotate(0deg)',
                      transition: 'transform 0.5s cubic-bezier(0.4, 0, 0.2, 1)'
                    }}>
                      <img 
                        src="/ruby.png" 
                        alt="Ruby" 
                        style={{ 
                          position: 'absolute',
                          top: 0, left: 0,
                          width: '100%', height: '100%',
                          opacity: buzzerStatus === 'enabled' ? 0 : 1,
                          transition: 'opacity 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
                          filter: 'drop-shadow(0 0 10px rgba(255, 215, 0, 0.8)) drop-shadow(0 0 30px rgba(255, 215, 0, 0.6))' 
                        }} 
                      />
                      <img 
                        src="/emerald.png" 
                        alt="Emerald" 
                        style={{ 
                          position: 'absolute',
                          top: 0, left: 0,
                          width: '100%', height: '100%',
                          opacity: buzzerStatus === 'enabled' ? 1 : 0,
                          transition: 'opacity 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
                          filter: 'drop-shadow(0 0 10px rgba(255, 215, 0, 0.8)) drop-shadow(0 0 30px rgba(255, 215, 0, 0.6))' 
                        }} 
                      />
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  aria-label="Reset Timeline"
                  onClick={() => handleAdminAction('reset_timeline')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                    transition: 'transform 0.1s, filter 0.2s ease-in-out',
                    width: '100%',
                    filter: 'drop-shadow(0 0 15px rgba(200, 220, 255, 0.4))'
                  }}
                  onMouseDown={(e) => {
                    e.currentTarget.style.transform = 'scale(0.98)';
                    e.currentTarget.style.filter = 'drop-shadow(0 0 25px rgba(200, 220, 255, 0.8))';
                  }}
                  onMouseUp={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    e.currentTarget.style.filter = 'drop-shadow(0 0 15px rgba(200, 220, 255, 0.4))';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    e.currentTarget.style.filter = 'drop-shadow(0 0 15px rgba(200, 220, 255, 0.4))';
                  }}
                >
                  <div style={{ position: 'relative' }}>
                    <img src="/reset_button.png" alt="Reset Timeline" style={{ width: '100%', display: 'block' }} />
                    <div style={{
                      position: 'absolute', top: '-2%', left: 0, width: '100%', height: '100%',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
                      fontFamily: '"Norse", "Cinzel", serif', color: '#ffecd4', fontSize: '2.3rem', fontWeight: 'bold',
                      letterSpacing: '5px',
                      textShadow: '2px 2px 4px rgba(0, 0, 0, 0.6)'
                    }}>
                      RESET TIMELINE
                    </div>
                  </div>
                </button>
              </div>
            )
          ) : !isJoined ? (
            <div className="login-container">
              <h2>ENTER THE MAHAYUDH</h2>
              <form onSubmit={handleJoin}>
                <input
                  type="text"
                  value={draftTeamName}
                  onChange={(event) => {
                    const value = event.target.value.toUpperCase();
                    setDraftTeamName(value.slice(0, config.maxTeamNameLength));
                  }}
                  placeholder="YOUR WARRIOR NAME..."
                  required
                  autoFocus
                  maxLength={config.maxTeamNameLength}
                />
                <button
                  type="submit"
                  className="join-button"
                  disabled={connectionStatus !== 'connected' || buzzerStatus === 'unavailable'}
                >
                  JOIN THE BATTLEFIELD
                </button>
              </form>
              <p className="entry-message">
                {buzzerStatus === 'unavailable'
                  ? MID_ROUND_ENTRY_MESSAGE
                  : entryMessage ??
                    (connectionStatus === 'connected'
                      ? 'Once joined, your name is locked for this battle.'
                      : 'Connecting to server...')}
              </p>
            </div>
          ) : (
            <>
              <div className="player-identity" ref={teamNameRef}>
                {lockedTeamName}
              </div>
              <div className={`buzzer-status-text ${isBuzzAllowed || pendingBuzz ? 'active-status' : ''}`}>
                {statusText}
              </div>
              <div className="buzzer-area">
                {(!buzzerDisabled || isAnimating || isEnabling) && (
                  <div className={`particle-system ${isAnimating ? 'exploding' : ''} ${isEnabling ? 'enabling' : ''}`}>
                    {particles.map((particle) => (
                      <div
                        key={particle.id}
                        className="particle"
                        style={
                          {
                            '--tx': `${particle.x}px`,
                            '--ty': `${particle.y}px`,
                            width: particle.size,
                            height: particle.size,
                            animationDuration: `${particle.duration}s`,
                            animationDelay: `${particle.delay}s`,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                    <div className="core-glow" />
                    <div className="ambient-glow" />
                    <div className="energy-ring" />
                  </div>
                )}

                <button
                  id="buzzer-button"
                  className={`${isAnimating ? 'clicked-animate' : ''} ${isEnabling ? 'enable-animate' : ''}`}
                  aria-label="Buzz in"
                  disabled={buzzerDisabled && !isAnimating && !isEnabling}
                  onClick={handleBuzzerButtonClick}
                >
                  <img src="/buzzer.png" alt="Buzzer" />
                </button>
              </div>
              <div className="helper-text">Click the shield or press Space to strike</div>
              {buzzMessage ? <div className="helper-text">{buzzMessage}</div> : null}
            </>
          )}
        </div>

        <div id="right-col" className="column">
          <h2 className="panel-title">BATTLE TIMELINE</h2>
          <ul id="timeline-list" className="timeline-list">
            {isAdminLoginView ? (
              <li className="timeline-item timeline-empty">
                <span className="rank-container">
                  <span className="team-name">LOGIN TO VIEW</span>
                </span>
              </li>
            ) : timeline.length === 0 ? (
              <li className="timeline-item timeline-empty">
                <span className="rank-container">
                  <span className="team-name">NO STRIKES YET</span>
                </span>
              </li>
            ) : (
              timeline.map((item) => {
                const wholeMs = getWholeMilliseconds(item.reaction_time_ms);
                const shouldShowDecimals = (wholeMsCounts.get(wholeMs) ?? 0) > 1;
                const reactionTimeText = shouldShowDecimals
                  ? formatReactionTime(item.reaction_time_ms)
                  : String(wholeMs);

                return (
                  <li
                    key={`${item.rank}-${item.team_name}-${item.reaction_time_ms}`}
                    className={`timeline-item${item.is_you ? ' is-you' : ''}`}
                  >
                    <span className="rank-container">
                      <span className="rank">#{item.rank}</span>
                      <span className="team-name">{item.team_name}</span>
                    </span>
                    <span className="reaction-time">
                      <span className="time-num">{reactionTimeText}</span>
                      <span className="time-unit"> ms</span>
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      </div>
    </>
  );
}

export default App;
