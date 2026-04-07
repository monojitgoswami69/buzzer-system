/**
 * CHRONO-BUZZ Type Definitions
 * Matches backend-gen2 API specification
 */

// ============================================================================
// Enums
// ============================================================================

export type BuzzerStatus = 'disabled' | 'enabled' | 'locked';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

// ============================================================================
// Server → Client Messages
// ============================================================================

export interface BuzzResult {
  client_id: string;
  team_name: string;
  reaction_time_ms: number;
  rank: number;
}

export interface ConnectedClient {
  client_id: string;
  team_name: string;
  connected_at: number;
  has_buzzed: boolean;
}

export interface StateUpdate {
  type: 'state_update';
  status: BuzzerStatus;
  enable_timestamp: number | null;
  buzz_results: BuzzResult[];
  connected_clients: number;
  clients_list: ConnectedClient[];
  round_number: number;
  challenge?: string; // Only for participants when status=enabled
}

export interface LoginSuccess {
  type: 'login_success';
  token: string;
}

export interface LoginFailed {
  type: 'login_failed';
  message: string;
  retry_after?: number;
}

export interface AuthFailed {
  type: 'auth_failed';
  message: string;
}

export interface BuzzAccepted {
  type: 'buzz_accepted';
  reaction_time_ms: number;
  current_rank: number;
}

export interface BuzzRejected {
  type: 'buzz_rejected';
  reason: string;
}

export interface ErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export interface Pong {
  type: 'pong';
}

export type ServerMessage =
  | StateUpdate
  | LoginSuccess
  | LoginFailed
  | AuthFailed
  | BuzzAccepted
  | BuzzRejected
  | ErrorMessage
  | Pong;

// ============================================================================
// Client → Server Messages
// ============================================================================

export interface RegisterClient {
  type: 'register_client';
  client_id: string;
  team_name: string;
}

export interface AdminLogin {
  type: 'admin_login';
  username: string;
  password: string;
}

export interface RegisterAdmin {
  type: 'register_admin';
  token: string;
}

export interface BuzzMessage {
  type: 'buzz';
  challenge: string;
  enabled_at: number;
  buzzed_at: number;
}

export interface AdminCommand {
  type: 'enable_buzzer' | 'disable_buzzer' | 'lock_buzzer' | 'reset_buzzer' | 'full_reset';
  token: string;
}

export interface Ping {
  type: 'ping';
}

export type ClientMessage =
  | RegisterClient
  | AdminLogin
  | RegisterAdmin
  | BuzzMessage
  | AdminCommand
  | Ping;

// ============================================================================
// Application State
// ============================================================================

export interface BuzzerState {
  status: BuzzerStatus;
  enableTimestamp: number | null;
  challenge: string | null;
  buzzResults: BuzzResult[];
  connectedClients: number;
  clientsList: ConnectedClient[];
  roundNumber: number;
}

export interface ClientState extends BuzzerState {
  connectionStatus: ConnectionStatus;
  clientId: string;
  teamName: string;
  hasBuzzed: boolean;
  enabledAt: number | null;
  myBuzzResult: BuzzResult | null;
}

export interface AdminState extends BuzzerState {
  connectionStatus: ConnectionStatus;
  isAuthenticated: boolean;
  token: string | null;
  loginError: string | null;
}

// ============================================================================
// Configuration
// ============================================================================

export interface Config {
  wsUrl: string;
}
