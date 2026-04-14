import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { getCurrentTimestamp } from '@/lib/utils';
import type {
  ServerMessage,
  BuzzResult,
  ConnectedClient,
  BuzzerStatus,
  ConnectionStatus,
} from '@/types';

import { StatusBanner } from '@/components/StatusBanner';
import { TeamsList, MobileTeamCount } from '@/components/TeamsList';
import { BuzzTimeline } from '@/components/BuzzTimeline';
import { BuzzerButton } from '@/components/BuzzerButton';

const MID_ROUND_ENTRY_MESSAGE = "you aren't allowed to enter mid-round";

export function ClientPage() {
  // Connection state
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');

  // Name-entry gate state
  const [draftTeamName, setDraftTeamName] = useState('');
  const [isEntered, setIsEntered] = useState(false);
  const [entryMessage, setEntryMessage] = useState<string | null>(null);

  // Buzzer state
  const [buzzerStatus, setBuzzerStatus] = useState<BuzzerStatus>('disabled');
  const [buzzResults, setBuzzResults] = useState<BuzzResult[]>([]);
  const [connectedClients, setConnectedClients] = useState<ConnectedClient[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);

  // Buzz tracking
  const [hasBuzzed, setHasBuzzed] = useState(false);
  const [pendingBuzz, setPendingBuzz] = useState(false);
  const challengeRef = useRef<string | null>(null);
  const clientReceivedAtRef = useRef<number | null>(null);

  // Handle incoming messages
  const handleMessage = useCallback(
    (message: ServerMessage) => {
      switch (message.type) {
        case 'registration_bootstrap': {
          setBuzzerStatus(message.status);
          setBuzzResults(message.timeline);
          setConnectedClients(message.clients);
          setConnectedCount(message.connected_clients_count);

          if (message.status !== 'enabled') {
            challengeRef.current = null;
            clientReceivedAtRef.current = null;
            setHasBuzzed(false);
            setPendingBuzz(false);
          }

          if (!isEntered) {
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
          break;
        }
        case 'buzz_timeline_update': {
          setBuzzResults(message.timeline);
          break;
        }
        case 'buzzer_enabled': {
          setBuzzerStatus('enabled');
          challengeRef.current = message.challenge ?? null;
          clientReceivedAtRef.current = message.enable_timestamp;
          setHasBuzzed(false);
          setPendingBuzz(false);
          break;
        }
        case 'buzzer_disabled': {
          setBuzzerStatus('disabled');
          challengeRef.current = null;
          clientReceivedAtRef.current = null;
          setHasBuzzed(false);
          setPendingBuzz(false);
          if (!isEntered) {
            setEntryMessage(null);
          }
          break;
        }
        case 'buzzer_unavailable': {
          setBuzzerStatus('unavailable');
          challengeRef.current = null;
          clientReceivedAtRef.current = null;
          setPendingBuzz(false);
          if (!isEntered) {
            setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
          }
          break;
        }
        case 'buzz_accepted': {
          setHasBuzzed(true);
          setPendingBuzz(false);
          break;
        }
        case 'buzz_rejected': {
          setPendingBuzz(false);
          break;
        }
        case 'error': {
          if (message.code === 'NAME_CHANGE_NOT_ALLOWED') {
            setIsEntered(false);
            setBuzzerStatus('unavailable');
            setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
          } else if (!isEntered) {
            setEntryMessage(message.message);
          }
          break;
        }
      }
    },
    [isEntered]
  );

  // Register client after connection
  const handleConnect = useCallback(() => {
    setConnectionStatus('connected');
  }, []);

  const handleDisconnect = useCallback(() => {
    setConnectionStatus('disconnected');
    setIsEntered(false);
    challengeRef.current = null;
    clientReceivedAtRef.current = null;
    setHasBuzzed(false);
    setPendingBuzz(false);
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
    send({
      type: 'register_client',
      timestamp: getCurrentTimestamp(),
    });
  }, [send]);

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

  const handleConfirmEntry = useCallback(() => {
    const trimmedName = draftTeamName.trim();

    if (connectionStatus !== 'connected') {
      setEntryMessage('Connecting to server...');
      return;
    }

    if (!trimmedName) {
      setEntryMessage('Please enter a team name.');
      return;
    }

    if (buzzerStatus === 'unavailable') {
      setEntryMessage(MID_ROUND_ENTRY_MESSAGE);
      return;
    }

    setEntryMessage(null);
    send({
      type: 'set_name',
      name: trimmedName,
    });
    setDraftTeamName(trimmedName);
    setIsEntered(true);
  }, [buzzerStatus, connectionStatus, draftTeamName, send]);

  // Handle buzz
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
    const buzzedAt = getCurrentTimestamp();

    send({
      type: 'buzz',
      challenge: challengeRef.current,
      client_received_at: clientReceivedAtRef.current,
      buzzed_at: buzzedAt,
    });
  }, [buzzerStatus, hasBuzzed, pendingBuzz, send]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Banner: Status Indicator - Block element, content flows below */}
      <StatusBanner status={connectionStatus} />

      {/* Mobile Team Count Banner */}
      <MobileTeamCount count={connectedCount} />

      {/* Main Content Grid */}
      {/* Mobile: single column flow (buzzer -> timeline -> teams), natural scroll */}
      {/* Desktop: 3-column layout with viewport-capped heights and internal scroll */}
      <main className="flex-1 min-h-0 flex flex-col md:flex-row md:items-stretch w-full">
        {/* Left Column: Connected Teams (Hidden on Mobile) */}
        <div className="hidden md:flex md:w-48 lg:w-64 xl:w-80 border-r border-surface-container bg-surface-container-low overflow-hidden">
          <TeamsList
            clients={connectedClients}
            connectedCount={connectedCount}
          />
        </div>

        {/* Center Column: Team Name & Buzzer (Shows first on mobile) */}
        <section className="min-h-[60vh] md:min-h-0 flex-1 flex flex-col items-center justify-center bg-white p-6 md:p-8 lg:p-12 text-center order-first md:order-none overflow-y-auto">
          {isEntered ? (
            <>
              <div className="mb-6 md:mb-8">
                <p className="text-xs md:text-sm font-bold uppercase tracking-widest text-on-surface-variant">
                  Team Locked: {draftTeamName}
                </p>
              </div>
              <BuzzerButton
                status={buzzerStatus}
                hasBuzzed={hasBuzzed || pendingBuzz}
                onBuzz={handleBuzz}
              />
            </>
          ) : (
            <NameEntryGate
              teamName={draftTeamName}
              onTeamNameChange={setDraftTeamName}
              onConfirm={handleConfirmEntry}
              isMidRoundUnavailable={buzzerStatus === 'unavailable'}
              connectionStatus={connectionStatus}
              message={entryMessage}
            />
          )}
        </section>

        {/* Right Column: Buzz Timeline (Desktop only) */}
        <div className="hidden md:flex md:w-80 lg:w-96 xl:w-[400px] overflow-hidden border-l border-surface-container">
          <BuzzTimeline results={buzzResults} isMobile={false} />
        </div>

        {/* Mobile: Buzz Timeline (full height, natural flow) */}
        <div className="md:hidden order-2">
          <BuzzTimeline results={buzzResults} isMobile={true} />
        </div>

        {/* Mobile: Connected Teams at bottom (full height, natural flow) */}
        <div className="md:hidden order-3 border-t border-surface-container">
          <MobileTeamsList clients={connectedClients} />
        </div>
      </main>
    </div>
  );
}

