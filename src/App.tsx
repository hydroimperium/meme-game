import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Play, Users } from 'lucide-react';
import { SITUATIONS } from './data/situations.ts';
import {
  advanceTurn,
  castVote,
  clearTable,
  createRoomState,
  discardCard,
  generateRoomCode,
  joinOrReconnectPlayer,
  movePlayer,
  normalizeRoomCode,
  projectForPlayer,
  removePlayer,
  renamePlayer,
  setPackCards,
  setPlayerConnected,
  setRoomMode,
  startGame,
  type RoomState,
} from './lib/gameState.ts';
import {
  clearHostSession,
  clearPackFromDb,
  getOrCreatePlayerId,
  getSavedPlayerName,
  loadHostSession,
  loadPackFromDb,
  saveHostSession,
  savePackToDb,
  savePlayerName,
  type StoredCard,
  type StoredPack,
} from './lib/storage.ts';
import { loadPackFromFiles, loadPackFromZip } from './lib/pack.ts';
import {
  ClientPeerController,
  HostPeerController,
  type ConnectionStatus,
} from './lib/p2p.ts';
import type {
  ClientGameState,
  ClientMessage,
  GameMode,
  HostMessage,
  TableCard,
} from './lib/protocol.ts';
import { useWakeLock } from './lib/useWakeLock.ts';
import { HostLobby } from './components/HostLobby.tsx';
import { HandView } from './components/HandView.tsx';
import { FullscreenCard } from './components/FullscreenCard.tsx';

type AppRole = 'none' | 'host' | 'client';

