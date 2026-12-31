import type {
  ClientGameState,
  GameMode,
  GamePhase,
  PlayerPublic,
  TableCard,
} from './protocol.ts';

export const HAND_SIZE = 6;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface PlayerRecord {
  id: string;
  name: string;
  connected: boolean;
  isHost: boolean;
}

export interface RoomState {
  code: string;
  hostId: string;
  mode: GameMode;
  phase: GamePhase;
  allCardIds: string[];
  players: PlayerRecord[];
  hands: Record<string, string[]>;
  table: TableCard[];
  tablePlaySeq: number;
  votes: Record<string, string>; // voterPlayerId -> tableCard.id
  deck: string[];
  discard: string[];
  allSituations: string[];
  situationDeck: string[];
  situationDiscard: string[];
  currentSituation: string | null;
  readerIndex: number;
  toastSeq: number;
  lastToast: { id: number; text: string } | null;
}

export interface StateActionResult {
  state: RoomState;
  error?: string;
  toast?: string;
}

export function generateRoomCode(rng: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
}

export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createRoomState(params: {
  code: string;
  hostId: string;
  hostName: string;
  mode: GameMode;
  allCardIds: string[];
  allSituations: string[];
}): RoomState {
  return {
    code: params.code,
    hostId: params.hostId,
    mode: params.mode,
    phase: 'lobby',
    allCardIds: [...params.allCardIds],
    players: [
      {
        id: params.hostId,
        name: sanitizeName(params.hostName, 'Хост'),
        connected: true,
        isHost: true,
      },
    ],
    hands: {},
    table: [],
    tablePlaySeq: 0,
    votes: {},
    deck: [],
    discard: [],
    allSituations: [...params.allSituations],
    situationDeck: [],
    situationDiscard: [],
    currentSituation: null,
    readerIndex: 0,
    toastSeq: 0,
    lastToast: null,
  };
}

export function sanitizeName(raw: string, fallback = 'Игрок'): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, 20);
  return trimmed.length > 0 ? trimmed : fallback;
}

function withToast(state: RoomState, text: string): RoomState {
  const toastSeq = state.toastSeq + 1;
  return { ...state, toastSeq, lastToast: { id: toastSeq, text } };
}

function drawFromDeck(
  deck: string[],
  discard: string[],
  avoidCardId: string | null,
  rng: () => number,
): { cardId: string | null; deck: string[]; discard: string[]; reshuffled: boolean } {
  let nextDeck = [...deck];
  let nextDiscard = [...discard];
  let reshuffled = false;

  if (nextDeck.length === 0) {
    if (nextDiscard.length === 0) {
      return { cardId: null, deck: nextDeck, discard: nextDiscard, reshuffled: false };
    }
    nextDeck = shuffle(nextDiscard, rng);
    nextDiscard = [];
    reshuffled = true;
  }

  // Avoid immediately giving back the exact card the player just played if alternatives exist.
  if (avoidCardId !== null && nextDeck.length > 1 && nextDeck[0] === avoidCardId) {
    const swapIdx = nextDeck.findIndex((id, i) => i > 0 && id !== avoidCardId);
    if (swapIdx > 0) {
      [nextDeck[0], nextDeck[swapIdx]] = [nextDeck[swapIdx], nextDeck[0]];
    }
  }

  const cardId = nextDeck.shift() ?? null;
  return { cardId, deck: nextDeck, discard: nextDiscard, reshuffled };
}

function drawSituation(
  situationDeck: string[],
  situationDiscard: string[],
  avoidText: string | null,
  rng: () => number,
): { text: string | null; deck: string[]; discard: string[]; reshuffled: boolean } {
  let nextDeck = [...situationDeck];
  let nextDiscard = [...situationDiscard];
  let reshuffled = false;

  if (nextDeck.length === 0) {
    if (nextDiscard.length === 0) {
      return { text: null, deck: nextDeck, discard: nextDiscard, reshuffled: false };
    }
    nextDeck = shuffle(nextDiscard, rng);
    nextDiscard = [];
    reshuffled = true;
  }

  if (avoidText !== null && nextDeck.length > 1 && nextDeck[0] === avoidText) {
    const swapIdx = nextDeck.findIndex((t, i) => i > 0 && t !== avoidText);
    if (swapIdx > 0) {
      [nextDeck[0], nextDeck[swapIdx]] = [nextDeck[swapIdx], nextDeck[0]];
    }
  }

  const text = nextDeck.shift() ?? null;
  return { text, deck: nextDeck, discard: nextDiscard, reshuffled };
}

