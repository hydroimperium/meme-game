import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HAND_SIZE,
  advanceTurn,
  castVote,
  clearTable,
  createRoomState,
  discardCard,
  isVotingOpen,
  joinOrReconnectPlayer,
  movePlayer,
  projectForPlayer,
  removePlayer,
  startGame,
} from './gameState.ts';

function makeIds(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `m${i + 1}`);
}

function assertDeckInvariant(state: ReturnType<typeof createRoomState>) {
  const seen = new Set<string>();
  const all: string[] = [...state.deck, ...state.discard, ...state.table.map((t) => t.cardId)];
  for (const hand of Object.values(state.hands)) {
    all.push(...hand);
  }
  for (const id of all) {
    assert.equal(seen.has(id), false, `duplicate card detected: ${id}`);
    seen.add(id);
  }
  assert.equal(seen.size, state.allCardIds.length, 'total card count mismatch');
}

test('deals unique 6-card hands with zero duplicates across players', () => {
  let state = createRoomState({
    code: 'ABCD',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'app',
    allCardIds: makeIds(30),
    allSituations: ['С1', 'С2', 'С3'],
  });
  state = joinOrReconnectPlayer(state, 'p2', 'Дима').state;
  state = joinOrReconnectPlayer(state, 'p3', 'Саня').state;

  const started = startGame(state);
  assert.equal(started.error, undefined);
  state = started.state;

  assert.equal(state.hands.h.length, HAND_SIZE);
  assert.equal(state.hands.p2.length, HAND_SIZE);
  assert.equal(state.hands.p3.length, HAND_SIZE);
  assert.equal(state.deck.length, 12);
  assert.equal(state.table.length, 0);
  assertDeckInvariant(state);
});

test('refuses to start if pack has fewer than players * 6 cards', () => {
  let state = createRoomState({
    code: 'ABCD',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'physical',
    allCardIds: makeIds(10),
    allSituations: [],
  });
  state = joinOrReconnectPlayer(state, 'p2', 'Дима').state;

  const started = startGame(state);
  assert.ok(started.error);
  assert.equal(state.phase, 'lobby');
});

test('playing a card puts it on the shared table with author name, keeps uniqueness, and clearTable moves it to discard', () => {
  let state = createRoomState({
    code: 'WXYZ',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'physical',
    allCardIds: makeIds(14), // 2 players * 6 = 12 in hands, 2 left in deck
    allSituations: [],
  });
  state = joinOrReconnectPlayer(state, 'p2', 'Дима').state;
  state = startGame(state).state;
  assert.equal(state.deck.length, 2);

  // First play moves card to table and draws replacement.
  const firstPlayed = state.hands.h[0];
  let res = discardCard(state, 'h', firstPlayed);
  state = res.state;
  assert.equal(state.hands.h.length, HAND_SIZE);
  assert.equal(state.hands.h.includes(firstPlayed), false);
  assert.equal(state.table.length, 1);
  assert.equal(state.table[0].cardId, firstPlayed);
  assert.equal(state.table[0].playerName, 'Артём');
  assert.ok(Math.abs(state.table[0].angle) >= 2 && Math.abs(state.table[0].angle) <= 6.5);
  assert.equal(state.deck.length, 1);
  assert.equal(state.discard.length, 0);
  assertDeckInvariant(state);

  // Player cannot place a second card on the table in the same round.
  const blocked = discardCard(state, 'h', state.hands.h[1]);
  assert.ok(blocked.error);
  assert.equal(blocked.state.table.length, 1);
  assert.equal(blocked.state.deck.length, 1);
  assertDeckInvariant(blocked.state);

  // Second play by p2 adds a second card to table.
  const secondPlayed = state.hands.p2[2];
  res = discardCard(state, 'p2', secondPlayed);
  state = res.state;
  assert.equal(state.table.length, 2);
  assert.equal(state.table[1].playerName, 'Дима');
  assert.equal(state.deck.length, 0);
  assertDeckInvariant(state);

  // Clearing table moves both played cards into discard.
  state = clearTable(state);
  assert.equal(state.table.length, 0);
  assert.deepEqual(state.discard, [firstPlayed, secondPlayed]);
  assertDeckInvariant(state);

  // After table clears, player can play again (triggers reshuffle of discard).
  const thirdPlayed = state.hands.h[1];
  res = discardCard(state, 'h', thirdPlayed);
  assert.equal(res.error, undefined);
  state = res.state;
  assert.ok(res.toast);
  assert.equal(state.table.length, 1);
  assert.equal(state.table[0].cardId, thirdPlayed);
  assertDeckInvariant(state);
});

