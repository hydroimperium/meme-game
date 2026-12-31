import Peer, { type DataConnection } from 'peerjs';
import type { ClientMessage, HostMessage } from './protocol.ts';
import type { StoredCard } from './storage.ts';
import { prepareCardTransfer } from './pack.ts';

const PEER_PREFIX = 'memeparty-v1-';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function hostPeerId(code: string): string {
  return `${PEER_PREFIX}${code.toUpperCase()}-host`;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'ready' | 'reconnecting' | 'error';

export class HostPeerController {
  private peer: Peer | null = null;
  private conns = new Map<string, DataConnection>();
  private connToPlayer = new Map<DataConnection, string>();
  private cardCache = new Map<string, Promise<{ mime: string; buffer: ArrayBuffer }>>();
  private cardsById = new Map<string, StoredCard>();
  private destroyed = false;

  constructor(
    private readonly code: string,
    private readonly callbacks: {
      onReady: () => void;
      onStatusChange: (status: ConnectionStatus, detail?: string) => void;
      onClientMessage: (playerId: string | null, msg: ClientMessage, conn: DataConnection) => void;
      onClientDisconnect: (playerId: string) => void;
      onIdTaken: () => void;
    },
  ) {}

  setCards(cards: StoredCard[]) {
    this.cardsById.clear();
    this.cardCache.clear();
    for (const card of cards) {
      this.cardsById.set(card.id, card);
    }
  }

  start() {
    this.destroyed = false;
    this.callbacks.onStatusChange('connecting');

    const peer = new Peer(hostPeerId(this.code), {
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      this.callbacks.onStatusChange('ready');
      this.callbacks.onReady();
    });

    peer.on('connection', (conn) => {
      this.setupConnection(conn);
    });

    peer.on('disconnected', () => {
      if (this.destroyed) return;
      this.callbacks.onStatusChange('reconnecting', 'Переподключаем сигналинг...');
      try {
        peer.reconnect();
      } catch {
        // retry handled by peerjs or visibility listener
      }
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      const type = (err as { type?: string }).type ?? '';
      if (type === 'unavailable-id') {
        this.callbacks.onIdTaken();
        return;
      }
      if (type === 'network' || type === 'server-error' || type === 'socket-error') {
        this.callbacks.onStatusChange('reconnecting', 'Пропала связь с сервером комнат...');
        return;
      }
      this.callbacks.onStatusChange('error', 'Ошибка сети комнаты.');
    });

    window.addEventListener('visibilitychange', this.handleVisibility);
  }

  private handleVisibility = () => {
    if (document.visibilityState === 'visible' && this.peer && this.peer.disconnected && !this.destroyed) {
      try {
        this.peer.reconnect();
      } catch {
        // ignore
      }
    }
  };

  private setupConnection(conn: DataConnection) {
    conn.on('data', (raw) => {
      const msg = raw as ClientMessage;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

      if (msg.type === 'ping') {
        this.sendToConn(conn, { type: 'pong' });
        return;
      }

      if (msg.type === 'hello') {
        const previous = this.conns.get(msg.playerId);
        if (previous && previous !== conn) {
          this.connToPlayer.delete(previous);
          try {
            previous.close();
          } catch {
            // ignore
          }
        }
        this.conns.set(msg.playerId, conn);
        this.connToPlayer.set(conn, msg.playerId);
      }

      const playerId = this.connToPlayer.get(conn) ?? null;
      this.callbacks.onClientMessage(playerId, msg, conn);
    });

    const handleClose = () => {
      const playerId = this.connToPlayer.get(conn);
      if (!playerId) return;
      this.connToPlayer.delete(conn);
      if (this.conns.get(playerId) === conn) {
        this.conns.delete(playerId);
        this.callbacks.onClientDisconnect(playerId);
      }
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  }

  sendToConn(conn: DataConnection, msg: HostMessage) {
    if (!conn.open) return;
    try {
      conn.send(msg);
    } catch {
      // ignore send errors on closing channel
    }
  }

  sendToPlayer(playerId: string, msg: HostMessage) {
    const conn = this.conns.get(playerId);
    if (conn) this.sendToConn(conn, msg);
  }

  kickPlayer(playerId: string, message = 'Хост удалил тебя из комнаты.') {
    const conn = this.conns.get(playerId);
    if (!conn) return;
    this.sendToConn(conn, { type: 'kicked', message });
    this.connToPlayer.delete(conn);
    this.conns.delete(playerId);
    setTimeout(() => {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }, 100);
  }

  async sendCardToPlayer(playerId: string, cardId: string) {
    const conn = this.conns.get(playerId);
    if (!conn || !conn.open) return;
    const card = this.cardsById.get(cardId);
    if (!card) return;

    let cached = this.cardCache.get(cardId);
    if (!cached) {
      cached = prepareCardTransfer(card);
      this.cardCache.set(cardId, cached);
    }

    try {
      const { mime, buffer } = await cached;
      // Transfer a slice copy so PeerJS never detaches our cached buffer.
      const clone = buffer.slice(0);
      this.sendToPlayer(playerId, {
        type: 'card_data',
        cardId,
        mime,
        buffer: clone,
      });
    } catch {
      this.cardCache.delete(cardId);
    }
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('visibilitychange', this.handleVisibility);
    for (const conn of this.conns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.conns.clear();
    this.connToPlayer.clear();
    this.cardCache.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
  }
}

export class ClientPeerController {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private destroyed = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private attempt = 0;
  private hasConnectedOnce = false;

  constructor(
    private readonly code: string,
    private readonly playerId: string,
    private readonly playerName: string,
    private readonly callbacks: {
      onStatusChange: (status: ConnectionStatus, detail?: string) => void;
      onHostMessage: (msg: HostMessage) => void;
    },
  ) {}

  start() {
    this.destroyed = false;
    this.callbacks.onStatusChange('connecting', 'Подключаемся к комнате...');
    this.initPeer();
    window.addEventListener('visibilitychange', this.handleVisibility);
  }

  private initPeer() {
    if (this.destroyed) return;
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
    }

    const peer = new Peer({
      debug: 0,
      config: { iceServers: ICE_SERVERS },
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      this.connectToHost();
    });

    peer.on('disconnected', () => {
      if (this.destroyed) return;
      this.scheduleReconnect('Связь прервалась, переподключаемся...');
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      const type = (err as { type?: string }).type ?? '';
      if (type === 'peer-unavailable') {
        if (this.hasConnectedOnce) {
          this.scheduleReconnect('Ждём возвращения хоста...');
        } else {
          this.callbacks.onStatusChange(
            'error',
            `Комната ${this.code} не найдена. Проверь код или пусть хост откроет вкладку.`,
          );
        }
        return;
      }
      this.scheduleReconnect('Проблема с сетью, пробуем снова...');
    });
  }

  private connectToHost() {
    if (this.destroyed || !this.peer) return;
    if (this.peer.disconnected) {
      try {
        this.peer.reconnect();
      } catch {
        this.scheduleReconnect('Переподключаемся...');
        return;
      }
    }

    const conn = this.peer.connect(hostPeerId(this.code), {
      reliable: true,
      serialization: 'binary',
    });
    this.conn = conn;

    const openTimeout = window.setTimeout(() => {
      if (!conn.open && !this.destroyed) {
        try {
          conn.close();
        } catch {
          // ignore
        }
        this.scheduleReconnect('Хост не отвечает, пробуем ещё раз...');
      }
    }, 9000);

    conn.on('open', () => {
      window.clearTimeout(openTimeout);
      if (this.destroyed) return;
      this.attempt = 0;
      this.hasConnectedOnce = true;
      this.callbacks.onStatusChange('ready');
      this.send({ type: 'hello', playerId: this.playerId, name: this.playerName });
      this.startPing();
    });

    conn.on('data', (raw) => {
      const msg = raw as HostMessage;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;
      if (msg.type === 'pong') return;
      if (msg.type === 'kicked') {
        this.destroyed = true;
      }
      this.callbacks.onHostMessage(msg);
    });

    const handleClose = () => {
      window.clearTimeout(openTimeout);
      this.stopPing();
      if (this.destroyed) return;
      this.scheduleReconnect('Связь с хостом оборвалась, переподключаемся...');
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  }

  private handleVisibility = () => {
    if (this.destroyed || document.visibilityState !== 'visible') return;
    if (!this.conn || !this.conn.open) {
      this.attempt = 0;
      this.clearReconnectTimer();
      this.callbacks.onStatusChange('reconnecting', 'Возвращаем связь...');
      if (!this.peer || this.peer.destroyed) {
        this.initPeer();
      } else {
        this.connectToHost();
      }
    }
  };

  private scheduleReconnect(detail: string) {
    if (this.destroyed) return;
    this.stopPing();
    this.clearReconnectTimer();
    this.callbacks.onStatusChange('reconnecting', detail);
    const delay = Math.min(5000, 1000 * Math.pow(1.6, this.attempt++));
    this.reconnectTimer = window.setTimeout(() => {
      if (this.destroyed) return;
      if (!this.peer || this.peer.destroyed) {
        this.initPeer();
      } else {
        this.connectToHost();
      }
    }, delay);
  }

  private startPing() {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping' });
    }, 10000);
  }

  private stopPing() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  send(msg: ClientMessage) {
    if (!this.conn || !this.conn.open) return;
    try {
      this.conn.send(msg);
    } catch {
      // ignore
    }
  }

  destroy() {
    this.destroyed = true;
    this.stopPing();
    this.clearReconnectTimer();
    window.removeEventListener('visibilitychange', this.handleVisibility);
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
  }
}
