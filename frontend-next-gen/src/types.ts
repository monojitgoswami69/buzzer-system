export type BuzzerStatus = 'disabled' | 'enabled' | 'unavailable';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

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
  | BuzzAccepted
  | BuzzRejected
  | ErrorMessage
  | Pong;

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

export type ClientMessage = RegisterClient | SetName | BuzzMessage | Ping;
