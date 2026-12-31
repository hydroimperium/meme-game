import { useCallback, useEffect, useRef, useState } from 'react';

interface HearthstoneHandProps {
  handIds: string[];
  cardUrls: Record<string, string>;
  canPlay: boolean;
  onOpenCard: (cardId: string) => void;
  onPlayCard: (cardId: string) => void;
}

const SCRUB_MOVE_THRESHOLD = 9;
const HOLD_PREVIEW_MS = 160;
const SWIPE_UP_PLAY_THRESHOLD = 85;

export function HearthstoneHand({
  handIds,
  cardUrls,
  canPlay,
  onOpenCard,
  onPlayCard,
}: HearthstoneHandProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [pullUpState, setPullUpState] = useState<'none' | 'play' | 'blocked'>('none');

  const gestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startIndex: number;
    scrubbing: boolean;
    moved: boolean;
    currentIndex: number;
    pullUpPlay: boolean;
    holdTimer: number | null;
  } | null>(null);

  const clearHoldTimer = () => {
    if (gestureRef.current?.holdTimer != null) {
      window.clearTimeout(gestureRef.current.holdTimer);
      gestureRef.current.holdTimer = null;
    }
  };

  useEffect(() => {
    return () => {
      if (gestureRef.current?.holdTimer != null) {
        window.clearTimeout(gestureRef.current.holdTimer);
      }
    };
  }, []);

  const indexFromClientX = useCallback(
    (clientX: number): number => {
      const el = containerRef.current;
      const count = handIds.length;
      if (!el || count <= 1) return 0;
      const rect = el.getBoundingClientRect();
      const pad = rect.width * 0.06;
      const usable = Math.max(1, rect.width - pad * 2);
      const ratio = (clientX - rect.left - pad) / usable;
      const clamped = Math.max(0, Math.min(0.9999, ratio));
      return Math.floor(clamped * count);
    },
    [handIds.length],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (handIds.length === 0) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const startIndex = indexFromClientX(e.clientX);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }

    const holdTimer = window.setTimeout(() => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      g.scrubbing = true;
      setActiveIndex(g.currentIndex);
    }, HOLD_PREVIEW_MS);

    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startIndex,
      scrubbing: false,
      moved: false,
      currentIndex: startIndex,
      pullUpPlay: false,
      holdTimer,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const dist = Math.hypot(dx, dy);

    if (dist > SCRUB_MOVE_THRESHOLD) {
      g.moved = true;
      if (!g.scrubbing) {
        g.scrubbing = true;
        clearHoldTimer();
      }
    }

    if (g.scrubbing) {
      const pulledUp = g.startY - e.clientY > SWIPE_UP_PLAY_THRESHOLD;
      // Lock the selected card while pulling straight up so slight thumb drift doesn't swap cards.
      if (!pulledUp) {
        const idx = indexFromClientX(e.clientX);
        if (idx !== g.currentIndex || activeIndex !== idx) {
          g.currentIndex = idx;
          setActiveIndex(idx);
        }
      } else if (activeIndex !== g.currentIndex) {
        setActiveIndex(g.currentIndex);
      }

      if (pulledUp !== g.pullUpPlay) {
        g.pullUpPlay = pulledUp;
        setPullUpState(pulledUp ? (canPlay ? 'play' : 'blocked') : 'none');
      }
    }
  };

  const finishGesture = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    clearHoldTimer();

    const shouldPlay = !cancelled && g.pullUpPlay && canPlay;
    const shouldOpen = !cancelled && !g.moved && !g.scrubbing;
    const cardId = handIds[g.currentIndex] ?? null;

    gestureRef.current = null;
    setActiveIndex(null);
    setPullUpState('none');

    if (!cardId) return;
    if (shouldPlay) {
      onPlayCard(cardId);
    } else if (shouldOpen) {
      onOpenCard(cardId);
    }
  };

  const count = handIds.length;
  const mid = (count - 1) / 2;
  const activeCardId = activeIndex !== null ? handIds[activeIndex] ?? null : null;
  const activeCardUrl = activeCardId ? cardUrls[activeCardId] ?? null : null;

  return (
    <div className="hand-dock" aria-label="Твоя рука мемов">
      <div
        className={`hand-preview ${activeCardId ? 'hand-preview--visible' : ''} ${
          pullUpState === 'play'
            ? 'hand-preview--ready'
            : pullUpState === 'blocked'
              ? 'hand-preview--blocked'
              : ''
        }`}
        aria-hidden="true"
      >
        {activeCardId && (
          <div className="hand-preview__frame">
            {activeCardUrl ? (
              <img src={activeCardUrl} alt="" className="hand-preview__img" draggable={false} />
            ) : (
              <div className="meme-tile__skeleton" />
            )}
          </div>
        )}
        {pullUpState === 'play' && <span className="hand-preview__hint">Отпусти — положить</span>}
        {pullUpState === 'blocked' && (
          <span className="hand-preview__hint hand-preview__hint--muted">
            Ты уже положил карту
          </span>
        )}
      </div>

      <div
        ref={containerRef}
        className={`hs-hand ${activeIndex !== null ? 'hs-hand--scrubbing' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishGesture(e, false)}
        onPointerCancel={(e) => finishGesture(e, true)}
      >
        {handIds.map((cardId, idx) => {
          const offsetFromMid = idx - mid;
          const angle = offsetFromMid * 4.5;
          const arcY = Math.pow(Math.abs(offsetFromMid), 1.4) * 5.2;
          const leftPct = count === 1 ? 50 : 12 + (idx / (count - 1)) * 76;

          const isActive = activeIndex === idx;
          let nudgeX = 0;
          if (activeIndex !== null && !isActive) {
            nudgeX = idx < activeIndex ? -14 : 14;
          }
          const url = cardUrls[cardId];

          return (
            <div
              key={cardId}
              className={`hs-card ${isActive ? 'hs-card--active' : ''}`}
              style={
                {
                  left: `${leftPct}%`,
                  zIndex: isActive ? 30 : 10 + idx,
                  '--angle': `${isActive ? 0 : angle}deg`,
                  '--arc-y': `${isActive ? -28 : arcY}px`,
                  '--nudge-x': `${nudgeX}px`,
                } as React.CSSProperties
              }
            >
              <div className="hs-card__inner">
                {url ? (
                  <img src={url} alt="" className="hs-card__img" draggable={false} />
                ) : (
                  <div className="meme-tile__skeleton" />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