test('only current reader receives situationText in app mode and advanceTurn clears the table', () => {
  let state = createRoomState({
    code: 'TEST',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'app',
    allCardIds: makeIds(24),
    allSituations: ['Ситуация А', 'Ситуация Б'],
  });
  state = joinOrReconnectPlayer(state, 'p2', 'Дима').state;
  state = joinOrReconnectPlayer(state, 'p3', 'Вася').state;

  // Host puts p3 first in turn order.
  state = movePlayer(state, 'p3', -1);
  state = movePlayer(state, 'p3', -1);
  assert.deepEqual(
    state.players.map((p) => p.id),
    ['p3', 'h', 'p2'],
  );

  state = startGame(state).state;
  state = discardCard(state, 'p3', state.hands.p3[0]).state;
  state = discardCard(state, 'h', state.hands.h[0]).state;
  assert.equal(state.table.length, 2);

  const viewP3 = projectForPlayer(state, 'p3');
  const viewH = projectForPlayer(state, 'h');
  const viewP2 = projectForPlayer(state, 'p2');

  assert.equal(viewP3.readerId, 'p3');
  assert.ok(viewP3.situationText);
  assert.equal(viewH.situationText, null);
  assert.equal(viewP2.situationText, null);
  assert.equal(viewP2.table.length, 2);

  // Non-reader non-host cannot advance turn.
  const denied = advanceTurn(state, 'p2');
  assert.ok(denied.error);

  // Reader advances turn -> next reader ('h') and table swept to discard.
  const next = advanceTurn(state, 'p3');
  assert.equal(next.error, undefined);
  state = next.state;
  assert.equal(state.table.length, 0);
  assert.equal(state.discard.length, 2);
  assertDeckInvariant(state);

  assert.equal(projectForPlayer(state, 'h').situationText !== null, true);
  assert.equal(projectForPlayer(state, 'p3').situationText, null);
  assert.equal(projectForPlayer(state, 'p2').situationText, null);

  // Advancing from the 2nd situation reshuffles seamlessly.
  const reshuffled = advanceTurn(state, 'h');
  assert.ok(reshuffled.toast);
  state = reshuffled.state;
  assert.equal(projectForPlayer(state, 'p2').situationText !== null, true);

  const looped = advanceTurn(state, 'p2');
  assert.equal(projectForPlayer(looped.state, 'p3').situationText !== null, true);
});

test('late joiner gets 6 unique cards and removing player returns cards to discard', () => {
  let state = createRoomState({
    code: 'LATE',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'physical',
    allCardIds: makeIds(20),
    allSituations: [],
  });
  state = joinOrReconnectPlayer(state, 'p2', 'Дима').state;
  state = startGame(state).state;

  const late = joinOrReconnectPlayer(state, 'p3', 'Катя');
  assert.equal(late.error, undefined);
  state = late.state;
  assert.equal(state.hands.p3.length, HAND_SIZE);
  assertDeckInvariant(state);

  // Reconnect returns exact same hand.
  const savedHand = [...state.hands.p3];
  state = joinOrReconnectPlayer(state, 'p3', 'Катя 2').state;
  assert.deepEqual(state.hands.p3, savedHand);
  assert.equal(state.players.find((p) => p.id === 'p3')?.name, 'Катя 2');

  // Remove player returns cards to discard cleanly.
  state = removePlayer(state, 'p2');
  assert.equal(state.hands.p2, undefined);
  assert.equal(state.discard.length, HAND_SIZE);
  assertDeckInvariant(state);
});

test('physical mode never leaks situations', () => {
  let state = createRoomState({
    code: 'PHYS',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'physical',
    allCardIds: makeIds(12),
    allSituations: ['Секрет'],
  });
  state = startGame(state).state;
  const view = projectForPlayer(state, 'h');
  assert.equal(view.readerId, null);
  assert.equal(view.situationText, null);
});

test('voting unlocks after all players place cards, blocks self-vote, switches/toggles, and clears on new round', () => {
  let state = createRoomState({
    code: 'VOTE',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'physical',
    allCardIds: makeIds(30),
    allSituations: [],
  });
  state = joinOrReconnectPlayer(state, 'p2', 'Дима').state;
  state = joinOrReconnectPlayer(state, 'p3', 'Саня').state;
  state = startGame(state).state;

  // Before all 3 throw, voting is locked.
  state = discardCard(state, 'h', state.hands.h[0]).state;
  state = discardCard(state, 'p2', state.hands.p2[0]).state;
  assert.equal(isVotingOpen(state), false);
  const earlyVote = castVote(state, 'h', state.table[1].id);
  assert.ok(earlyVote.error);

  // 3rd player throws -> voting opens.
  state = discardCard(state, 'p3', state.hands.p3[0]).state;
  assert.equal(isVotingOpen(state), true);

  const hCard = state.table.find((t) => t.playerId === 'h')!.id;
  const p2Card = state.table.find((t) => t.playerId === 'p2')!.id;
  const p3Card = state.table.find((t) => t.playerId === 'p3')!.id;

  // Cannot vote for own card with 2+ players.
  const selfVote = castVote(state, 'h', hCard);
  assert.ok(selfVote.error);

  // Cast, switch, and toggle off vote.
  state = castVote(state, 'h', p2Card).state;
  assert.equal(state.votes.h, p2Card);

  state = castVote(state, 'h', p3Card).state;
  assert.equal(state.votes.h, p3Card);

  state = castVote(state, 'p2', p3Card).state;
  assert.equal(state.votes.p2, p3Card);

  state = castVote(state, 'h', p3Card).state;
  assert.equal(state.votes.h, undefined);

  // Clearing table resets votes too.
  state = clearTable(state);
  assert.deepEqual(state.votes, {});
});