function naturalCardAngle(index: number, rng: () => number): number {
  const baseSign = index % 2 === 0 ? -1 : 1;
  const magnitude = 2 + rng() * 4.5; // 2..6.5 deg natural toss tilt
  return Math.round(baseSign * magnitude * 10) / 10;
}

export function setRoomMode(state: RoomState, mode: GameMode): RoomState {
  if (state.phase !== 'lobby') return state;
  return { ...state, mode };
}

export function setPackCards(state: RoomState, allCardIds: string[]): RoomState {
  if (state.phase !== 'lobby') return state;
  return { ...state, allCardIds: [...allCardIds] };
}

export function renamePlayer(state: RoomState, playerId: string, name: string): RoomState {
  const clean = sanitizeName(name);
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, name: sanitizeName(name, p.name) } : p,
    ),
    table: state.table.map((t) => (t.playerId === playerId ? { ...t, playerName: clean } : t)),
  };
}

export function setPlayerConnected(state: RoomState, playerId: string, connected: boolean): RoomState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === playerId ? { ...p, connected } : p)),
  };
}

export function joinOrReconnectPlayer(
  state: RoomState,
  playerId: string,
  rawName: string,
  rng: () => number = Math.random,
): StateActionResult {
  const existing = state.players.find((p) => p.id === playerId);
  if (existing) {
    const updatedName = sanitizeName(rawName, existing.name);
    const updated: RoomState = {
      ...state,
      players: state.players.map((p) =>
        p.id === playerId ? { ...p, name: updatedName, connected: true } : p,
      ),
      table: state.table.map((t) =>
        t.playerId === playerId ? { ...t, playerName: updatedName } : t,
      ),
    };
    return { state: updated };
  }

  const name = sanitizeName(rawName);
  const newPlayer: PlayerRecord = { id: playerId, name, connected: true, isHost: false };

  if (state.phase === 'lobby') {
    return {
      state: { ...state, players: [...state.players, newPlayer] },
    };
  }

  let deck = [...state.deck];
  let discard = [...state.discard];
  const hand: string[] = [];
  let reshuffled = false;

  if (deck.length + discard.length < HAND_SIZE) {
    return {
      state,
      error: `Не хватает свободных мемов для нового игрока (осталось ${deck.length + discard.length}, нужно ${HAND_SIZE}).`,
    };
  }

  for (let i = 0; i < HAND_SIZE; i++) {
    const drawn = drawFromDeck(deck, discard, null, rng);
    if (!drawn.cardId) break;
    hand.push(drawn.cardId);
    deck = drawn.deck;
    discard = drawn.discard;
    if (drawn.reshuffled) reshuffled = true;
  }

  let next: RoomState = {
    ...state,
    players: [...state.players, newPlayer],
    hands: { ...state.hands, [playerId]: hand },
    deck,
    discard,
  };

  if (reshuffled) {
    next = withToast(next, 'Колода закончилась — замешали сброс');
    return { state: next, toast: 'Колода закончилась — замешали сброс' };
  }

  return { state: next };
}

export function movePlayer(state: RoomState, playerId: string, delta: -1 | 1): RoomState {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx < 0) return state;
  const target = idx + delta;
  if (target < 0 || target >= state.players.length) return state;

  const currentReaderId = state.players[state.readerIndex]?.id ?? null;
  const players = [...state.players];
  [players[idx], players[target]] = [players[target], players[idx]];

  let readerIndex = state.readerIndex;
  if (currentReaderId) {
    const newIdx = players.findIndex((p) => p.id === currentReaderId);
    if (newIdx >= 0) readerIndex = newIdx;
  }

  return { ...state, players, readerIndex };
}

