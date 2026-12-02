import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { DayPoint, Period } from '../lib/stats';
import { niceTicks, shortDate, weekdayOf } from '../lib/stats';
import { money } from '../lib/format';
import { isPrivacyOn } from '../lib/privacy';

const HEIGHT = 230;
const PAD = { top: 16, right: 14, bottom: 30, left: 54 };
const compact = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 });

function axisMoney(v: number): string {
  return isPrivacyOn() ? '$•••' : `$${compact.format(v)}`;
}

/** Gráfica de línea del ahorro acumulado por día, con crosshair y tooltip. */
export function LineChart({ points, period }: { points: DayPoint[]; period: Period }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const gradientId = useId();

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Al cambiar de periodo se limpia la selección.
  const [lastPoints, setLastPoints] = useState(points);
  if (lastPoints !== points) {
    setLastPoints(points);
    setActive(null);
  }

  const elapsed = points.filter((p) => !p.future);
  const n = points.length;
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = HEIGHT - PAD.top - PAD.bottom;

  const values = elapsed.map((p) => p.balance);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];

  const x = (i: number) => PAD.left + (n <= 1 ? innerW / 2 : (i * innerW) / (n - 1));
  const y = (v: number) => PAD.top + innerH - ((v - yMin) / (yMax - yMin || 1)) * innerH;

  // Etiquetas del eje X: todos los días en semana; algunos días en el mes.
  const xLabelIdx =
    period === 'week'
      ? points.map((_, i) => i)
      : period === 'all'
        ? // Historial completo: hasta 5 fechas repartidas a lo largo del eje.
          [...new Set(Array.from({ length: Math.min(5, n) }, (_, k) => Math.round((k * (n - 1)) / Math.max(1, Math.min(5, n) - 1))))]
        : points.map((_, i) => i).filter((i) => [1, 5, 10, 15, 20, 25].includes(i + 1) || i === n - 1);
  const xLabel = (p: DayPoint) =>
    period === 'week' ? weekdayOf(p.date) : period === 'all' ? shortDate(p.date) : String(Number(p.date.slice(8)));

  const linePath = elapsed.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  const areaPath = elapsed.length
    ? `${linePath} L${x(elapsed.length - 1).toFixed(1)},${y(Math.max(yMin, 0)).toFixed(1)} L${x(0).toFixed(1)},${y(Math.max(yMin, 0)).toFixed(1)} Z`
    : '';

  const showMarker = (p: DayPoint, i: number) =>
    period === 'week' || p.deposits > 0 || p.withdrawals > 0 || i === elapsed.length - 1;

  function indexFromPointer(e: PointerEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = n <= 1 ? 0 : Math.round((px / rect.width) * (n - 1));
    return Math.max(0, Math.min(elapsed.length - 1, i));
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!elapsed.length) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      setActive((a) => Math.max(0, Math.min(elapsed.length - 1, (a ?? elapsed.length - 1) + (a === null ? 0 : delta))));
    } else if (e.key === 'Escape') {
      setActive(null);
    }
  }

  const activePoint = active !== null ? elapsed[active] : null;
  const tipLeft = active !== null ? x(active) : 0;
  const tipAlignRight = tipLeft > width * 0.6;

  return (
    <div
      ref={wrapRef}
      className="chart"
      tabIndex={0}
      role="img"
      aria-label="Ahorro acumulado por día. Usa las flechas para recorrer los días."
      onKeyDown={onKey}
      onBlur={() => setActive(null)}
    >
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Rejilla */}
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'chart-baseline' : 'chart-grid'} x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
              <text className="chart-axis" x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
                {axisMoney(t)}
              </text>
            </g>
          ))}
          {xLabelIdx.map((i) => (
            <g key={i}>
              <line className="chart-grid" x1={x(i)} x2={x(i)} y1={PAD.top} y2={PAD.top + innerH} />
              <text className="chart-axis" x={x(i)} y={HEIGHT - 10} textAnchor="middle">
                {xLabel(points[i])}
              </text>
            </g>
          ))}

          {/* Datos */}
          {areaPath && <path key={`a-${points[0]?.date}`} className="chart-area" d={areaPath} fill={`url(#${gradientId})`} />}
          {linePath && <path key={`l-${points[0]?.date}`} d={linePath} className="chart-line" pathLength={1} />}
          {activePoint && <line className="chart-crosshair" x1={tipLeft} x2={tipLeft} y1={PAD.top} y2={PAD.top + innerH} />}
          {elapsed.map((p, i) =>
            showMarker(p, i) || i === active ? (
              <circle
                key={p.date}
                className="chart-dot"
                style={{ '--i': i } as CSSProperties}
                cx={x(i)}
                cy={y(p.balance)}
                r={i === active ? 6 : 4.5}
              />
            ) : null,
          )}

          {/* Zona de interacción más grande que las marcas */}
          <rect
            x={PAD.left - 10}
            y={0}
            width={innerW + 20}
            height={HEIGHT}
            fill="transparent"
            onPointerMove={(e) => elapsed.length && setActive(indexFromPointer(e))}
            onPointerDown={(e) => elapsed.length && setActive(indexFromPointer(e))}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
          />
        </svg>
      )}

      {activePoint && (
        <div
          key={activePoint.date}
          className="chart-tip"
          style={{
            left: tipAlignRight ? undefined : tipLeft + 10,
            right: tipAlignRight ? width - tipLeft + 10 : undefined,
            top: Math.max(4, Math.min(HEIGHT - 110, y(activePoint.balance) - 50)),
          }}
        >
          <span className="chart-tip-date">
            {weekdayOf(activePoint.date)} {shortDate(activePoint.date)}
          </span>
          <strong>{money(activePoint.balance)}</strong>
          {activePoint.deposits > 0 && <span className="text-success">+{money(activePoint.deposits)}</span>}
          {activePoint.withdrawals > 0 && <span className="text-danger">-{money(activePoint.withdrawals)}</span>}
          {!activePoint.deposits && !activePoint.withdrawals && <span className="muted">Sin movimientos</span>}
        </div>
      )}
    </div>
  );
}
