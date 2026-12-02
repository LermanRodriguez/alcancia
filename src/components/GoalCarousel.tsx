import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

const ITEM_W = 112;

export interface CarouselItem {
  key: string;
  emoji: string;
  name: string;
  color: string;
}

/** Carrusel giratorio horizontal (estilo disco 3D) para elegir una meta. */
export function GoalCarousel({ items, selected, onSelect }: { items: CarouselItem[]; selected: string; onSelect: (key: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const index = Math.max(0, items.findIndex((i) => i.key === selected));
  const [scroll, setScroll] = useState(index * ITEM_W);
  const frame = useRef(0);
  const settle = useRef(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (Math.round(el.scrollLeft / ITEM_W) !== index) {
      el.scrollTo({ left: index * ITEM_W, behavior: el.scrollLeft === 0 && index > 0 ? 'auto' : 'smooth' });
    }
  }, [index]);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setScroll(el.scrollLeft));
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollLeft / ITEM_W)));
      if (items[i] && items[i].key !== selected) {
        onSelect(items[i].key);
        navigator.vibrate?.(8);
      }
    }, 120);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = Math.max(0, Math.min(items.length - 1, index + (e.key === 'ArrowRight' ? 1 : -1)));
    onSelect(items[next].key);
  };

  const center = scroll / ITEM_W;

  return (
    <div className="carousel">
      <div className="carousel-band" aria-hidden="true" />
      <div
        ref={ref}
        className="carousel-track"
        role="listbox"
        aria-label="Meta"
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKey}
        style={{ paddingInline: `calc(50% - ${ITEM_W / 2}px)` }}
      >
        {items.map((item, i) => {
          const offset = i - center;
          const abs = Math.min(Math.abs(offset), 3);
          const active = Math.abs(offset) < 0.5;
          return (
            <button
              key={item.key}
              type="button"
              role="option"
              aria-selected={item.key === selected}
              className={`carousel-item ${active ? 'is-center' : ''}`}
              style={
                {
                  width: ITEM_W,
                  '--goal': item.color,
                  transform: `perspective(500px) rotateY(${Math.max(-60, Math.min(60, offset * 28))}deg) scale(${1 - abs * 0.12})`,
                  opacity: 1 - abs * 0.25,
                } as CSSProperties
              }
              onClick={() => onSelect(item.key)}
            >
              <span className="carousel-emoji">{item.emoji}</span>
              <span className="carousel-name">{item.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