export function removePlayer(state: RoomState, playerId: string): RoomState {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx < 0) return state;
  if (state.players[idx].isHost) return state;

  const currentReaderId = state.players[state.readerIndex]?.id ?? null;
  const removedHand = state.hands[playerId] ?? [];
  const nextHands = { ...state.hands };
  delete nextHands[playerId];

  const players = state.players.filter((p) => p.id !== playerId);
  const discard = [...state.discard, ...removedHand];
  const nextVotes = { ...state.votes };
  delete nextVotes[playerId];

  let readerIndex = 0;
  if (players.length > 0) {
    if (currentReaderId === playerId) {
      readerIndex = idx % players.length;
    } else if (currentReaderId) {
      const found = players.findIndex((p) => p.id === currentReaderId);
      readerIndex = found >= 0 ? found : 0;
    }
  }

  return {
    ...state,
    players,
    hands: nextHands,
    votes: nextVotes,
    discard,
    readerIndex,
  };
}

export function minCardsRequired(playerCount: number): number {
  return Math.max(HAND_SIZE, playerCount * HAND_SIZE);
}

export function startGame(state: RoomState, rng: () => number = Math.random): StateActionResult {
  if (state.players.length === 0) {
    return { state, error: 'В лобби никого нет.' };
  }
  const needed = minCardsRequired(state.players.length);
  if (state.allCardIds.length < needed) {
    return {
      state,
      error: `Нужно минимум ${needed} мемов для ${state.players.length} игроков (по ${HAND_SIZE} на руку). Сейчас: ${state.allCardIds.length}.`,
    };
  }
  if (state.mode === 'app' && state.allSituations.length === 0) {
    return { state, error: 'Список ситуаций пуст.' };
  }

  let deck = shuffle(state.allCardIds, rng);
  const hands: Record<string, string[]> = {};

  for (const player of state.players) {
    hands[player.id] = deck.slice(0, HAND_SIZE);
    deck = deck.slice(HAND_SIZE);
  }

  let situationDeck: string[] = [];
  let situationDiscard: string[] = [];
  let currentSituation: string | null = null;

  if (state.mode === 'app') {
    const shuffledSit = shuffle(state.allSituations, rng);
    currentSituation = shuffledSit[0] ?? null;
    situationDeck = shuffledSit.slice(1);
    situationDiscard = [];
  }

  return {
    state: {
      ...state,
      phase: 'playing',
      hands,
      table: [],
      tablePlaySeq: 0,
      votes: {},
      deck,
      discard: [],
      situationDeck,
      situationDiscard,
      currentSituation,
      readerIndex: 0,
      lastToast: null,
    },
  };
}

/**
 * Plays a card from the player's hand onto the shared table and immediately
 * deals one replacement card from the shared deck (reshuffling discard if empty).
 */
export function discardCard(
  state: RoomState,
  playerId: string,
  cardId: string,
  rng: () => number = Math.random,
): StateActionResult {
  if (state.phase !== 'playing') {
    return { state, error: 'Игра ещё не началась.' };
  }
  const hand = state.hands[playerId];
  const player = state.players.find((p) => p.id === playerId);
  if (!hand || !player) {
    return { state, error: 'Игрок не найден.' };
  }
  if (state.table.some((t) => t.playerId === playerId)) {
    return { state, error: 'Ты уже положил карту в этом раунде.' };
  }
  const cardIdx = hand.indexOf(cardId);
  if (cardIdx < 0) {
    return { state };
  }

  // Keep the played card on the table (not in discard yet) so it stays visible
  // and cannot be re-dealt while still lying on the table.
  const drawn = drawFromDeck(state.deck, state.discard, cardId, rng);
  const nextHand = [...hand];

  if (drawn.cardId) {
    nextHand[cardIdx] = drawn.cardId;
  } else {
    nextHand.splice(cardIdx, 1);
  }

  const nextSeq = state.tablePlaySeq + 1;
  const tableEntry: TableCard = {
    id: `t${nextSeq}-${cardId}`,
    cardId,
    playerId,
    playerName: player.name,
    angle: naturalCardAngle(state.table.length, rng),
    jitterX: Math.round((rng() - 0.5) * 6),
    jitterY: Math.round((rng() - 0.5) * 6),
  };

  let next: RoomState = {
    ...state,
    hands: { ...state.hands, [playerId]: nextHand },
    table: [...state.table, tableEntry],
    tablePlaySeq: nextSeq,
    deck: drawn.deck,
    discard: drawn.discard,
  };

  if (drawn.reshuffled) {
    const msg = 'Колода закончилась — замешали сброс';
    next = withToast(next, msg);
    return { state: next, toast: msg };
  }

  return { state: next };
}

