import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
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
import { LoginForm } from '@/components/LoginForm';
import { AdminControls } from '@/components/AdminControls';

type AdminAction = 'enable_buzzer' | 'disable_buzzer' | 'reset_timeline';

export function AdminPage() {
  // Auth state
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);

  // Connection state
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');

  // Buzzer state
  const [buzzerStatus, setBuzzerStatus] = useState<BuzzerStatus>('disabled');
  const [buzzResults, setBuzzResults] = useState<BuzzResult[]>([]);
  const [connectedClients, setConnectedClients] = useState<ConnectedClient[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);

  // Handle incoming messages
  const handleMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'admin_login_success': {
        tokenRef.current = message.token;
        setIsAuthenticated(true);
        setIsLoggingIn(false);
        setLoginError(null);
        break;
      }
      case 'admin_login_failed': {
        setIsLoggingIn(false);
        setLoginError(message.message || 'Invalid credentials');
        break;
      }
      case 'connected_clients_update': {
        setConnectedCount(message.connected_clients_count);
        setConnectedClients(message.clients);
        break;
      }
      case 'buzz_timeline_update': {
        setBuzzResults(message.timeline);
        break;
      }
      case 'buzzer_enabled': {
        setBuzzerStatus('enabled');
        break;
      }
      case 'buzzer_disabled': {
        setBuzzerStatus('disabled');
        break;
      }
      case 'error': {
        setIsLoggingIn(false);

        if (
          message.code === 'AUTH_FAILED' ||
          message.code === 'TOKEN_REQUIRED' ||
          message.code === 'TOKEN_INVALID_OR_EXPIRED'
        ) {
          tokenRef.current = null;
          setIsAuthenticated(false);
        }

        setLoginError(message.message);
        break;
      }
      default: {
        break;
      }
    }
  }, []);

  const handleConnect = useCallback(() => {
    setConnectionStatus('connected');
  }, []);

  const handleDisconnect = useCallback(() => {
    setConnectionStatus('disconnected');

    if (isAuthenticated) {
      tokenRef.current = null;
      setIsAuthenticated(false);
      setLoginError('Connection lost. Please login again.');
    }

    setIsLoggingIn(false);
  }, [isAuthenticated]);

  // Main WebSocket hook
  const { send, connect } = useWebSocket({
    onMessage: handleMessage,
    onConnect: handleConnect,
    onDisconnect: handleDisconnect,
    autoReconnect: true,
  });

  // Handle login
  const handleLogin = useCallback((username: string, password: string) => {
    if (connectionStatus !== 'connected') {
      setLoginError('Not connected to server. Please wait and try again.');
      return;
    }

    setIsLoggingIn(true);
    setLoginError(null);

    send({
      type: 'admin_login',
      username,
      password,
    });
  }, [connectionStatus, send]);

  // Connect websocket on mount
  useEffect(() => {
    setConnectionStatus('connecting');
    connect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle admin actions
  const handleAction = useCallback((action: AdminAction) => {
    if (!tokenRef.current) return;

    send({
      type: action,
      token: tokenRef.current,
    });
  }, [send]);

  // Show login form if not authenticated
  if (!isAuthenticated) {
    return (
      <LoginForm
        onLogin={handleLogin}
        error={loginError}
        isLoading={isLoggingIn}
      />
    );
  }

  // Main dashboard
  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Banner: Status Indicator - Block element, content flows below */}
      <StatusBanner status={connectionStatus} />

      {/* Mobile Team Count Banner */}
      <MobileTeamCount count={connectedCount} />

      {/* Main Content Grid */}
      {/* Mobile: single column flow (controls -> timeline -> teams), natural scroll */}
      {/* Desktop: 3-column layout with viewport-capped heights and internal scroll */}
      <main className="flex-1 min-h-0 flex flex-col md:flex-row md:items-stretch w-full">
        {/* Left Column: Connected Teams (Hidden on Mobile) */}
        <div className="hidden md:flex md:w-48 lg:w-64 xl:w-80 border-r border-surface-container bg-surface-container-low overflow-hidden">
          <TeamsList clients={connectedClients} connectedCount={connectedCount} />
        </div>

        {/* Center Column: Admin Controls (Shows first on mobile) */}
        <div className="order-first md:order-none flex-1 overflow-hidden">
          <AdminControls buzzerStatus={buzzerStatus} onAction={handleAction} />
        </div>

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
              <span className="font-medium text-sm truncate" title={client.team_name}>
                {client.team_name}
              </span>
              <span className="h-2 w-2 bg-tertiary rounded-full" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
