/**
 * CHRONO-BUZZ Type Definitions
 * Matches backend-new API specification
 */

// ============================================================================
// Enums
// ============================================================================

export type BuzzerStatus = 'disabled' | 'enabled' | 'unavailable';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

// ============================================================================
// Server → Client Messages
// ============================================================================

export interface ConnectedClient {
  team_name: string;
  is_you: boolean;
}

export interface BuzzResult {
  team_name: string;
  reaction_time_ms: number;
  rank: number;
  is_you: boolean;
}

export interface RegistrationBootstrap {
  type: 'registration_bootstrap';
  status: BuzzerStatus;
  connected_clients_count: number;
  clients: ConnectedClient[];
  timeline: BuzzResult[];
}

export interface ConnectedClientsUpdate {
  type: 'connected_clients_update';
  connected_clients_count: number;
  clients: ConnectedClient[];
}

export interface BuzzTimelineUpdate {
  type: 'buzz_timeline_update';
  timeline: BuzzResult[];
}

export interface BuzzerEnabled {
  type: 'buzzer_enabled';
  enable_timestamp: number;
  challenge?: string;
}

export interface BuzzerDisabled {
  type: 'buzzer_disabled';
}

export interface BuzzerUnavailable {
  type: 'buzzer_unavailable';
  reason: string;
}

export interface AdminLoginSuccess {
  type: 'admin_login_success';
  token: string;
}

export interface AdminLoginFailed {
  type: 'admin_login_failed';
  message: string;
  retry_after?: number;
}

export interface BuzzAccepted {
  type: 'buzz_accepted';
}

export interface BuzzRejected {
  type: 'buzz_rejected';
  code: string;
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
  | RegistrationBootstrap
  | ConnectedClientsUpdate
  | BuzzTimelineUpdate
  | BuzzerEnabled
  | BuzzerDisabled
  | BuzzerUnavailable
  | AdminLoginSuccess
  | AdminLoginFailed
  | BuzzAccepted
  | BuzzRejected
  | ErrorMessage
  | Pong;

// ============================================================================
// Client → Server Messages
// ============================================================================

export interface RegisterClient {
  type: 'register_client';
  timestamp: number;
}

export interface SetName {
  type: 'set_name';
  name: string;
}

export interface AdminLogin {
  type: 'admin_login';
  username: string;
  password: string;
}

export interface BuzzMessage {
  type: 'buzz';
  challenge: string;
  client_received_at: number;
  buzzed_at: number;
}

export interface AdminCommand {
  type: 'enable_buzzer' | 'disable_buzzer' | 'reset_timeline';
  token: string;
}

export interface Ping {
  type: 'ping';
}

export type ClientMessage =
  | RegisterClient
  | SetName
  | AdminLogin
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
  connectedClientsCount: number;
  connectedClients: ConnectedClient[];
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