/**
 * Voting unlocks once every player currently in the room has placed a card on the table.
 */
export function isVotingOpen(state: Pick<RoomState, 'table' | 'players'>): boolean {
  return state.players.length > 0 && state.table.length >= state.players.length;
}

/**
 * Casts, switches, or toggles off a player's vote for a card on the table.
 */
export function castVote(
  state: RoomState,
  voterId: string,
  tableCardId: string,
): StateActionResult {
  if (state.phase !== 'playing') {
    return { state, error: 'Игра ещё не началась.' };
  }
  if (!state.players.some((p) => p.id === voterId)) {
    return { state, error: 'Игрок не найден.' };
  }
  if (!isVotingOpen(state)) {
    return { state, error: 'Голосование откроется, когда все положат карты.' };
  }
  const target = state.table.find((t) => t.id === tableCardId);
  if (!target) {
    return { state, error: 'Карта не найдена на столе.' };
  }
  if (state.players.length >= 2 && target.playerId === voterId) {
    return { state, error: 'За свою карту голосовать нельзя.' };
  }

  const nextVotes = { ...state.votes };
  if (nextVotes[voterId] === tableCardId) {
    delete nextVotes[voterId];
  } else {
    nextVotes[voterId] = tableCardId;
  }

  return { state: { ...state, votes: nextVotes } };
}

/**
 * Sweeps all cards currently on the table into the discard pile for a fresh round.
 */
export function clearTable(state: RoomState): RoomState {
  if (state.table.length === 0 && Object.keys(state.votes).length === 0) return state;
  const playedIds = state.table.map((t) => t.cardId);
  return {
    ...state,
    table: [],
    votes: {},
    discard: [...state.discard, ...playedIds],
  };
}

export function advanceTurn(
  state: RoomState,
  actorId: string,
  rng: () => number = Math.random,
): StateActionResult {
  if (state.phase !== 'playing' || state.mode !== 'app') {
    return { state };
  }
  const currentReader = state.players[state.readerIndex];
  const isAllowed = actorId === state.hostId || (currentReader && actorId === currentReader.id);
  if (!isAllowed) {
    return { state, error: 'Передать ход может только текущий читающий или хост.' };
  }

  const swept = clearTable(state);
  const nextReaderIndex =
    swept.players.length > 0 ? (swept.readerIndex + 1) % swept.players.length : 0;

  const discardWithPrev = swept.currentSituation
    ? [...swept.situationDiscard, swept.currentSituation]
    : [...swept.situationDiscard];

  const drawn = drawSituation(
    swept.situationDeck,
    discardWithPrev,
    swept.currentSituation,
    rng,
  );

  let next: RoomState = {
    ...swept,
    readerIndex: nextReaderIndex,
    situationDeck: drawn.deck,
    situationDiscard: drawn.discard,
    currentSituation: drawn.text,
  };

  if (drawn.reshuffled) {
    const msg = 'Ситуации закончились — перемешали заново';
    next = withToast(next, msg);
    return { state: next, toast: msg };
  }

  return { state: next };
}

export function projectForPlayer(state: RoomState, playerId: string): ClientGameState {
  const reader = state.mode === 'app' ? state.players[state.readerIndex] ?? null : null;
  const isReader = state.phase === 'playing' && reader !== null && reader.id === playerId;
  const players: PlayerPublic[] = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    connected: p.connected,
    isHost: p.isHost,
  }));

  return {
    phase: state.phase,
    mode: state.mode,
    code: state.code,
    selfId: playerId,
    hostId: state.hostId,
    players,
    readerId: reader ? reader.id : null,
    readerName: reader ? reader.name : null,
    // Strict privacy: ONLY the current reader receives the situation text.
    situationText: isReader ? state.currentSituation : null,
    deckCount: state.deck.length,
    packCount: state.allCardIds.length,
    handIds: [...(state.hands[playerId] ?? [])],
    table: state.table.map((t) => ({ ...t })),
    votes: { ...state.votes },
    toast: state.lastToast ?? undefined,
  };
}
