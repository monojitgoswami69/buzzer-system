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

  // Connect on mount
  useEffect(() => {
    setConnectionStatus('connecting');
    connect();
  }, [connect]);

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
    <div className="h-screen overflow-hidden flex flex-col">
      {/* Top Banner: Status Indicator */}
      <StatusBanner status={connectionStatus} />

      {/* Mobile Team Count Banner */}
      <MobileTeamCount count={connectedCount} />

      {/* Main Content Grid - Mobile: middle, right, left order */}
      <main className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Left Column: Connected Teams (Hidden on Mobile, shows last on mobile via order) */}
        <TeamsList clients={clientsList} connectedCount={connectedCount} />

        {/* Center Column: Team Name & Buzzer (Shows first on mobile) */}
        <section className="flex-1 flex flex-col items-center justify-center bg-white p-6 md:p-8 lg:p-12 text-center md:border-r border-surface-container order-first md:order-none overflow-y-auto">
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

        {/* Right Column: Buzz Timeline (Shows second on mobile) */}
        <div className="order-2 md:order-none">
          <BuzzTimeline results={buzzResults} />
        </div>

        {/* Mobile: Connected Teams at bottom */}
        <div className="md:hidden order-3 border-t border-surface-container">
          <MobileTeamsList clients={clientsList} />
        </div>
      </main>
    </div>
  );
}

// Mobile-only teams list component
function MobileTeamsList({ clients }: { clients: ConnectedClient[] }) {
  if (clients.length === 0) {
    return (
      <div className="p-4 text-center text-sm text-on-surface-variant italic">
        No teams connected
      </div>
    );
  }

  return (
    <div className="max-h-32 overflow-y-auto custom-scrollbar">
      {clients.map((client) => (
        <div
          key={client.client_id}
          className="px-4 py-2 flex items-center justify-between border-b border-surface-container last:border-b-0"
        >
          <span className="font-medium text-sm">{client.team_name}</span>
          <span className="h-1.5 w-1.5 bg-tertiary rounded-full" />
        </div>
      ))}
    </div>
  );
}
