import { RotateCcw } from 'lucide-react';
import type { GameMode, TableCard } from '../lib/protocol.ts';

interface TableArenaProps {
  mode: GameMode;
  table: TableCard[];
  cardUrls: Record<string, string>;
  onOpenTableCard: (cardId: string) => void;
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
    return { left: '50%', top: '48%', width: '58%', maxHeight: '78%' };
  }
  if (count === 2) {
    const lefts = ['30%', '70%'];
    const tops = ['48%', '50%'];
    return { left: lefts[index], top: tops[index], width: '44%', maxHeight: '70%' };
  }
  if (count === 3) {
    const coords = [
      { left: '29%', top: '31%' },
      { left: '71%', top: '33%' },
      { left: '50%', top: '69%' },
    ];
    return { ...coords[index], width: '42%', maxHeight: '42%' };
  }
  if (count === 4) {
    const coords = [
      { left: '28%', top: '29%' },
      { left: '72%', top: '31%' },
      { left: '30%', top: '71%' },
      { left: '71%', top: '69%' },
    ];
    return { ...coords[index], width: '42%', maxHeight: '41%' };
  }
  // Fallback for 5+ cards: compact flex grid class handles placement.
  return { left: '50%', top: '50%', width: '31%', maxHeight: '34%' };
}

export function TableArena({
  mode,
  table,
  cardUrls,
  onOpenTableCard,
  onClearTable,
}: TableArenaProps) {
  const isDense = table.length > 4;

  return (
    <section className="table-arena" aria-label="Игровой стол">
      {table.length === 0 ? (
        <div className="table-empty">
          <span className="table-empty__dot" />
          <p className="table-empty__text">Стол пуст — кинь мем из руки</p>
        </div>
      ) : isDense ? (
        <div className="table-grid-dense">
          {table.map((entry) => {
            const url = cardUrls[entry.cardId];
            return (
              <button
                key={entry.id}
                type="button"
                className="table-card table-card--dense"
                style={
                  {
                    '--tilt': `${entry.angle}deg`,
                  } as React.CSSProperties
                }
                onClick={() => onOpenTableCard(entry.cardId)}
                aria-label={`Мем от ${entry.playerName}`}
              >
                <div className="table-card__frame">
                  {url ? (
                    <img src={url} alt="" className="table-card__img" draggable={false} />
                  ) : (
                    <div className="meme-tile__skeleton" />
                  )}
                </div>
                <span className="table-card__author">{entry.playerName}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="table-scatter">
          {table.map((entry, idx) => {
            const slot = getSlotLayout(table.length, idx);
            const url = cardUrls[entry.cardId];
            return (
              <button
                key={entry.id}
                type="button"
                className="table-card table-card--scattered"
                style={
                  {
                    left: slot.left,
                    top: slot.top,
                    width: slot.width,
                    maxHeight: slot.maxHeight,
                    zIndex: idx + 1,
                    '--tilt': `${entry.angle}deg`,
                    '--jx': `${entry.jitterX}px`,
                    '--jy': `${entry.jitterY}px`,
                  } as React.CSSProperties
                }
                onClick={() => onOpenTableCard(entry.cardId)}
                aria-label={`Мем от ${entry.playerName}`}
              >
                <div className="table-card__frame">
                  {url ? (
                    <img src={url} alt="" className="table-card__img" draggable={false} />
                  ) : (
                    <div className="meme-tile__skeleton" />
                  )}
                </div>
                <span className="table-card__author">{entry.playerName}</span>
              </button>
            );
          })}
        </div>
      )}

      {table.length > 0 && mode === 'physical' && (
        <button type="button" className="table-clear-btn" onClick={onClearTable}>
          <RotateCcw size={13} />
          Новый раунд
        </button>
      )}
    </section>
  );
}
