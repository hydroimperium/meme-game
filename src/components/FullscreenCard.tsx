import { useEffect } from 'react';
import { ArrowLeft, ArrowUp, Check, Flame } from 'lucide-react';
import { useWakeLock } from '../lib/useWakeLock.ts';

interface FullscreenCardProps {
  imageUrl: string | null;
  authorName?: string | null;
  canPlay?: boolean;
  voteInfo?: {
    count: number;
    isMyVote: boolean;
    canVote: boolean;
    onVote: () => void;
  };
  onBack: () => void;
  onPlay?: () => void;
}

export function FullscreenCard({
  imageUrl,
  authorName,
  canPlay = true,
  voteInfo,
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

  const hasSecondAction = Boolean(onPlay || voteInfo);

  return (
    <div className="fullscreen-card" role="dialog" aria-modal="true" aria-label="Просмотр мема">
      {authorName && (
        <div className="fullscreen-card__author">
          <span>{authorName}</span>
          {voteInfo && voteInfo.count > 0 && (
            <span className={`fullscreen-card__votes ${voteInfo.count >= 2 ? 'is-fire' : ''}`}>
              {voteInfo.count >= 2 && <Flame size={13} fill="currentColor" />}
              {voteInfo.count}
            </span>
          )}
        </div>
      )}

      <div className="fullscreen-card__stage">
        {imageUrl ? (
          <img src={imageUrl} alt="Мем" className="fullscreen-card__img" draggable={false} />
        ) : (
          <div className="meme-tile__skeleton" style={{ width: '80%', height: '60%' }} />
        )}
      </div>

      <div
        className={`fullscreen-card__actions ${
          hasSecondAction ? '' : 'fullscreen-card__actions--single'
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

        {!onPlay && voteInfo && (
          <button
            type="button"
            className={`btn ${voteInfo.isMyVote ? 'btn--secondary' : 'btn--primary'}`}
            disabled={!voteInfo.canVote}
            onClick={voteInfo.onVote}
          >
            {voteInfo.isMyVote ? <Check size={18} /> : <Flame size={18} />}
            {voteInfo.isMyVote
              ? 'Убрать голос'
              : voteInfo.canVote
                ? 'Голос'
                : 'Своя карта'}
          </button>
        )}
      </div>
    </div>
  );
}