function buildJoinUrl(code: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

function readInitialRoomCode(): string {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room') ?? '';
  return normalizeRoomCode(raw);
}

export function App() {
  const selfId = useMemo(() => getOrCreatePlayerId(), []);
  const [role, setRole] = useState<AppRole>('none');
  const [playerName, setPlayerName] = useState<string>(() => getSavedPlayerName());
  const [joinCode, setJoinCode] = useState<string>(() => readInitialRoomCode());
  const [showJoinForm, setShowJoinForm] = useState<boolean>(() => readInitialRoomCode().length === 4);
  const [homeError, setHomeError] = useState<string | null>(null);

  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [statusDetail, setStatusDetail] = useState<string | undefined>(undefined);

  // Host state
  const [hostRoom, setHostRoom] = useState<RoomState | null>(null);
  const hostRoomRef = useRef<RoomState | null>(null);
  hostRoomRef.current = hostRoom;

  const [pack, setPack] = useState<StoredPack | null>(null);
  const packRef = useRef<StoredPack | null>(null);
  packRef.current = pack;
  const [loadingProgress, setLoadingProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [packError, setPackError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  // Client state
  const [clientState, setClientState] = useState<ClientGameState | null>(null);

  // Shared card blob URLs (local for host, received over WebRTC for client)
  const [cardUrls, setCardUrls] = useState<Record<string, string>>({});
  const cardUrlsRef = useRef<Record<string, string>>({});
  cardUrlsRef.current = cardUrls;
  const requestedCardsRef = useRef<Set<string>>(new Set());

  // Fullscreen & modals
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [previewTableCard, setPreviewTableCard] = useState<TableCard | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  // Toast
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastSeenToastIdRef = useRef<number>(0);

  // Controllers
  const hostPeerRef = useRef<HostPeerController | null>(null);
  const clientPeerRef = useRef<ClientPeerController | null>(null);

  // Keep host screen awake for the whole lobby + game session so iOS/Android doesn't sleep P2P.
  useWakeLock(role === 'host');

  const showToast = useCallback((text: string) => {
    setToastText(text);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastText(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const revokeAllUrls = useCallback(() => {
    for (const url of Object.values(cardUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    cardUrlsRef.current = {};
    setCardUrls({});
    requestedCardsRef.current.clear();
  }, []);

  const setLocalPackUrls = useCallback(
    (items: StoredCard[]) => {
      revokeAllUrls();
      const map: Record<string, string> = {};
      for (const item of items) {
        map[item.id] = URL.createObjectURL(item.blob);
      }
      cardUrlsRef.current = map;
      setCardUrls(map);
    },
    [revokeAllUrls],
  );

  // Cleanup URLs and peer controllers on unmount.
  useEffect(() => {
    return () => {
      hostPeerRef.current?.destroy();
      clientPeerRef.current?.destroy();
      revokeAllUrls();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [revokeAllUrls]);

  // Broadcast projected state to every player & stream any card images for their hands.
  const broadcastRoom = useCallback((room: RoomState, sendCardsToPlayerId?: string) => {
    saveHostSession(room);
    const controller = hostPeerRef.current;
    if (!controller) return;

    for (const player of room.players) {
      if (player.isHost) continue;
      const projected = projectForPlayer(room, player.id);
      controller.sendToPlayer(player.id, { type: 'state', state: projected });

      if (
        room.phase === 'playing' &&
        (!sendCardsToPlayerId || sendCardsToPlayerId === player.id)
      ) {
        const neededIds = new Set<string>([
          ...projected.handIds,
          ...projected.table.map((t) => t.cardId),
        ]);
        for (const cardId of neededIds) {
          void controller.sendCardToPlayer(player.id, cardId);
        }
      }
    }

    if (room.lastToast && room.lastToast.id > lastSeenToastIdRef.current) {
      lastSeenToastIdRef.current = room.lastToast.id;
      showToast(room.lastToast.text);
    }
  }, [showToast]);

  const applyHostUpdate = useCallback(
    (updater: (prev: RoomState) => RoomState, sendCardsTo?: string) => {
      const prev = hostRoomRef.current;
      if (!prev) return;
      const next = updater(prev);
      hostRoomRef.current = next;
      setHostRoom(next);
      broadcastRoom(next, sendCardsTo);
    },
    [broadcastRoom],
  );

  const handleHostClientMessage = useCallback(
    (playerId: string | null, msg: ClientMessage, conn: { open: boolean }) => {
      const room = hostRoomRef.current;
      if (!room || !conn.open) return;
      const controller = hostPeerRef.current;

      if (msg.type === 'hello') {
        const res = joinOrReconnectPlayer(room, msg.playerId, msg.name);
        if (res.error) {
          controller?.sendToPlayer(msg.playerId, { type: 'error', message: res.error });
          return;
        }
        hostRoomRef.current = res.state;
        setHostRoom(res.state);
        broadcastRoom(res.state, msg.playerId);
        return;
      }

      if (!playerId) return;

      if (msg.type === 'request_card') {
        const hand = room.hands[playerId] ?? [];
        const onTable = room.table.some((t) => t.cardId === msg.cardId);
        if (hand.includes(msg.cardId) || onTable) {
          void controller?.sendCardToPlayer(playerId, msg.cardId);
        }
        return;
      }

      if (msg.type === 'discard') {
        const prevHand = room.hands[playerId] ?? [];
        const res = discardCard(room, playerId, msg.cardId);
        if (res.error) {
          controller?.sendToPlayer(playerId, { type: 'error', message: res.error });
          return;
        }
        hostRoomRef.current = res.state;
        setHostRoom(res.state);
        saveHostSession(res.state);

        // Broadcast updated state, send replacement card to player, and send played table card to everyone else.
        if (controller) {
          for (const p of res.state.players) {
            if (p.isHost) continue;
            controller.sendToPlayer(p.id, {
              type: 'state',
              state: projectForPlayer(res.state, p.id),
            });
            if (p.id !== playerId) {
              void controller.sendCardToPlayer(p.id, msg.cardId);
            }
          }
          const nextHand = res.state.hands[playerId] ?? [];
          for (const cid of nextHand) {
            if (!prevHand.includes(cid)) {
              void controller.sendCardToPlayer(playerId, cid);
            }
          }
        }
        if (res.state.lastToast && res.state.lastToast.id > lastSeenToastIdRef.current) {
          lastSeenToastIdRef.current = res.state.lastToast.id;
          showToast(res.state.lastToast.text);
        }
        return;
      }

      if (msg.type === 'vote') {
        const res = castVote(room, playerId, msg.tableCardId);
        if (res.error) {
          controller?.sendToPlayer(playerId, { type: 'error', message: res.error });
          return;
        }
        hostRoomRef.current = res.state;
        setHostRoom(res.state);
        saveHostSession(res.state);
        if (controller) {
          for (const p of res.state.players) {
            if (p.isHost) continue;
            controller.sendToPlayer(p.id, {
              type: 'state',
              state: projectForPlayer(res.state, p.id),
            });
          }
        }
        return;
      }

      if (msg.type === 'clear_table') {
        const next = clearTable(room);
        hostRoomRef.current = next;
        setHostRoom(next);
        saveHostSession(next);
        if (controller) {
          for (const p of next.players) {
            if (p.isHost) continue;
            controller.sendToPlayer(p.id, {
              type: 'state',
              state: projectForPlayer(next, p.id),
            });
          }
        }
        return;
      }

      if (msg.type === 'next_situation') {
        const res = advanceTurn(room, playerId);
        if (res.error) {
          controller?.sendToPlayer(playerId, { type: 'error', message: res.error });
          return;
        }
        hostRoomRef.current = res.state;
        setHostRoom(res.state);
        saveHostSession(res.state);
        if (controller) {
          for (const p of res.state.players) {
            if (p.isHost) continue;
            controller.sendToPlayer(p.id, {
              type: 'state',
              state: projectForPlayer(res.state, p.id),
            });
          }
        }
        if (res.state.lastToast && res.state.lastToast.id > lastSeenToastIdRef.current) {
          lastSeenToastIdRef.current = res.state.lastToast.id;
          showToast(res.state.lastToast.text);
        }
      }
    },
    [broadcastRoom, showToast],
  );

  const startHostPeer = useCallback(
    (code: string, loadedPack: StoredPack | null, isRetry = false) => {
      hostPeerRef.current?.destroy();

      const controller = new HostPeerController(code, {
        onReady: () => {
          setStatusDetail(undefined);
        },
        onStatusChange: (s, detail) => {
          setStatus(s);
          setStatusDetail(detail);
        },
        onClientMessage: (pid, msg, conn) => {
          handleHostClientMessage(pid, msg, conn);
        },
        onClientDisconnect: (pid) => {
          const room = hostRoomRef.current;
          if (!room) return;
          const next = setPlayerConnected(room, pid, false);
          hostRoomRef.current = next;
          setHostRoom(next);
          broadcastRoom(next);
        },
        onIdTaken: () => {
          if (isRetry) {
            setStatus('error');
            setStatusDetail('Не удалось занять код комнаты. Попробуй ещё раз.');
            return;
          }
          const newCode = generateRoomCode();
          const room = hostRoomRef.current;
          if (room) {
            const updated = { ...room, code: newCode };
            hostRoomRef.current = updated;
            setHostRoom(updated);
            saveHostSession(updated);
          }
          startHostPeer(newCode, packRef.current, true);
        },
      });

      if (loadedPack) {
        controller.setCards(loadedPack.items);
      }
      hostPeerRef.current = controller;
      controller.start();
    },
    [broadcastRoom, handleHostClientMessage],
  );

  // Restore saved pack from IndexedDB on boot (for instant host UX).
  useEffect(() => {
    void loadPackFromDb().then((saved) => {
      if (saved && saved.items.length > 0) {
        setPack(saved);
      }
    });
  }, []);

  // Restore accidental host refresh if sessionStorage has an active room and URL has no ?room=.
  useEffect(() => {
    if (readInitialRoomCode().length === 4) return;
    const savedHost = loadHostSession();
    if (!savedHost) return;
    void loadPackFromDb().then((savedPack) => {
      if (!savedPack || savedPack.items.length === 0) {
        clearHostSession();
        return;
      }
      const restored: RoomState = {
        ...savedHost,
        table: savedHost.table ?? [],
        tablePlaySeq: savedHost.tablePlaySeq ?? 0,
        votes: savedHost.votes ?? {},
        allSituations: SITUATIONS,
        players: savedHost.players.map((p) => (p.isHost ? { ...p, connected: true } : { ...p, connected: false })),
      };
      setPack(savedPack);
      setLocalPackUrls(savedPack.items);
      hostRoomRef.current = restored;
      setHostRoom(restored);
      setRole('host');
      startHostPeer(restored.code, savedPack, true);
      showToast('Восстановили комнату после перезагрузки');
    });
  }, [setLocalPackUrls, showToast, startHostPeer]);

  const handleCreateLobby = useCallback(async () => {
    setHomeError(null);
    setPackError(null);
    setStartError(null);
    const savedPack = pack ?? (await loadPackFromDb());
    if (savedPack && savedPack.items.length > 0) {
      setPack(savedPack);
      setLocalPackUrls(savedPack.items);
    }

    const code = generateRoomCode();
    const cleanName = playerName.trim() || 'Хост';
    if (playerName.trim()) savePlayerName(cleanName);

    const room = createRoomState({
      code,
      hostId: selfId,
      hostName: cleanName,
      mode: 'physical',
      allCardIds: savedPack ? savedPack.items.map((i) => i.id) : [],
      allSituations: SITUATIONS,
    });
    lastSeenToastIdRef.current = 0;
    hostRoomRef.current = room;
    setHostRoom(room);
    saveHostSession(room);
    setRole('host');
    startHostPeer(code, savedPack ?? null);
  }, [pack, playerName, selfId, setLocalPackUrls, startHostPeer]);

  const handleJoinRoom = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      setHomeError(null);
      const code = normalizeRoomCode(joinCode);
      if (code.length !== 4) {
        setHomeError('Введи 4-значный код комнаты.');
        return;
      }
      const cleanName = playerName.trim();
      if (!cleanName) {
        setHomeError('Введи своё имя.');
        return;
      }

      savePlayerName(cleanName);
      revokeAllUrls();
      setClientState(null);
      lastSeenToastIdRef.current = 0;

      clientPeerRef.current?.destroy();
      const controller = new ClientPeerController(code, selfId, cleanName, {
        onStatusChange: (s, detail) => {
          setStatus(s);
          setStatusDetail(detail);
          if (s === 'error' && detail) {
            setHomeError(detail);
          }
        },
        onHostMessage: (msg: HostMessage) => {
          if (msg.type === 'state') {
            setClientState(msg.state);
            setHomeError(null);
            if (msg.state.toast && msg.state.toast.id > lastSeenToastIdRef.current) {
              lastSeenToastIdRef.current = msg.state.toast.id;
              showToast(msg.state.toast.text);
            }
            // Fallback retry if host push for any hand or table card didn't arrive shortly.
            const neededIds = [
              ...msg.state.handIds,
              ...(msg.state.table ?? []).map((t) => t.cardId),
            ];
            for (const cid of neededIds) {
              if (!cardUrlsRef.current[cid] && !requestedCardsRef.current.has(cid)) {
                requestedCardsRef.current.add(cid);
                window.setTimeout(() => {
                  if (clientPeerRef.current === controller && !cardUrlsRef.current[cid]) {
                    controller.send({ type: 'request_card', cardId: cid });
                  }
                  requestedCardsRef.current.delete(cid);
                }, 1500);
              }
            }
            return;
          }
          if (msg.type === 'card_data') {
            requestedCardsRef.current.delete(msg.cardId);
            if (cardUrlsRef.current[msg.cardId]) return;
            const blob = new Blob([msg.buffer], { type: msg.mime || 'image/jpeg' });
            const url = URL.createObjectURL(blob);
            cardUrlsRef.current = { ...cardUrlsRef.current, [msg.cardId]: url };
            setCardUrls((prev) => ({ ...prev, [msg.cardId]: url }));
            return;
          }
          if (msg.type === 'error') {
            showToast(msg.message);
            return;
          }
          if (msg.type === 'kicked') {
            showToast(msg.message);
            controller.destroy();
            clientPeerRef.current = null;
            revokeAllUrls();
            setClientState(null);
            setRole('none');
            setStatus('idle');
          }
        },
      });

      clientPeerRef.current = controller;
      setRole('client');
      controller.start();
    },
    [joinCode, playerName, revokeAllUrls, selfId, showToast],
  );

  const handleLoadPack = useCallback(
    async (loader: () => Promise<{ pack: StoredPack; skippedDuplicates: number }>) => {
      setPackError(null);
      setStartError(null);
      setLoadingProgress({ done: 0, total: 1 });
      try {
        const { pack: nextPack, skippedDuplicates } = await loader();
        await savePackToDb(nextPack);
        setPack(nextPack);
        setLocalPackUrls(nextPack.items);
        hostPeerRef.current?.setCards(nextPack.items);
        applyHostUpdate((prev) =>
          setPackCards(
            prev,
            nextPack.items.map((c) => c.id),
          ),
        );
        if (skippedDuplicates > 0) {
          showToast(`Загружено ${nextPack.items.length} мемов (убрали дублей: ${skippedDuplicates})`);
        } else {
          showToast(`Загружено ${nextPack.items.length} мемов`);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось прочитать пак.';
        setPackError(message);
      } finally {
        setLoadingProgress(null);
      }
    },
    [applyHostUpdate, setLocalPackUrls, showToast],
  );

  const handleUploadZip = useCallback(
    (file: File) => {
      void handleLoadPack(() =>
        loadPackFromZip(file, (done, total) => setLoadingProgress({ done, total })),
      );
    },
    [handleLoadPack],
  );

  const handleUploadImages = useCallback(
    (files: FileList) => {
      void handleLoadPack(() =>
        loadPackFromFiles(files, (done, total) => setLoadingProgress({ done, total })),
      );
    },
    [handleLoadPack],
  );

  const handleClearPack = useCallback(async () => {
    await clearPackFromDb();
    setPack(null);
    revokeAllUrls();
    hostPeerRef.current?.setCards([]);
    applyHostUpdate((prev) => setPackCards(prev, []));
  }, [applyHostUpdate, revokeAllUrls]);

  const handleHostNameChange = useCallback(
    (name: string) => {
      setPlayerName(name);
      savePlayerName(name);
      applyHostUpdate((prev) => renamePlayer(prev, selfId, name));
    },
    [applyHostUpdate, selfId],
  );

  const handleModeChange = useCallback(
    (mode: GameMode) => {
      setStartError(null);
      applyHostUpdate((prev) => setRoomMode(prev, mode));
    },
    [applyHostUpdate],
  );

  const handleMovePlayer = useCallback(
    (playerId: string, delta: -1 | 1) => {
      applyHostUpdate((prev) => movePlayer(prev, playerId, delta));
    },
    [applyHostUpdate],
  );

  const handleKickPlayer = useCallback(
    (playerId: string) => {
      hostPeerRef.current?.kickPlayer(playerId);
      applyHostUpdate((prev) => removePlayer(prev, playerId));
    },
    [applyHostUpdate],
  );

  const handleCopyLink = useCallback(async () => {
    if (!hostRoom) return;
    const url = buildJoinUrl(hostRoom.code);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Ссылка скопирована');
    } catch {
      showToast(`Код: ${hostRoom.code}`);
    }
  }, [hostRoom, showToast]);

  const handleShareLink = useCallback(async () => {
    if (!hostRoom) return;
    const url = buildJoinUrl(hostRoom.code);
    if (navigator.share) {
      try {
        await navigator.share({ title: `МЕМЫ — комната ${hostRoom.code}`, url });
        return;
      } catch {
        // user cancelled share sheet or browser denied -> fallback to copy
      }
    }
    await handleCopyLink();
  }, [handleCopyLink, hostRoom]);

  const handleStartGame = useCallback(() => {
    const room = hostRoomRef.current;
    if (!room) return;
    setStartError(null);
    const res = startGame(room);
    if (res.error) {
      setStartError(res.error);
      return;
    }
    hostRoomRef.current = res.state;
    setHostRoom(res.state);
    broadcastRoom(res.state);
  }, [broadcastRoom]);

  const playCard = useCallback(
    (cardId: string) => {
      if (role === 'host') {
        const room = hostRoomRef.current;
        if (!room) return;
        const res = discardCard(room, selfId, cardId);
        if (res.error) {
          showToast(res.error);
          return;
        }
        hostRoomRef.current = res.state;
        setHostRoom(res.state);
        saveHostSession(res.state);
        if (hostPeerRef.current) {
          for (const p of res.state.players) {
            if (p.isHost) continue;
            hostPeerRef.current.sendToPlayer(p.id, {
              type: 'state',
              state: projectForPlayer(res.state, p.id),
            });
            void hostPeerRef.current.sendCardToPlayer(p.id, cardId);
          }
        }
        if (res.state.lastToast && res.state.lastToast.id > lastSeenToastIdRef.current) {
          lastSeenToastIdRef.current = res.state.lastToast.id;
          showToast(res.state.lastToast.text);
        }
        return;
      }

      if (role === 'client') {
        clientPeerRef.current?.send({ type: 'discard', cardId });
      }
    },
    [role, selfId, showToast],
  );

  const handleDiscardSelected = useCallback(() => {
    const cardId = selectedCardId;
    if (!cardId) return;
    setSelectedCardId(null);
    playCard(cardId);
  }, [playCard, selectedCardId]);

  const handleVoteCard = useCallback(
    (entry: TableCard) => {
      try {
        navigator.vibrate?.(12);
      } catch {
        // ignore unsupported vibration API
      }

      if (role === 'host') {
        const room = hostRoomRef.current;
        if (!room) return;
        const res = castVote(room, selfId, entry.id);
        if (res.error) {
          showToast(res.error);
          return;
        }
        hostRoomRef.current = res.state;
        setHostRoom(res.state);
        saveHostSession(res.state);
        if (hostPeerRef.current) {
          for (const p of res.state.players) {
            if (p.isHost) continue;
            hostPeerRef.current.sendToPlayer(p.id, {
              type: 'state',
              state: projectForPlayer(res.state, p.id),
            });
          }
        }
        return;
      }
      if (role === 'client') {
        clientPeerRef.current?.send({ type: 'vote', tableCardId: entry.id });
      }
    },
    [role, selfId, showToast],
  );

  const handleClearTable = useCallback(() => {
    setPreviewTableCard(null);
    if (role === 'host') {
      const room = hostRoomRef.current;
      if (!room) return;
      const next = clearTable(room);
      hostRoomRef.current = next;
      setHostRoom(next);
      saveHostSession(next);
      if (hostPeerRef.current) {
        for (const p of next.players) {
          if (p.isHost) continue;
          hostPeerRef.current.sendToPlayer(p.id, {
            type: 'state',
            state: projectForPlayer(next, p.id),
          });
        }
      }
      return;
    }
    if (role === 'client') {
      clientPeerRef.current?.send({ type: 'clear_table' });
    }
  }, [role]);

  const handleNextSituation = useCallback(() => {
    if (role === 'host') {
      const room = hostRoomRef.current;
      if (!room) return;
      const res = advanceTurn(room, selfId);
      if (res.error) {
        showToast(res.error);
        return;
      }
      hostRoomRef.current = res.state;
      setHostRoom(res.state);
      saveHostSession(res.state);
      if (hostPeerRef.current) {
        for (const p of res.state.players) {
          if (p.isHost) continue;
          hostPeerRef.current.sendToPlayer(p.id, {
            type: 'state',
            state: projectForPlayer(res.state, p.id),
          });
        }
      }
      if (res.state.lastToast && res.state.lastToast.id > lastSeenToastIdRef.current) {
        lastSeenToastIdRef.current = res.state.lastToast.id;
        showToast(res.state.lastToast.text);
      }
      return;
    }
    if (role === 'client') {
      clientPeerRef.current?.send({ type: 'next_situation' });
    }
  }, [role, selfId, showToast]);

  const leaveCompletely = useCallback(() => {
    setConfirmLeave(false);
    setSelectedCardId(null);
    setPreviewTableCard(null);
    if (role === 'host') {
      hostPeerRef.current?.destroy();
      hostPeerRef.current = null;
      clearHostSession();
      hostRoomRef.current = null;
      setHostRoom(null);
    } else if (role === 'client') {
      clientPeerRef.current?.destroy();
      clientPeerRef.current = null;
      setClientState(null);
    }
    revokeAllUrls();
    setRole('none');
    setStatus('idle');
    setStatusDetail(undefined);
    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }
  }, [revokeAllUrls, role]);

  const activeGameView: ClientGameState | null = useMemo(() => {
    if (role === 'host' && hostRoom && hostRoom.phase === 'playing') {
      return projectForPlayer(hostRoom, selfId);
    }
    if (role === 'client' && clientState && clientState.phase === 'playing') {
      return clientState;
    }
    return null;
  }, [clientState, hostRoom, role, selfId]);

  const selectedCardStillValid =
    selectedCardId !== null && activeGameView?.handIds.includes(selectedCardId);

  const votingOpen = Boolean(
    activeGameView &&
      activeGameView.players.length > 0 &&
      activeGameView.table.length >= activeGameView.players.length,
  );
  const previewCardStillOnTable =
    previewTableCard && activeGameView?.table.some((t) => t.id === previewTableCard.id)
      ? previewTableCard
      : null;

  return (
    <div className="app-shell">
      {role === 'none' && (
        <main className="screen screen--home">
          <div className="brand">
            <h1 className="brand__title">МЕМЫ</h1>
            <p className="brand__subtitle">Телефон вместо картонной колоды</p>
          </div>

          {!showJoinForm ? (
            <div className="field" style={{ gap: 10 }}>
              <button type="button" className="btn btn--primary btn--full" onClick={handleCreateLobby}>
                <Play size={17} />
                Создать лобби
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--full"
                onClick={() => {
                  setHomeError(null);
                  setShowJoinForm(true);
                }}
              >
                <Users size={17} />
                Войти по коду
              </button>
            </div>
          ) : (
            <form className="card-panel" onSubmit={handleJoinRoom}>
              <div className="row row--between">
                <span className="section-label">Вход в комнату</span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => {
                    setHomeError(null);
                    setShowJoinForm(false);
                  }}
                >
                  <ArrowLeft size={15} />
                  Назад
                </button>
              </div>
              <div className="field">
                <label className="hint" htmlFor="join-code">
                  Код комнаты
                </label>
                <input
                  id="join-code"
                  className="input input--code"
                  value={joinCode}
                  placeholder="ABCD"
                  maxLength={4}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                />
              </div>
              <div className="field">
                <label className="hint" htmlFor="join-name">
                  Твоё имя
                </label>
                <input
                  id="join-name"
                  className="input"
                  value={playerName}
                  placeholder="Как тебя зовут"
                  maxLength={20}
                  onChange={(e) => setPlayerName(e.target.value)}
                />
              </div>
              {homeError && <div className="error-banner">{homeError}</div>}
              <button type="submit" className="btn btn--primary btn--full">
                Войти
              </button>
            </form>
          )}
        </main>
      )}

      {role === 'host' && hostRoom && hostRoom.phase === 'lobby' && (
        <HostLobby
          code={hostRoom.code}
          joinUrl={buildJoinUrl(hostRoom.code)}
          mode={hostRoom.mode}
          players={hostRoom.players.map((p) => ({
            id: p.id,
            name: p.name,
            connected: p.connected,
            isHost: p.isHost,
          }))}
          packName={pack?.name ?? null}
          packCount={pack?.items.length ?? 0}
          loadingProgress={loadingProgress}
          packError={packError}
          status={status}
          statusDetail={statusDetail}
          startError={startError}
          hostName={playerName}
          onHostNameChange={handleHostNameChange}
          onModeChange={handleModeChange}
          onUploadZip={handleUploadZip}
          onUploadImages={handleUploadImages}
          onClearPack={() => void handleClearPack()}
          onMovePlayer={handleMovePlayer}
          onKickPlayer={handleKickPlayer}
          onCopyLink={() => void handleCopyLink()}
          onShareLink={() => void handleShareLink()}
          onStartGame={handleStartGame}
          onLeave={leaveCompletely}
        />
      )}

      {role === 'client' && (!clientState || clientState.phase === 'lobby') && (
        <div className="screen">
          <div className="row row--between">
            <button type="button" className="btn btn--ghost" onClick={leaveCompletely}>
              <ArrowLeft size={18} />
              Выйти
            </button>
            <div className="pill">
              <span
                className={`status-dot ${
                  status === 'ready'
                    ? 'status-dot--ok'
                    : status === 'connecting' || status === 'reconnecting'
                      ? 'status-dot--warn'
                      : ''
                }`}
              />
              {clientState?.code ?? normalizeRoomCode(joinCode)}
            </div>
          </div>

          <section className="card-panel">
            <span className="section-label">
              {status === 'error' ? 'Не удалось подключиться' : 'Ждём старта'}
            </span>
            {status === 'error' && statusDetail ? (
              <>
                <div className="error-banner">{statusDetail}</div>
                <button
                  type="button"
                  className="btn btn--secondary btn--full"
                  onClick={leaveCompletely}
                >
                  Попробовать снова
                </button>
              </>
            ) : (
              <>
                <p className="hint">
                  {statusDetail ||
                    (clientState
                      ? `Режим: ${
                          clientState.mode === 'physical'
                            ? 'физические карты'
                            : 'задания в приложении'
                        }. Хост вот-вот запустит.`
                      : 'Соединяемся с хостом...')}
                </p>
                {clientState && (
                  <div className="player-list">
                    {clientState.players.map((p, idx) => (
                      <div className="player-row" key={p.id}>
                        <span className="player-idx">{idx + 1}</span>
                        <span className={`status-dot ${p.connected ? 'status-dot--ok' : ''}`} />
                        <span className="player-name">{p.name}</span>
                        {p.id === selfId && <span className="player-badge">ты</span>}
                        {p.isHost && <span className="player-badge">хост</span>}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {activeGameView && (
        <HandView
          game={activeGameView}
          cardUrls={cardUrls}
          isHost={role === 'host'}
          status={status}
          onOpenCard={(cardId) => setSelectedCardId(cardId)}
          onPlayCard={playCard}
          onOpenTableCard={(entry) => setPreviewTableCard(entry)}
          onVoteCard={handleVoteCard}
          onClearTable={handleClearTable}
          onNextSituation={handleNextSituation}
          onLeaveRequest={() => setConfirmLeave(true)}
        />
      )}

      {selectedCardStillValid && selectedCardId && (
        <FullscreenCard
          imageUrl={cardUrls[selectedCardId] ?? null}
          canPlay={!activeGameView?.table.some((t) => t.playerId === selfId)}
          onBack={() => setSelectedCardId(null)}
          onPlay={handleDiscardSelected}
        />
      )}

      {previewCardStillOnTable && activeGameView && (
        <FullscreenCard
          imageUrl={cardUrls[previewCardStillOnTable.cardId] ?? null}
          authorName={previewCardStillOnTable.playerName}
          voteInfo={
            votingOpen
              ? {
                  count: Object.values(activeGameView.votes).filter(
                    (id) => id === previewCardStillOnTable.id,
                  ).length,
                  isMyVote: activeGameView.votes[selfId] === previewCardStillOnTable.id,
                  canVote:
                    activeGameView.players.length === 1 ||
                    previewCardStillOnTable.playerId !== selfId,
                  onVote: () => handleVoteCard(previewCardStillOnTable),
                }
              : undefined
          }
          onBack={() => setPreviewTableCard(null)}
        />
      )}

      {confirmLeave && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <h2 className="modal__title">
              {role === 'host' ? 'Закрыть комнату?' : 'Выйти из игры?'}
            </h2>
            <p className="hint">
              {role === 'host'
                ? 'У всех игроков связь оборвётся, потому что колода держится на твоём устройстве.'
                : 'Можно будет вернуться по тому же коду и получить свою руку обратно.'}
            </p>
            <div className="row">
              <button
                type="button"
                className="btn btn--secondary btn--full"
                onClick={() => setConfirmLeave(false)}
              >
                Остаться
              </button>
              <button type="button" className="btn btn--danger btn--full" onClick={leaveCompletely}>
                Выйти
              </button>
            </div>
          </div>
        </div>
      )}

      {toastText && <div className="toast">{toastText}</div>}
    </div>
  );
}
