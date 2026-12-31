export type GameMode = 'physical' | 'app';
export type GamePhase = 'lobby' | 'playing';

export interface PlayerPublic {
  id: string;
  name: string;
  connected: boolean;
  isHost: boolean;
}

export interface TableCard {
  id: string; // unique play instance id for animations
  cardId: string;
  playerId: string;
  playerName: string;
  angle: number; // subtle tilt in degrees
  jitterX: number; // subtle % offset
  jitterY: number; // subtle % offset
}

export interface ClientGameState {
  phase: GamePhase;
  mode: GameMode;
  code: string;
  selfId: string;
  hostId: string;
  players: PlayerPublic[];
  readerId: string | null;
  readerName: string | null;
  situationText: string | null;
  deckCount: number;
  packCount: number;
  handIds: string[];
  table: TableCard[];
  votes: Record<string, string>; // voterPlayerId -> tableCard.id
  toast?: { id: number; text: string };
}

export type ClientMessage =
  | { type: 'hello'; playerId: string; name: string }
  | { type: 'discard'; cardId: string }
  | { type: 'vote'; tableCardId: string }
  | { type: 'clear_table' }
  | { type: 'next_situation' }
  | { type: 'request_card'; cardId: string }
  | { type: 'ping' };

export type HostMessage =
  | { type: 'state'; state: ClientGameState }
  | { type: 'card_data'; cardId: string; mime: string; buffer: ArrayBuffer }
  | { type: 'error'; message: string }
  | { type: 'kicked'; message: string }
  | { type: 'pong' };
