import { useEffect } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useWakeLock } from '../lib/useWakeLock.ts';

interface FullscreenCardProps {
  imageUrl: string | null;
  authorName?: string | null;
  onBack: () => void;
  onNext?: () => void;
}

export function FullscreenCard({ imageUrl, authorName, onBack, onNext }: FullscreenCardProps) {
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
          onNext ? '' : 'fullscreen-card__actions--single'
        }`}
      >
        <button type="button" className="btn btn--secondary" onClick={onBack}>
          <ArrowLeft size={18} />
          Назад
        </button>
        {onNext && (
          <button type="button" className="btn btn--primary" onClick={onNext}>
            Далее
            <ArrowRight size={18} />
          </button>
        )}
      </div>
    </div>
  );
}
