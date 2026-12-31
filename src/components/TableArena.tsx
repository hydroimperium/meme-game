import { Check, Flame, Maximize2, RotateCcw } from 'lucide-react';
import type { GameMode, TableCard } from '../lib/protocol.ts';

interface TableArenaProps {
  mode: GameMode;
  selfId: string;
  playerCount: number;
  table: TableCard[];
  votes: Record<string, string>;
  cardUrls: Record<string, string>;
  onOpenTableCard: (entry: TableCard) => void;
  onVoteCard: (entry: TableCard) => void;
  onClearTable: () => void;
}

interface SlotStyle {
  left: string;
  top: string;
  width: string;
  maxHeight: string;
}

function getSlotLayout(count: number, index: number): SlotStyle {
  if (count === 1) {
    return { left: '50%', top: '46%', width: '58%', maxHeight: '72%' };
  }
  if (count === 2) {
    const lefts = ['30%', '70%'];
    const tops = ['46%', '48%'];
    return { left: lefts[index], top: tops[index], width: '44%', maxHeight: '64%' };
  }
  if (count === 3) {
    const coords = [
      { left: '29%', top: '28%' },
      { left: '71%', top: '30%' },
      { left: '50%', top: '66%' },
    ];
    return { ...coords[index], width: '42%', maxHeight: '39%' };
  }
  if (count === 4) {
    const coords = [
      { left: '28%', top: '26%' },
      { left: '72%', top: '28%' },
      { left: '30%', top: '67%' },
      { left: '71%', top: '65%' },
    ];
    return { ...coords[index], width: '42%', maxHeight: '39%' };
  }
  return { left: '50%', top: '50%', width: '31%', maxHeight: '34%' };
}

function getHeatClass(voteCount: number): string {
  if (voteCount >= 4) return 'table-card--heat-4';
  if (voteCount === 3) return 'table-card--heat-3';
  if (voteCount === 2) return 'table-card--heat-2';
  if (voteCount === 1) return 'table-card--heat-1';
  return '';
}

function getFlameScale(voteCount: number): number {
  return Math.min(1.85, 1 + (voteCount - 2) * 0.28);
}

export function TableArena({
  mode,
  selfId,
  playerCount,
  table,
  votes,
  cardUrls,
  onOpenTableCard,
  onVoteCard,
  onClearTable,
}: TableArenaProps) {
  const isDense = table.length > 4;
  const votingOpen = playerCount > 0 && table.length >= playerCount;
  const myVote = votes[selfId] ?? null;

  const counts = new Map<string, number>();
  for (const targetId of Object.values(votes)) {
    counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
  }
  const totalVotes = Object.keys(votes).length;

  const renderCard = (entry: TableCard, idx: number, scattered: boolean) => {
    const url = cardUrls[entry.cardId];
    const voteCount = counts.get(entry.id) ?? 0;
    const isMyVote = myVote === entry.id;
    const isOwnCard = entry.playerId === selfId;
    const slot = scattered ? getSlotLayout(table.length, idx) : null;
    const heatClass = getHeatClass(voteCount);
    const hasFire = voteCount >= 2;
    const flameScale = getFlameScale(voteCount);

    const style = (
      scattered && slot
        ? {
            left: slot.left,
            top: slot.top,
            width: slot.width,
            maxHeight: slot.maxHeight,
            zIndex: isMyVote ? 15 : voteCount > 0 ? 8 + voteCount : idx + 1,
            '--tilt': `${entry.angle}deg`,
            '--jx': `${entry.jitterX}px`,
            '--jy': `${entry.jitterY}px`,
          }
        : {
            '--tilt': `${entry.angle}deg`,
          }
    ) as unknown as React.CSSProperties;

    const handleMainTap = () => {
      if (votingOpen) {
        onVoteCard(entry);
      } else {
        onOpenTableCard(entry);
      }
    };

    return (
      <div
        key={entry.id}
        className={`table-card ${scattered ? 'table-card--scattered' : 'table-card--dense'} ${heatClass} ${
          isMyVote ? 'table-card--voted' : ''
        }`}
        style={style}
      >
        <div
          role="button"
          tabIndex={0}
          className="table-card__frame"
          onClick={handleMainTap}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleMainTap();
            }
          }}
          aria-label={
            votingOpen
              ? isOwnCard && playerCount >= 2
                ? `Твой мем (${entry.playerName})`
                : `Голосовать за мем от ${entry.playerName}`
              : `Открыть мем от ${entry.playerName}`
          }
        >
          {url ? (
            <img src={url} alt="" className="table-card__img" draggable={false} />
          ) : (
            <div className="meme-tile__skeleton" />
          )}

          {voteCount > 0 && (
            <div
              key={voteCount}
              className={`vote-badge ${hasFire ? 'vote-badge--fire' : ''} ${
                voteCount >= 4 ? 'vote-badge--blazing' : ''
              }`}
              aria-label={`Голосов: ${voteCount}`}
            >
              {hasFire && (
                <span
                  className="vote-badge__flame"
                  style={{ '--flame-scale': flameScale } as React.CSSProperties}
                >
                  <Flame size={15} fill="currentColor" strokeWidth={2} />
                </span>
              )}
              <span className="vote-badge__count">{voteCount}</span>
            </div>
          )}

          {votingOpen && (
            <button
              type="button"
              className="table-card__zoom"
              aria-label="Увеличить мем"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTableCard(entry);
              }}
            >
              <Maximize2 size={12} />
            </button>
          )}
        </div>

        <span className={`table-card__author ${isMyVote ? 'table-card__author--voted' : ''}`}>
          {isMyVote && <Check size={11} strokeWidth={3} />}
          {entry.playerName}
        </span>
      </div>
    );
  };

  return (
    <section className="table-arena" aria-label="Игровой стол">
      {table.length === 0 ? (
        <div className="table-empty">
          <span className="table-empty__dot" />
          <p className="table-empty__text">Стол пуст — кинь мем из руки</p>
        </div>
      ) : isDense ? (
        <div className="table-grid-dense">
          {table.map((entry, idx) => renderCard(entry, idx, false))}
        </div>
      ) : (
        <div className="table-scatter">
          {table.map((entry, idx) => renderCard(entry, idx, true))}
        </div>
      )}

      {table.length > 0 && (
        <div className="table-footer">
          <div className={`table-status-pill ${votingOpen ? 'table-status-pill--active' : ''}`}>
            {votingOpen
              ? `Жми на лучшую • ${totalVotes}/${playerCount}`
              : `Ждём карты • ${table.length}/${playerCount}`}
          </div>
          {mode === 'physical' && (
            <button type="button" className="table-clear-btn" onClick={onClearTable}>
              <RotateCcw size={13} />
              Новый раунд
            </button>
          )}
        </div>
      )}
    </section>
  );
}
