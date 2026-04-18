export type BuzzerStatus = 'disabled' | 'enabled' | 'unavailable';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface ConnectedClient {
  team_name: string;
  is_you: boolean;
  is_hidden: boolean;
  client_id?: string;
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

export interface BuzzAccepted {
  type: 'buzz_accepted';
}

export type BuzzRejectedCode =
  | 'NOT_ENABLED'
  | 'UNAVAILABLE'
  | 'ANONYMOUS_NOT_ALLOWED'
  | 'ALREADY_BUZZED'
  | 'INVALID_CHALLENGE'
  | 'INVALID_TIMESTAMP'
  | 'TIMESTAMP_BEFORE_ENABLE'
  | 'TIMESTAMP_TOO_LATE'
  | 'TIMESTAMP_ORDER_INVALID'
  | 'REACTION_TOO_FAST'
  | 'RATE_LIMITED'
  | string;

export interface BuzzRejected {
  type: 'buzz_rejected';
  code: BuzzRejectedCode;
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

export interface RegisterClient {
  type: 'register_client';
  timestamp: number;
}

export interface SetName {
  type: 'set_name';
  name: string;
}

export interface BuzzMessage {
  type: 'buzz';
  challenge: string;
  client_received_at: number;
  buzzed_at: number;
}

export interface Ping {
  type: 'ping';
}

// Admin Commands
export interface AdminLogin {
  type: 'admin_login';
  username: string;
  password?: string;
  token?: string;
}

export interface AdminAction {
  type: 'enable_buzzer' | 'disable_buzzer' | 'reset_timeline';
  token: string;
}

export interface DisconnectClientAction {
  type: 'disconnect_client';
  token: string;
  client_id: string;
}

export type ClientMessage =
  | RegisterClient
  | SetName
  | BuzzMessage
  | Ping
  | AdminLogin
  | AdminAction
  | DisconnectClientAction;

// Admin Server Messages
export interface AdminLoginSuccess {
  type: 'admin_login_success';
  token: string;
}

export interface AdminLoginFailed {
  type: 'admin_login_failed';
  message: string;
}

export type ServerMessage =
  | RegistrationBootstrap
  | ConnectedClientsUpdate
  | BuzzTimelineUpdate
  | BuzzerEnabled
  | BuzzerDisabled
  | BuzzerUnavailable
  | BuzzAccepted
  | BuzzRejected
  | ErrorMessage
  | AdminLoginSuccess
  | AdminLoginFailed
  | Pong;
