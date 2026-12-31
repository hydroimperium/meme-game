import { useState } from 'react';
import { ChevronRight, LogOut, Maximize2, X } from 'lucide-react';
import type { ClientGameState } from '../lib/protocol.ts';
import type { ConnectionStatus } from '../lib/p2p.ts';

interface HandViewProps {
  game: ClientGameState;
  cardUrls: Record<string, string>;
  isHost: boolean;
  status: ConnectionStatus;
  onOpenCard: (cardId: string) => void;
  onNextSituation: () => void;
  onLeaveRequest: () => void;
}

export function HandView({
  game,
  cardUrls,
  isHost,
  status,
  onOpenCard,
  onNextSituation,
  onLeaveRequest,
}: HandViewProps) {
  const [expandSituation, setExpandSituation] = useState(false);

  const isReader = game.mode === 'app' && game.readerId === game.selfId && !!game.situationText;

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
          <section className="situation-box" aria-label="Твоя карточка ситуации">
            <div className="situation-box__head">
              <span className="section-label">Твой ход читать (и тоже кидаешь мем)</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Развернуть ситуацию"
                onClick={() => setExpandSituation(true)}
              >
                <Maximize2 size={16} />
              </button>
            </div>
            <p className="situation-box__text">{game.situationText}</p>
            <div className="situation-box__actions">
              <button
                type="button"
                className="btn btn--secondary btn--sm btn--full"
                onClick={onNextSituation}
              >
                Передать ход
                <ChevronRight size={15} />
              </button>
            </div>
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

        <main className="hand-grid" aria-label="Твоя рука мемов">
          {game.handIds.map((cardId) => {
            const url = cardUrls[cardId];
            return (
              <button
                key={cardId}
                type="button"
                className="meme-tile"
                onClick={() => onOpenCard(cardId)}
                aria-label="Открыть мем на весь экран"
              >
                {url ? (
                  <img src={url} alt="" className="meme-tile__img" draggable={false} />
                ) : (
                  <div className="meme-tile__skeleton" />
                )}
              </button>
            );
          })}
        </main>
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
              К руке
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
