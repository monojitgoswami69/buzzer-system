import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { getOrCreateClientId } from '@/config';
import { getCurrentTimestamp } from '@/lib/utils';
import type {
  ServerMessage,
  StateUpdate,
  BuzzResult,
  ConnectedClient,
  BuzzerStatus,
  ConnectionStatus,
} from '@/types';

import { StatusBanner } from '@/components/StatusBanner';
import { TeamsList, MobileTeamCount } from '@/components/TeamsList';
import { BuzzTimeline } from '@/components/BuzzTimeline';
import { BuzzerButton } from '@/components/BuzzerButton';
import { TeamNameInput } from '@/components/TeamNameInput';

export function ClientPage() {
  // Connection state
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');

  // Client identity
  const clientIdRef = useRef(getOrCreateClientId());
  const [teamName, setTeamName] = useState('');

  // Buzzer state
  const [buzzerStatus, setBuzzerStatus] = useState<BuzzerStatus>('disabled');
  const [buzzResults, setBuzzResults] = useState<BuzzResult[]>([]);
  const [clientsList, setClientsList] = useState<ConnectedClient[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);

  // Buzz tracking
  const [hasBuzzed, setHasBuzzed] = useState(false);
  const challengeRef = useRef<string | null>(null);
  const enabledAtRef = useRef<number | null>(null);

  // Handle incoming messages
  const handleMessage = useCallback(
    (message: ServerMessage) => {
      if (message.type === 'state_update') {
        const state = message as StateUpdate;

        setBuzzerStatus(state.status);
        setBuzzResults(state.buzz_results);
        setClientsList(state.clients_list);
        setConnectedCount(state.connected_clients);

        if (state.status === 'enabled' && state.challenge && state.enable_timestamp) {
          // Store challenge and enable timestamp for buzzing
          // Only set enabledAt if we don't have one yet (first time receiving enable)
          if (enabledAtRef.current === null) {
            enabledAtRef.current = state.enable_timestamp;
          }
          challengeRef.current = state.challenge;

          // Check if we already buzzed this round
          const myBuzz = state.buzz_results.find(
            (b) => b.client_id === clientIdRef.current
          );
          if (myBuzz) {
            setHasBuzzed(true);
          }
        } else if (state.status === 'disabled') {
          // Reset for next round
          challengeRef.current = null;
          enabledAtRef.current = null;
          setHasBuzzed(false);
        }
      }
    },
    []
  );

  // Register client after connection
  const handleConnect = useCallback(() => {
    setConnectionStatus('connected');
  }, []);

  const handleDisconnect = useCallback(() => {
    setConnectionStatus('disconnected');
  }, []);

  // WebSocket hook
  const { send, connect } = useWebSocket({
    onMessage: handleMessage,
    onConnect: handleConnect,
    onDisconnect: handleDisconnect,
    autoReconnect: true,
  });

  // Register client when connected
  const registerClient = useCallback(() => {
    const name = teamName.trim() || 'Anonymous';
    send({
      type: 'register_client',
      client_id: clientIdRef.current,
      team_name: name,
    });
  }, [send, teamName]);

  // Connect on mount only once
  useEffect(() => {
    setConnectionStatus('connecting');
    connect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Register when connection status changes to connected
  useEffect(() => {
    if (connectionStatus === 'connected') {
      registerClient();
    }
  }, [connectionStatus, registerClient]);

  // Handle buzz
  const handleBuzz = useCallback(() => {
    if (
      hasBuzzed ||
      buzzerStatus !== 'enabled' ||
      !challengeRef.current ||
      enabledAtRef.current === null
    ) {
      return;
    }

    setHasBuzzed(true);
    const buzzedAt = getCurrentTimestamp();

    send({
      type: 'buzz',
      challenge: challengeRef.current,
      enabled_at: enabledAtRef.current,
      buzzed_at: buzzedAt,
    });
  }, [hasBuzzed, buzzerStatus, send]);

  // Handle team name blur (re-register with new name)
  const handleTeamNameBlur = useCallback(() => {
    if (connectionStatus === 'connected') {
      registerClient();
    }
  }, [connectionStatus, registerClient]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Banner: Status Indicator - Block element, content flows below */}
      <StatusBanner status={connectionStatus} />

      {/* Mobile Team Count Banner */}
      <MobileTeamCount count={connectedCount} />

      {/* Main Content Grid */}
      {/* Mobile: single column flow (buzzer -> timeline -> teams), natural scroll */}
      {/* Desktop: 3-column layout with viewport-capped heights and internal scroll */}
      <main className="flex-1 flex flex-col md:flex-row md:h-[calc(100vh-theme(spacing.12))] md:overflow-hidden">
        {/* Left Column: Connected Teams (Hidden on Mobile) */}
        <TeamsList clients={clientsList} connectedCount={connectedCount} />

        {/* Center Column: Team Name & Buzzer (Shows first on mobile) */}
        <section className="min-h-[60vh] md:min-h-0 flex-1 flex flex-col items-center justify-center bg-white p-6 md:p-8 lg:p-12 text-center md:border-r border-surface-container order-first md:order-none md:overflow-y-auto">
          <TeamNameInput
            value={teamName}
            onChange={setTeamName}
            onBlur={handleTeamNameBlur}
          />
          <BuzzerButton
            status={buzzerStatus}
            hasBuzzed={hasBuzzed}
            onBuzz={handleBuzz}
          />
        </section>

        {/* Right Column: Buzz Timeline (Desktop only) */}
        <div className="hidden md:block md:order-none">
          <BuzzTimeline results={buzzResults} isMobile={false} />
        </div>

        {/* Mobile: Buzz Timeline (full height, natural flow) */}
        <div className="md:hidden order-2">
          <BuzzTimeline results={buzzResults} isMobile={true} />
        </div>

        {/* Mobile: Connected Teams at bottom (full height, natural flow) */}
        <div className="md:hidden order-3 border-t border-surface-container">
          <MobileTeamsList clients={clientsList} />
        </div>
      </main>
    </div>
  );
}

// Mobile-only teams list component - full height, natural scroll
function MobileTeamsList({ clients }: { clients: ConnectedClient[] }) {
  return (
    <div className="min-h-[30vh] bg-surface-container-lowest p-4">
      <h2 className="text-[0.6875rem] font-black uppercase tracking-[0.15em] text-on-surface-variant mb-4">
        Connected Teams
      </h2>
      {clients.length === 0 ? (
        <div className="py-8 text-center text-sm text-on-surface-variant italic">
          No teams connected
        </div>
      ) : (
        <div className="space-y-2">
          {clients.map((client) => (
            <div
              key={client.client_id}
              className="px-4 py-3 flex items-center justify-between bg-white rounded-lg border border-surface-container"
            >
              <span className="font-medium text-sm">{client.team_name}</span>
              <span className="h-2 w-2 bg-tertiary rounded-full" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
