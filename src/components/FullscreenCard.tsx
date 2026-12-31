import { useEffect } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useWakeLock } from '../lib/useWakeLock.ts';

interface FullscreenCardProps {
  imageUrl: string | null;
  onBack: () => void;
  onDiscard: () => void;
}

export function FullscreenCard({ imageUrl, onBack, onDiscard }: FullscreenCardProps) {
  useWakeLock(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  return (
    <div className="fullscreen-card" role="dialog" aria-modal="true" aria-label="Выбранный мем">
      <div className="fullscreen-card__stage">
        {imageUrl ? (
          <img src={imageUrl} alt="Мем" className="fullscreen-card__img" draggable={false} />
        ) : (
          <div className="meme-tile__skeleton" style={{ width: '80%', height: '60%' }} />
        )}
      </div>

      <div className="fullscreen-card__actions">
        <button type="button" className="btn btn--secondary" onClick={onBack}>
          <ArrowLeft size={18} />
          Назад
        </button>
        <button type="button" className="btn btn--danger" onClick={onDiscard}>
          <Trash2 size={18} />
          Сбросить
        </button>
      </div>
    </div>
  );
}
