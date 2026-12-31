import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HAND_SIZE,
  advanceTurn,
  createRoomState,
  discardCard,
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
  const all: string[] = [...state.deck, ...state.discard];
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

test('discard replaces card, preserves uniqueness, and reshuffles discard when deck empties', () => {
  let state = createRoomState({
    code: 'WXYZ',
    hostId: 'h',
    hostName: 'Артём',
    mode: 'physical',
    allCardIds: makeIds(13), // 2 players * 6 = 12 in hands, 1 left in deck
    allSituations: [],
  });
  state = joinOrReconnectPlayer(state, 'p2', 'Дима').state;
  state = startGame(state).state;
  assert.equal(state.deck.length, 1);

  // First discard takes the last card from deck.
  const firstPlayed = state.hands.h[0];
  let res = discardCard(state, 'h', firstPlayed);
  state = res.state;
  assert.equal(res.toast, undefined);
  assert.equal(state.hands.h.length, HAND_SIZE);
  assert.equal(state.hands.h.includes(firstPlayed), false);
  assert.equal(state.deck.length, 0);
  assert.deepEqual(state.discard, [firstPlayed]);
  assertDeckInvariant(state);

  // Second discard triggers reshuffle of discard (excluding held cards).
  const secondPlayed = state.hands.p2[2];
  res = discardCard(state, 'p2', secondPlayed);
  state = res.state;
  assert.ok(res.toast);
  assert.equal(state.hands.p2.length, HAND_SIZE);
  assert.equal(state.hands.p2.includes(secondPlayed), false);
  assert.equal(state.hands.p2.includes(firstPlayed), true);
  assertDeckInvariant(state);
});

test('only current reader receives situationText in app mode and turn order moves properly', () => {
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
  const viewP3 = projectForPlayer(state, 'p3');
  const viewH = projectForPlayer(state, 'h');
  const viewP2 = projectForPlayer(state, 'p2');

  assert.equal(viewP3.readerId, 'p3');
  assert.ok(viewP3.situationText);
  assert.equal(viewH.situationText, null);
  assert.equal(viewP2.situationText, null);

  // Non-reader non-host cannot advance turn.
  const denied = advanceTurn(state, 'p2');
  assert.ok(denied.error);

  // Reader advances turn to next player (host 'h').
  const next = advanceTurn(state, 'p3');
  assert.equal(next.error, undefined);
  state = next.state;

  assert.equal(projectForPlayer(state, 'h').situationText !== null, true);
  assert.equal(projectForPlayer(state, 'p3').situationText, null);
  assert.equal(projectForPlayer(state, 'p2').situationText, null);

  // After advancing from the 2nd situation, situations reshuffle seamlessly.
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