interface NameEntryGateProps {
  teamName: string;
  onTeamNameChange: (value: string) => void;
  onConfirm: () => void;
  isMidRoundUnavailable: boolean;
  connectionStatus: ConnectionStatus;
  message: string | null;
}

function NameEntryGate({
  teamName,
  onTeamNameChange,
  onConfirm,
  isMidRoundUnavailable,
  connectionStatus,
  message,
}: NameEntryGateProps) {
  const hasName = teamName.trim().length > 0;
  const canConfirm =
    connectionStatus === 'connected' &&
    hasName &&
    !isMidRoundUnavailable;

  return (
    <div className="w-full max-w-xl">
      <h1 className="text-2xl md:text-3xl font-black tracking-tight text-primary mb-2">
        Join Buzzer Session
      </h1>
      <p className="text-sm md:text-base text-on-surface-variant mb-8">
        Enter your team name and confirm to access the buzzer interface.
      </p>

      <div className="mb-6 md:mb-8">
        <label
          htmlFor="teamNameGateInput"
          className="block text-xs md:text-sm font-bold uppercase tracking-widest text-on-surface-variant mb-3"
        >
          Team Name
        </label>
        <input
          type="text"
          id="teamNameGateInput"
          placeholder="Enter your team name"
          maxLength={100}
          value={teamName}
          onChange={(event) => onTeamNameChange(event.target.value)}
          className="w-full px-4 md:px-6 py-3 md:py-4 text-center text-base md:text-lg font-bold border-2 border-surface-container rounded-xl focus:outline-none focus:border-primary transition-all"
        />
      </div>

      <button
        type="button"
        onClick={onConfirm}
        disabled={!canConfirm}
        className={
          canConfirm
            ? 'w-full py-4 bg-primary text-on-primary font-black text-base md:text-lg tracking-wider uppercase rounded-xl hover:opacity-95 transition-all active:scale-[0.98] shadow-lg'
            : 'w-full py-4 bg-surface-container text-on-surface-variant font-black text-base md:text-lg tracking-wider uppercase rounded-xl cursor-not-allowed'
        }
      >
        Confirm
      </button>

      <p className="mt-4 text-sm text-on-surface-variant min-h-5">
        {isMidRoundUnavailable
          ? MID_ROUND_ENTRY_MESSAGE
          : message ??
            (connectionStatus === 'connected'
              ? 'Once confirmed, your team name is locked for this session.'
              : 'Connecting to server...')}
      </p>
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
          {clients.map((client, index) => (
            <div
              key={`${client.team_name}-${index}`}
              className="px-4 py-3 flex items-center justify-between bg-white rounded-lg border border-surface-container"
            >
              <div className="min-w-0 flex items-center gap-2">
                <span className="font-medium text-sm truncate" title={client.team_name}>
                  {client.team_name}
                </span>
                {client.is_you && (
                  <span className="text-[10px] font-black uppercase tracking-wider text-primary shrink-0">
                    You
                  </span>
                )}
              </div>
              <span className="h-2 w-2 bg-tertiary rounded-full" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
