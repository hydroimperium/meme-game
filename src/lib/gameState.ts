import type { ClientGameState, GameMode, GamePhase, PlayerPublic } from './protocol.ts';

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

  // Avoid immediately giving back the exact card the player just discarded if alternatives exist.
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

export function setRoomMode(state: RoomState, mode: GameMode): RoomState {
  if (state.phase !== 'lobby') return state;
  return { ...state, mode };
}

export function setPackCards(state: RoomState, allCardIds: string[]): RoomState {
  if (state.phase !== 'lobby') return state;
  return { ...state, allCardIds: [...allCardIds] };
}

export function renamePlayer(state: RoomState, playerId: string, name: string): RoomState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, name: sanitizeName(name, p.name) } : p,
    ),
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
    const updated: RoomState = {
      ...state,
      players: state.players.map((p) =>
        p.id === playerId
          ? { ...p, name: sanitizeName(rawName, p.name), connected: true }
          : p,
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

  // Late join during active game: deal up to HAND_SIZE unique free cards from deck/discard.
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
  if (!hand) {
    return { state, error: 'Игрок не найден.' };
  }
  const cardIdx = hand.indexOf(cardId);
  if (cardIdx < 0) {
    return { state };
  }

  // Keep the played card in the discard pool so it cannot be re-dealt until deck reshuffles.
  const drawn = drawFromDeck(state.deck, state.discard, cardId, rng);
  const nextDiscard = [...drawn.discard, cardId];
  const nextHand = [...hand];

  if (drawn.cardId) {
    nextHand[cardIdx] = drawn.cardId;
  } else {
    nextHand.splice(cardIdx, 1);
  }

  let next: RoomState = {
    ...state,
    hands: { ...state.hands, [playerId]: nextHand },
    deck: drawn.deck,
    discard: nextDiscard,
  };

  if (drawn.reshuffled) {
    const msg = 'Колода закончилась — замешали сброс';
    next = withToast(next, msg);
    return { state: next, toast: msg };
  }

  return { state: next };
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

  const nextReaderIndex =
    state.players.length > 0 ? (state.readerIndex + 1) % state.players.length : 0;

  const discardWithPrev = state.currentSituation
    ? [...state.situationDiscard, state.currentSituation]
    : [...state.situationDiscard];

  const drawn = drawSituation(
    state.situationDeck,
    discardWithPrev,
    state.currentSituation,
    rng,
  );

  let next: RoomState = {
    ...state,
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
    toast: state.lastToast ?? undefined,
  };
}
