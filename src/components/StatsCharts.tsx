import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { money } from '../lib/format';
import { isPrivacyOn } from '../lib/privacy';
import { niceTicks } from '../lib/stats';

const compact = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 });
const axisMoney = (v: number) => (isPrivacyOn() ? '$•••' : `$${compact.format(v)}`);

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// ---------- Barras: ingresos vs retiros ----------
export interface BarGroup {
  label: string; // eje X
  title: string; // tooltip
  deposits: number;
  withdrawals: number;
}

const H = 200;
const PAD = { top: 12, right: 8, bottom: 26, left: 50 };

export function IncomeBars({ groups }: { groups: BarGroup[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...groups.flatMap((g) => [g.deposits, g.withdrawals]));
  const ticks = niceTicks(0, max || 1000, 3);
  const top = ticks[ticks.length - 1];
  const innerW = Math.max(0, width - PAD.left - PAD.right);
  const innerH = H - PAD.top - PAD.bottom;
  const slot = groups.length ? innerW / groups.length : 0;
  const barW = Math.max(4, Math.min(18, (slot - 10) / 2));
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const g = active !== null ? groups[active] : null;

  // Barra con esquinas superiores redondeadas (4px) y base recta sobre el eje.
  const bar = (x: number, v: number, key: string, cls: string, delay: number) => {
    if (v <= 0) return null;
    const h = Math.max(2, innerH - (y(v) - PAD.top));
    const r = Math.min(4, barW / 2, h);
    const yy = PAD.top + innerH - h;
    const d = `M${x},${yy + h} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + barW - r} Q${x + barW},${yy} ${x + barW},${yy + r} V${yy + h} Z`;
    return <path key={key} d={d} className={`bar ${cls}`} style={{ '--i': delay } as CSSProperties} />;
  };

  return (
    <div className="stats-chart" ref={ref}>
      <div className="chart-legend">
        <span>
          <i className="dot dot-in" /> Ingresos
        </span>
        <span>
          <i className="dot dot-out" /> Retiros
        </span>
      </div>
      {width > 0 && (
        <svg width={width} height={H} aria-hidden="true" onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'chart-baseline' : 'chart-grid'} x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
              <text className="chart-axis" x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end">
                {axisMoney(t)}
              </text>
            </g>
          ))}
          {groups.map((grp, i) => {
            const cx = PAD.left + slot * i + slot / 2;
            return (
              <g key={i} className={active !== null && active !== i ? 'is-dim' : ''}>
                {active === i && <rect className="bar-hover" x={cx - slot / 2 + 2} y={PAD.top} width={slot - 4} height={innerH} rx={8} />}
                {bar(cx - barW - 1, grp.deposits, 'in', 'bar-in', i)}
                {bar(cx + 1, grp.withdrawals, 'out', 'bar-out', i)}
                <text className="chart-axis" x={cx} y={H - 8} textAnchor="middle">
                  {grp.label}
                </text>
                {/* zona táctil más grande que las barras */}
                <rect
                  x={cx - slot / 2}
                  y={0}
                  width={slot}
                  height={H}
                  fill="transparent"
                  onPointerEnter={() => setActive(i)}
                  onPointerDown={() => setActive(i)}
                />
              </g>
            );
          })}
        </svg>
      )}
      {g && (
        <div
          className="chart-tip bar-tip"
          key={active}
          style={{
            left: Math.min(Math.max(PAD.left + slot * active! + slot / 2 - 80, 0), Math.max(0, width - 160)),
          }}
        >
          <span className="chart-tip-date">{g.title}</span>
          <span className="text-success">+{money(g.deposits)}</span>
          <span className="text-danger">-{money(g.withdrawals)}</span>
          <strong>Neto {money(g.deposits - g.withdrawals)}</strong>
        </div>
      )}
    </div>
  );
}

// ---------- Dona: ¿dónde está la plata? ----------
export interface Slice {
  name: string;
  value: number;
}

const SLOTS = 6;

export function LocationDonut({ slices }: { slices: Slice[] }) {
  const [active, setActive] = useState<number | null>(null);
  const sorted = slices.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  // Máximo 5 ubicaciones con color propio; el resto se agrupa en "Otras".
  const shown = sorted.length > SLOTS ? [...sorted.slice(0, SLOTS - 1), { name: 'Otras', value: sorted.slice(SLOTS - 1).reduce((s, x) => s + x.value, 0) }] : sorted;
  const total = shown.reduce((s, x) => s + x.value, 0);

  if (!total) return <p className="muted center pad">Aún no hay dinero guardado en ninguna ubicación.</p>;

  const R = 70;
  const C = 2 * Math.PI * R;
  const GAP = shown.length > 1 ? 3 : 0; // separación de 2-3px entre segmentos
  let offset = 0;
  const cur = active !== null ? shown[active] : null;

  return (
    <div className="donut-wrap">
      <div className="donut">
        <svg viewBox="0 0 180 180" aria-hidden="true">
          <circle cx="90" cy="90" r={R} className="donut-track" />
          {shown.map((s, i) => {
            const len = (s.value / total) * C;
            const seg = (
              <circle
                key={s.name}
                cx="90"
                cy="90"
                r={R}
                className={`donut-seg ${active !== null && active !== i ? 'is-dim' : ''} ${active === i ? 'is-active' : ''}`}
                style={
                  {
                    stroke: s.name === 'Otras' && sorted.length > SLOTS ? 'var(--cat-other)' : `var(--cat-${i + 1})`,
                    strokeDasharray: `${Math.max(0.5, len - GAP)} ${C}`,
                    strokeDashoffset: -offset,
                    '--i': i,
                  } as CSSProperties
                }
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
              />
            );
            offset += len;
            return seg;
          })}
        </svg>
        <div className="donut-center">
          <small>{cur ? cur.name : 'Total'}</small>
          <strong key={cur?.name ?? 'total'}>{money(cur ? cur.value : total)}</strong>
          {cur && <small>{Math.round((cur.value / total) * 100)}%</small>}
        </div>
      </div>
      <ul className="donut-legend">
        {shown.map((s, i) => (
          <li key={s.name}>
            <button
              type="button"
              className={active === i ? 'active' : ''}
              onClick={() => setActive(active === i ? null : i)}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(i)}
              onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
            >
              <i className="dot" style={{ background: s.name === 'Otras' && sorted.length > SLOTS ? 'var(--cat-other)' : `var(--cat-${i + 1})` }} />
              <span className="donut-name">{s.name}</span>
              <span className="donut-pct">{Math.round((s.value / total) * 100)}%</span>
              <strong>{money(s.value)}</strong>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
