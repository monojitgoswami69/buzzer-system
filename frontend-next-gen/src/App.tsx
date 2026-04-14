import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { config } from './config';
import { useWebSocket } from './hooks/useWebSocket';
import type {
  BuzzerStatus,
  BuzzResult,
  ConnectedClient,
  ConnectionStatus,
  ServerMessage,
} from './types';
import './App.css';

const MID_ROUND_ENTRY_MESSAGE = "you aren't allowed to enter mid-round";

function getCurrentTimestamp(): number {
  return Date.now() / 1000;
}

function formatReactionTime(ms: number): string {
  if (!Number.isFinite(ms)) {
    return '0.0';
  }

  return ms.toFixed(1);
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
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');

  const [draftTeamName, setDraftTeamName] = useState('');
  const [lockedTeamName, setLockedTeamName] = useState('');
  const [isJoined, setIsJoined] = useState(false);
  const [entryMessage, setEntryMessage] = useState<string | null>(null);

  const [buzzerStatus, setBuzzerStatus] = useState<BuzzerStatus>('disabled');
  const [connectedClients, setConnectedClients] = useState<ConnectedClient[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);
  const [timeline, setTimeline] = useState<BuzzResult[]>([]);

  const [hasBuzzed, setHasBuzzed] = useState(false);
  const [pendingBuzz, setPendingBuzz] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isEnabling, setIsEnabling] = useState(false);

  const challengeRef = useRef<string | null>(null);
  const clientReceivedAtRef = useRef<number | null>(null);
  const teamNameRef = useRef<HTMLDivElement>(null);
  const clickAnimationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enablingAnimationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBuzzCycleRefs = useCallback(() => {
    challengeRef.current = null;
    clientReceivedAtRef.current = null;
    setHasBuzzed(false);
    setPendingBuzz(false);
    setIsAnimating(false);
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
          challengeRef.current = message.challenge ?? null;
          clientReceivedAtRef.current = message.enable_timestamp;
          setHasBuzzed(false);
          setPendingBuzz(false);
          setIsAnimating(false);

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
          if (!isJoined) {
            setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
          }
          break;
        }
        case 'buzz_accepted': {
          setHasBuzzed(true);
          setPendingBuzz(false);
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
          break;
        }
        case 'error': {
          if (message.code === 'NAME_CHANGE_NOT_ALLOWED') {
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
    [clearBuzzCycleRefs, isJoined]
  );

  const handleConnect = useCallback(() => {
    setConnectionStatus('connected');
  }, []);

  const handleDisconnect = useCallback(() => {
    setConnectionStatus('disconnected');
    setIsJoined(false);
    setLockedTeamName('');
    setBuzzerStatus('disabled');
    setIsEnabling(false);
    clearBuzzCycleRefs();
  }, [clearBuzzCycleRefs]);

  const { send, connect } = useWebSocket({
    onMessage: handleMessage,
    onConnect: handleConnect,
    onDisconnect: handleDisconnect,
    autoReconnect: true,
  });

  useEffect(() => {
    setConnectionStatus('connecting');
    connect();
  }, [connect]);

  useEffect(() => {
    if (connectionStatus === 'connected') {
      send({
        type: 'register_client',
        timestamp: getCurrentTimestamp(),
      });
    }
  }, [connectionStatus, send]);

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

  const isBuzzAllowed =
    buzzerStatus === 'enabled' &&
    !hasBuzzed &&
    !pendingBuzz &&
    challengeRef.current !== null &&
    clientReceivedAtRef.current !== null;

  const buzzerDisabled = !isBuzzAllowed;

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

      setLockedTeamName(trimmedName);
      setIsJoined(true);
      setEntryMessage(null);
    },
    [buzzerStatus, connectionStatus, draftTeamName, send]
  );

  const handleBuzz = useCallback(() => {
    if (
      hasBuzzed ||
      pendingBuzz ||
      buzzerStatus !== 'enabled' ||
      !challengeRef.current ||
      clientReceivedAtRef.current === null
    ) {
      return;
    }

    setPendingBuzz(true);

    send({
      type: 'buzz',
      challenge: challengeRef.current,
      client_received_at: clientReceivedAtRef.current,
      buzzed_at: getCurrentTimestamp(),
    });
  }, [buzzerStatus, hasBuzzed, pendingBuzz, send]);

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

  const particles = useMemo(
    () =>
      Array.from({ length: 30 }).map((_, index) => {
        const angle = Math.random() * Math.PI * 2;
        const distance = 50 + Math.random() * 100;
        const size = Math.random() * 4 + 2;
        const duration = 2 + Math.random() * 3;
        const delay = Math.random() * 2;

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
    : pendingBuzz
      ? 'STRIKE SENT...'
      : buzzerStatus === 'enabled'
        ? 'STRIKE NOW'
        : buzzerStatus === 'unavailable'
          ? 'JOIN NEXT ROUND'
          : 'WAITING FOR BATTLE...';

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
          <div className="panel-subtitle">
            <span id="active-count">{String(connectedCount).padStart(2, '0')}</span> ACTIVE
          </div>

          <ul id="warriors-list" className="warriors-list">
            {connectedClients.length === 0 ? (
              <li className="warrior-item">
                <span>NO WARRIORS</span>
              </li>
            ) : (
              connectedClients.map((client, index) => (
                <li
                  key={`${client.team_name}-${index}`}
                  className={`warrior-item${client.is_you ? ' is-you' : ''}`}
                >
                  <ScaledText text={client.team_name} maxFontSizeRem={1.4} minFontSizeRem={0.6} />
                </li>
              ))
            )}
          </ul>
        </div>

        <div id="middle-col" className="column">
          <div className={`connection-status ${connectionStatus}`} aria-label="Connection state">
            {connectionLabel}
          </div>

          {!isJoined ? (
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
                  onClick={handleBuzz}
                >
                  <img src="/buzzer.png" alt="Buzzer" />
                </button>
              </div>
              <div className="helper-text">Click the shield or press Space to strike</div>
            </>
          )}
        </div>

        <div id="right-col" className="column">
          <h2 className="panel-title">BATTLE TIMELINE</h2>
          <ul id="timeline-list" className="timeline-list">
            {timeline.length === 0 ? (
              <li className="timeline-item timeline-empty">
                <span className="rank-container">
                  <span className="team-name">NO STRIKES YET</span>
                </span>
              </li>
            ) : (
              timeline.map((item) => (
                <li
                  key={`${item.rank}-${item.team_name}-${item.reaction_time_ms}`}
                  className={`timeline-item${item.is_you ? ' is-you' : ''}`}
                >
                  <span className="rank-container">
                    <span className="rank">#{item.rank}</span>
                    <span className="team-name">{item.team_name}</span>
                  </span>
                  <span className="reaction-time">
                    <span className="time-num">+{formatReactionTime(item.reaction_time_ms)}</span>
                    <span className="time-unit">ms</span>
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </>
  );
}

export default App;
