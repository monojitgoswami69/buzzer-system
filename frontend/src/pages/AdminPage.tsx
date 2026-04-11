import { useCallback, useEffect, useRef, useState } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { config } from '@/config';
import type {
  ServerMessage,
  StateUpdate,
  LoginSuccess,
  LoginFailed,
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

type AdminAction = 'enable_buzzer' | 'disable_buzzer' | 'reset_buzzer';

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
  const [clientsList, setClientsList] = useState<ConnectedClient[]>([]);
  const [connectedCount, setConnectedCount] = useState(0);

  // Handle incoming messages
  const handleMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'login_success': {
        const msg = message as LoginSuccess;
        tokenRef.current = msg.token;
        setIsAuthenticated(true);
        setIsLoggingIn(false);
        setLoginError(null);
        break;
      }
      case 'login_failed': {
        const msg = message as LoginFailed;
        setIsLoggingIn(false);
        setLoginError(msg.message || 'Invalid credentials');
        break;
      }
      case 'auth_failed': {
        setIsAuthenticated(false);
        tokenRef.current = null;
        alert('Session expired. Please login again.');
        window.location.reload();
        break;
      }
      case 'state_update': {
        const state = message as StateUpdate;
        setBuzzerStatus(state.status);
        setBuzzResults(state.buzz_results);
        setClientsList(state.clients_list);
        setConnectedCount(state.connected_clients);
        break;
      }
    }
  }, []);

  const handleConnect = useCallback(() => {
    setConnectionStatus('connected');
  }, []);

  const handleDisconnect = useCallback(() => {
    setConnectionStatus('disconnected');
  }, []);

  // WebSocket for login
  const loginWs = useRef<WebSocket | null>(null);

  // Main WebSocket hook (for after authentication)
  const { send, connect } = useWebSocket({
    onMessage: handleMessage,
    onConnect: handleConnect,
    onDisconnect: handleDisconnect,
    autoReconnect: true,
  });

  // Handle login
  const handleLogin = useCallback((username: string, password: string) => {
    setIsLoggingIn(true);
    setLoginError(null);

    // Create a temporary WebSocket for login
    const ws = new WebSocket(config.wsUrl);
    loginWs.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: 'admin_login',
        username,
        password,
      }));
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as ServerMessage;
        
        if (data.type === 'login_success') {
          const msg = data as LoginSuccess;
          tokenRef.current = msg.token;
          setIsAuthenticated(true);
          setIsLoggingIn(false);
          setLoginError(null);
          ws.close();
        } else if (data.type === 'login_failed') {
          const msg = data as LoginFailed;
          setIsLoggingIn(false);
          setLoginError(msg.message || 'Invalid credentials');
          ws.close();
        }
      } catch (error) {
        console.error('[v0] Failed to parse login response:', error);
      }
    };

    ws.onerror = () => {
      setIsLoggingIn(false);
      setLoginError('Connection failed. Please try again.');
    };

    ws.onclose = () => {
      loginWs.current = null;
    };
  }, []);

  // Connect main WebSocket after authentication
  useEffect(() => {
    if (isAuthenticated && tokenRef.current) {
      setConnectionStatus('connecting');
      connect();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

  // Register as admin when main connection is established
  useEffect(() => {
    if (connectionStatus === 'connected' && tokenRef.current) {
      send({
        type: 'register_admin',
        token: tokenRef.current,
      });
    }
  }, [connectionStatus, send]);

  // Handle admin actions
  const handleAction = useCallback((action: AdminAction) => {
    if (!tokenRef.current) return;

    send({
      type: action,
      token: tokenRef.current,
    });
  }, [send]);

  // Cleanup login WebSocket on unmount
  useEffect(() => {
    return () => {
      if (loginWs.current) {
        loginWs.current.close();
      }
    };
  }, []);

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
      <main className="flex-1 flex flex-col md:flex-row md:h-[calc(100vh-theme(spacing.12))] md:overflow-hidden">
        {/* Left Column: Connected Teams (Hidden on Mobile) */}
        <TeamsList clients={clientsList} connectedCount={connectedCount} />

        {/* Center Column: Admin Controls (Shows first on mobile) */}
        <div className="order-first md:order-none flex-1 md:overflow-y-auto">
          <AdminControls buzzerStatus={buzzerStatus} onAction={handleAction} />
        </div>

        {/* Right Column: Buzz Timeline (Desktop only) */}
        <div className="hidden md:block order-2 md:order-none">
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
