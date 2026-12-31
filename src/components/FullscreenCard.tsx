import { useEffect } from 'react';
import { ArrowLeft, ArrowUp } from 'lucide-react';
import { useWakeLock } from '../lib/useWakeLock.ts';

interface FullscreenCardProps {
  imageUrl: string | null;
  authorName?: string | null;
  canPlay?: boolean;
  onBack: () => void;
  onPlay?: () => void;
}

export function FullscreenCard({
  imageUrl,
  authorName,
  canPlay = true,
  onBack,
  onPlay,
}: FullscreenCardProps) {
  useWakeLock(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  return (
    <div className="fullscreen-card" role="dialog" aria-modal="true" aria-label="Просмотр мема">
      {authorName && <div className="fullscreen-card__author">{authorName}</div>}

      <div className="fullscreen-card__stage">
        {imageUrl ? (
          <img src={imageUrl} alt="Мем" className="fullscreen-card__img" draggable={false} />
        ) : (
          <div className="meme-tile__skeleton" style={{ width: '80%', height: '60%' }} />
        )}
      </div>

      <div
        className={`fullscreen-card__actions ${
          onPlay ? '' : 'fullscreen-card__actions--single'
        }`}
      >
        <button type="button" className="btn btn--secondary" onClick={onBack}>
          <ArrowLeft size={18} />
          Назад
        </button>
        {onPlay && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={!canPlay}
            onClick={onPlay}
          >
            <ArrowUp size={18} />
            {canPlay ? 'Положить' : 'Уже на столе'}
          </button>
        )}
      </div>
    </div>
  );
}
