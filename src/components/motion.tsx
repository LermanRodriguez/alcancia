import { useEffect, useRef, useState, type CSSProperties } from 'react';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/** Número que "cuenta" desde su valor anterior hasta el nuevo. */
export function AnimatedNumber({ value, format, duration = 900 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  const from = useRef(shown);

  useEffect(() => {
    if (reducedMotion()) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const current = Math.round(origin + (value - origin) * easeOutCubic(t));
      setShown(current);
      from.current = current;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return <span className="tabular">{format(shown)}</span>;
}

/** Estilo con índice para animaciones escalonadas (stagger). */
export function stagger(index: number): CSSProperties {
  return { '--i': Math.min(index, 12) } as CSSProperties;
}

const CONFETTI_COLORS = ['#1f8a5b', '#3dbd85', '#f5c542', '#ff7a59', '#5b8def', '#c86bfa'];

/** Lluvia de confeti en CSS puro (sin dependencias). */
export function Confetti({ pieces = 70 }: { pieces?: number }) {
  const [items] = useState(() =>
    Array.from({ length: pieces }, (_, i) => ({
      id: i,
      left: Math.random() * 100,
      delay: Math.random() * 0.6,
      duration: 1.8 + Math.random() * 1.4,
      drift: (Math.random() - 0.5) * 160,
      spin: (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 720),
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      size: 6 + Math.random() * 6,
      round: Math.random() > 0.6,
    })),
  );
  if (reducedMotion()) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {items.map((p) => (
        <span
          key={p.id}
          style={
            {
              left: `${p.left}%`,
              width: p.size,
              height: p.round ? p.size : p.size * 0.45,
              borderRadius: p.round ? '50%' : 2,
              background: p.color,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              '--drift': `${p.drift}px`,
              '--spin': `${p.spin}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Burbuja flotante "+$40.000" que sube y se desvanece. */
export function MoneyPop({ text, tone }: { text: string; tone: 'in' | 'out' }) {
  return (
    <div className={`money-pop money-pop-${tone}`} aria-live="polite">
      {text}
    </div>
  );
}
