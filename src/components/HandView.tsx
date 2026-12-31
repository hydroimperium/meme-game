import { useState } from 'react';
import { ChevronRight, LogOut, Maximize2, X } from 'lucide-react';
import type { ClientGameState, TableCard } from '../lib/protocol.ts';
import type { ConnectionStatus } from '../lib/p2p.ts';
import { TableArena } from './TableArena.tsx';
import { HearthstoneHand } from './HearthstoneHand.tsx';

interface HandViewProps {
  game: ClientGameState;
  cardUrls: Record<string, string>;
  isHost: boolean;
  status: ConnectionStatus;
  onOpenCard: (cardId: string) => void;
  onPlayCard: (cardId: string) => void;
  onOpenTableCard: (entry: TableCard) => void;
  onVoteCard: (entry: TableCard) => void;
  onClearTable: () => void;
  onNextSituation: () => void;
  onLeaveRequest: () => void;
}

export function HandView({
  game,
  cardUrls,
  isHost,
  status,
  onOpenCard,
  onPlayCard,
  onOpenTableCard,
  onVoteCard,
  onClearTable,
  onNextSituation,
  onLeaveRequest,
}: HandViewProps) {
  const [expandSituation, setExpandSituation] = useState(false);

  const isReader = game.mode === 'app' && game.readerId === game.selfId && !!game.situationText;
  const canPlay = !game.table.some((t) => t.playerId === game.selfId);

  return (
    <>
      <div className="game-shell">
        <header className="topbar">
          <div className="topbar__left">
            <div className="pill">
              <span
                className={`status-dot ${
                  status === 'ready'
                    ? 'status-dot--ok'
                    : status === 'reconnecting' || status === 'connecting'
                      ? 'status-dot--warn'
                      : ''
                }`}
              />
              {game.code}
            </div>
            <div className="pill pill--muted">Колода: {game.deckCount}</div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Выйти из игры"
            onClick={onLeaveRequest}
          >
            <LogOut size={18} />
          </button>
        </header>

        {game.mode === 'app' && isReader && (
          <section
            key={game.situationText}
            className="situation-box situation-box--compact"
            aria-label="Твоя карточка ситуации"
          >
            <div className="situation-box__head">
              <span className="section-label">Читаешь ты</span>
              <div className="row" style={{ gap: 4 }}>
                <button
                  type="button"
                  className="btn btn--secondary btn--xs"
                  onClick={onNextSituation}
                >
                  Далее
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--sm"
                  aria-label="Развернуть ситуацию"
                  onClick={() => setExpandSituation(true)}
                >
                  <Maximize2 size={14} />
                </button>
              </div>
            </div>
            <p className="situation-box__text situation-box__text--compact">{game.situationText}</p>
          </section>
        )}

        {game.mode === 'app' && !isReader && game.readerName && (
          <div className="reader-strip">
            <span>
              Читает: <strong>{game.readerName}</strong>
            </span>
            {isHost && (
              <button type="button" className="link-btn" onClick={onNextSituation}>
                Скип
              </button>
            )}
          </div>
        )}

        <TableArena
          mode={game.mode}
          selfId={game.selfId}
          playerCount={game.players.length}
          table={game.table}
          votes={game.votes}
          cardUrls={cardUrls}
          onOpenTableCard={onOpenTableCard}
          onVoteCard={onVoteCard}
          onClearTable={onClearTable}
        />

        <HearthstoneHand
          handIds={game.handIds}
          cardUrls={cardUrls}
          canPlay={canPlay}
          onOpenCard={onOpenCard}
          onPlayCard={onPlayCard}
        />
      </div>

      {expandSituation && game.situationText && (
        <div
          className="fullscreen-situation"
          role="dialog"
          aria-modal="true"
          aria-label="Ситуация на весь экран"
        >
          <div className="row row--between">
            <span className="section-label">Читаешь вслух</span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Закрыть"
              onClick={() => setExpandSituation(false)}
            >
              <X size={22} />
            </button>
          </div>
          <p className="fullscreen-situation__text">{game.situationText}</p>
          <div className="row">
            <button
              type="button"
              className="btn btn--secondary btn--full"
              onClick={() => setExpandSituation(false)}
            >
              К столу
            </button>
            <button
              type="button"
              className="btn btn--primary btn--full"
              onClick={() => {
                setExpandSituation(false);
                onNextSituation();
              }}
            >
              Передать ход
            </button>
          </div>
        </div>
      )}
    </>
  );
}
