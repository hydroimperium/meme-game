import { useRef } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  FileArchive,
  Images,
  Play,
  Share2,
  X,
} from 'lucide-react';
import type { GameMode, PlayerPublic } from '../lib/protocol.ts';
import type { ConnectionStatus } from '../lib/p2p.ts';
import { minCardsRequired } from '../lib/gameState.ts';
import { QrCode } from './QrCode.tsx';

interface HostLobbyProps {
  code: string;
  joinUrl: string;
  mode: GameMode;
  players: PlayerPublic[];
  packName: string | null;
  packCount: number;
  loadingProgress: { done: number; total: number } | null;
  packError: string | null;
  status: ConnectionStatus;
  statusDetail?: string;
  startError: string | null;
  hostName: string;
  onHostNameChange: (name: string) => void;
  onModeChange: (mode: GameMode) => void;
  onUploadZip: (file: File) => void;
  onUploadImages: (files: FileList) => void;
  onClearPack: () => void;
  onMovePlayer: (playerId: string, delta: -1 | 1) => void;
  onKickPlayer: (playerId: string) => void;
  onCopyLink: () => void;
  onShareLink: () => void;
  onStartGame: () => void;
  onLeave: () => void;
}

export function HostLobby(props: HostLobbyProps) {
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  const requiredCards = minCardsRequired(props.players.length);
  const hasEnoughCards = props.packCount >= requiredCards;
  const canStart = hasEnoughCards && props.loadingProgress === null;

  return (
    <div className="screen">
      <div className="row row--between">
        <button type="button" className="btn btn--ghost" onClick={props.onLeave}>
          <ArrowLeft size={18} />
          Выйти
        </button>
        <div className="pill">
          <span
            className={`status-dot ${
              props.status === 'ready'
                ? 'status-dot--ok'
                : props.status === 'connecting' || props.status === 'reconnecting'
                  ? 'status-dot--warn'
                  : ''
            }`}
          />
          {props.status === 'ready'
            ? 'Лобби открыто'
            : props.statusDetail || 'Подключаемся...'}
        </div>
      </div>

      <section className="card-panel">
        <span className="section-label">Вход в комнату</span>
        <div className="room-hero">
          <QrCode value={props.joinUrl} />
          <div className="room-code-block">
            <div className="room-code">{props.code}</div>
            <div className="row row--wrap">
              <button type="button" className="btn btn--secondary btn--sm" onClick={props.onCopyLink}>
                <Copy size={14} />
                Ссылка
              </button>
              <button type="button" className="btn btn--secondary btn--sm" onClick={props.onShareLink}>
                <Share2 size={14} />
                Поделиться
              </button>
            </div>
            <p className="hint">Не сворачивай вкладку хоста — экран удерживается включённым.</p>
          </div>
        </div>
      </section>

      <section className="card-panel">
        <span className="section-label">Твоё имя</span>
        <input
          className="input"
          value={props.hostName}
          maxLength={20}
          placeholder="Как тебя зовут"
          onChange={(e) => props.onHostNameChange(e.target.value)}
        />
      </section>

      <section className="card-panel">
        <span className="section-label">Режим заданий</span>
        <div className="segmented" role="radiogroup" aria-label="Режим заданий">
          <button
            type="button"
            className={`segmented__btn ${props.mode === 'physical' ? 'segmented__btn--active' : ''}`}
            onClick={() => props.onModeChange('physical')}
          >
            Физические карты
          </button>
          <button
            type="button"
            className={`segmented__btn ${props.mode === 'app' ? 'segmented__btn--active' : ''}`}
            onClick={() => props.onModeChange('app')}
          >
            Задания в приложении
          </button>
        </div>
        <p className="hint">
          {props.mode === 'physical'
            ? 'В приложении только мемы и общая колода. Ситуации читаете со своих карточек.'
            : 'Ситуацию по кругу видит только читающий; мем он кладёт наравне со всеми.'}
        </p>
      </section>

      <section className="card-panel">
        <div className="row row--between">
          <span className="section-label">Пак мемов</span>
          {props.packCount > 0 && (
            <button type="button" className="link-btn" onClick={props.onClearPack}>
              Очистить
            </button>
          )}
        </div>

        {props.packCount > 0 ? (
          <div className="pack-meta">
            <div style={{ minWidth: 0 }}>
              <div className="pack-title">{props.packName || 'Загруженный пак'}</div>
              <p className="hint">
                {props.packCount} мемов • хватит до {Math.floor(props.packCount / 6)} игроков
              </p>
            </div>
          </div>
        ) : (
          <p className="hint">
            Загрузи ZIP-архив или выбери картинки. На сервер ничего не улетает — пак остаётся у тебя
            и раздаётся игрокам по 6 штук.
          </p>
        )}

        {props.loadingProgress && (
          <div className="field">
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{
                  width: `${Math.round(
                    (props.loadingProgress.done / Math.max(1, props.loadingProgress.total)) * 100,
                  )}%`,
                }}
              />
            </div>
            <p className="hint">
              Разбираем пак: {props.loadingProgress.done} / {props.loadingProgress.total}
            </p>
          </div>
        )}

        {props.packError && <div className="error-banner">{props.packError}</div>}

        <input
          ref={zipInputRef}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          className="visually-hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) props.onUploadZip(file);
            e.target.value = '';
          }}
        />
        <input
          ref={imgInputRef}
          type="file"
          accept="image/*"
          multiple
          className="visually-hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              props.onUploadImages(e.target.files);
            }
            e.target.value = '';
          }}
        />

        <div className="row">
          <button
            type="button"
            className="btn btn--secondary btn--full"
            disabled={props.loadingProgress !== null}
            onClick={() => zipInputRef.current?.click()}
          >
            <FileArchive size={16} />
            {props.packCount > 0 ? 'Другой ZIP' : 'Загрузить ZIP'}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--full"
            disabled={props.loadingProgress !== null}
            onClick={() => imgInputRef.current?.click()}
          >
            <Images size={16} />
            Картинки
          </button>
        </div>
      </section>

      <section className="card-panel">
        <div className="row row--between">
          <span className="section-label">Игроки и порядок ходов ({props.players.length})</span>
        </div>
        <div className="player-list">
          {props.players.map((p, idx) => (
            <div className="player-row" key={p.id}>
              <span className="player-idx">{idx + 1}</span>
              <span className={`status-dot ${p.connected ? 'status-dot--ok' : ''}`} />
              <span className="player-name">{p.name}</span>
              {p.isHost && <span className="player-badge">хост</span>}
              <button
                type="button"
                className="icon-btn"
                aria-label="Поднять выше"
                disabled={idx === 0}
                onClick={() => props.onMovePlayer(p.id, -1)}
              >
                <ArrowUp size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Опустить ниже"
                disabled={idx === props.players.length - 1}
                onClick={() => props.onMovePlayer(p.id, 1)}
              >
                <ArrowDown size={16} />
              </button>
              {!p.isHost && (
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  aria-label="Удалить игрока"
                  onClick={() => props.onKickPlayer(p.id)}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="sticky-footer">
        {props.startError && <div className="error-banner">{props.startError}</div>}
        {props.packCount > 0 && !hasEnoughCards && (
          <p className="hint hint--warn">
            Для {props.players.length} игроков нужно минимум {requiredCards} мемов (сейчас{' '}
            {props.packCount}).
          </p>
        )}
        <button
          type="button"
          className="btn btn--primary btn--full"
          disabled={!canStart}
          onClick={props.onStartGame}
        >
          <Play size={17} />
          Начать игру
        </button>
      </div>
    </div>
  );
}
