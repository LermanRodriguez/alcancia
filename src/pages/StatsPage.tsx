import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type CSSProperties } from 'react';
import { AnimatedNumber, stagger } from '../components/motion';
import { visibleData } from '../db/visible';
import { Icon } from '../components/Icon';
import { LineChart } from '../components/LineChart';
import { GoalCarousel } from '../components/GoalCarousel';
import { IncomeBars, LocationDonut, type BarGroup, type Slice } from '../components/StatsCharts';
import { normalizeGoal } from '../db/repo';
import type { Movement } from '../db/types';
import { money, signedMoney } from '../lib/format';
import { computeStats, shortDate, weekdayOf, type Period } from '../lib/stats';

/**
 * Movimientos de la meta elegida. En "Todas", las transferencias entre dos metas visibles no cuentan
 * (no es plata nueva ni plata que salió: solo cambió de meta).
 */
function inScope(movements: Movement[], goal: number | 'all'): Movement[] {
  if (goal !== 'all') return movements.filter((m) => m.goalId === goal);
  const seen = new Map<string, number>();
  for (const m of movements) if (m.transferId) seen.set(m.transferId, (seen.get(m.transferId) ?? 0) + 1);
  return movements.filter((m) => !m.transferId || seen.get(m.transferId)! < 2);
}

export function StatsPage({ initialGoalId, onBack }: { initialGoalId?: number; onBack: () => void }) {
  const [goalId, setGoalId] = useState<number | 'all'>(initialGoalId ?? 'all');
  // Por defecto se ve TODO el historial (todos los movimientos); semana y mes son para mirar un periodo puntual.
  const [period, setPeriod] = useState<Period>('all');
  const [offset, setOffset] = useState(0);
  const [showTable, setShowTable] = useState(false);

  const data = useLiveQuery(async () => {
    const { goals, movements } = await visibleData(); // sin metas ocultas
    return { goals, movements };
  });

  const goals = data?.goals ?? [];
  const selectedExists = goalId === 'all' || goals.some((g) => g.id === goalId);
  const effectiveGoal = selectedExists ? goalId : 'all';

  const stats = useMemo(() => {
    const list = inScope(data?.movements ?? [], effectiveGoal);
    return computeStats(list, period, offset);
  }, [data?.movements, effectiveGoal, period, offset]);

  // Desglose por meta (solo en "Todas").
  const perGoal = useMemo(() => {
    if (effectiveGoal !== 'all' || !data) return [];
    return data.goals
      .map((g) => {
        const s = computeStats(
          data.movements.filter((m) => m.goalId === g.id),
          period,
          offset,
        );
        return { id: g.id!, name: g.name, net: s.deposits - s.withdrawals, closing: s.closing };
      })
      .sort((a, b) => b.net - a.net);
  }, [data, effectiveGoal, period, offset]);

  const net = stats.deposits - stats.withdrawals;

  // Nombre del periodo para que quede claro que los recuadros NO son totales de toda la vida.
  const isAll = period === 'all';
  const periodShort = period === 'week' ? 'de la semana' : isAll ? '' : `de ${stats.label.split(' ')[0].toLowerCase()}`;
  const periodName =
    period === 'week' ? `la semana del ${shortDate(stats.start)} al ${shortDate(stats.end)}` : isAll ? '' : stats.label.toLowerCase();

  // Totales históricos (todas las fechas) de la meta elegida o de todas.
  const allTime = useMemo(() => {
    const list = inScope(data?.movements ?? [], effectiveGoal);
    const dep = list.filter((m) => m.type === 'deposit');
    const wd = list.filter((m) => m.type === 'withdrawal');
    return {
      deposits: dep.reduce((s, m) => s + m.amount, 0),
      withdrawals: wd.reduce((s, m) => s + m.amount, 0),
      count: list.length,
      depositCount: dep.length,
      withdrawalCount: wd.length,
    };
  }, [data?.movements, effectiveGoal]);
  const activeDays = stats.points.filter((p) => p.deposits || p.withdrawals);

  // Barras: por día en la semana, por semana del mes en el mes.
  const barGroups = useMemo<BarGroup[]>(() => {
    if (period === 'all') {
      // Historial completo: una barra doble por mes.
      const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
      const byMonth = new Map<string, BarGroup>();
      for (const p of stats.points) {
        const key = p.date.slice(0, 7);
        const m = MONTHS[Number(p.date.slice(5, 7)) - 1];
        const g = byMonth.get(key) ?? { label: m, title: `Mes de ${m} ${p.date.slice(0, 4)}`, deposits: 0, withdrawals: 0 };
        g.deposits += p.deposits;
        g.withdrawals += p.withdrawals;
        byMonth.set(key, g);
      }
      return [...byMonth.values()].slice(-12);
    }
    if (period === 'week') {
      return stats.points.map((p) => ({
        label: weekdayOf(p.date),
        title: `${weekdayOf(p.date)} ${shortDate(p.date)}`,
        deposits: p.deposits,
        withdrawals: p.withdrawals,
      }));
    }
    const groups: BarGroup[] = [];
    stats.points.forEach((p, i) => {
      const w = Math.floor(i / 7);
      if (!groups[w]) groups[w] = { label: `Sem ${w + 1}`, title: '', deposits: 0, withdrawals: 0 };
      groups[w].deposits += p.deposits;
      groups[w].withdrawals += p.withdrawals;
      groups[w].title = `${shortDate(stats.points[w * 7].date)} – ${shortDate(p.date)}`;
    });
    return groups;
  }, [stats.points, period]);

  // Dona: saldo actual por ubicación (de la meta elegida o de todas).
  const slices = useMemo<Slice[]>(() => {
    const map = new Map<string, { name: string; value: number }>();
    for (const m of data?.movements ?? []) {
      if (effectiveGoal !== 'all' && m.goalId !== effectiveGoal) continue;
      const name = m.location.trim() || 'Sin ubicación';
      const key = name.toLowerCase();
      const entry = map.get(key) ?? { name, value: 0 };
      entry.value += m.type === 'deposit' ? m.amount : -m.amount;
      map.set(key, entry);
    }
    return [...map.values()];
  }, [data?.movements, effectiveGoal]);

  return (
    <div className="page">
      <header className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Volver">
          <Icon name="back" />
        </button>
        <h2 className="topbar-title">Estadísticas</h2>
        <span className="icon-btn-spacer" />
      </header>

      {/* Selector de meta tipo carrusel */}
      <GoalCarousel
        items={[
          { key: 'all', emoji: '✨', name: 'Todas', color: '#1f8a5b' },
          ...goals.map((raw) => {
            const g = normalizeGoal(raw);
            return { key: String(g.id), emoji: g.emoji, name: g.name, color: g.color };
          }),
        ]}
        selected={String(effectiveGoal)}
        onSelect={(key) => setGoalId(key === 'all' ? 'all' : Number(key))}
      />

      <div className="stats-filters">
        <div
          className="segmented sliding"
          role="radiogroup"
          aria-label="Periodo"
          style={{ '--n': 3, '--idx': ['all', 'week', 'month'].indexOf(period) } as CSSProperties}
        >
          {(
            [
              ['all', 'Todo'],
              ['week', 'Semana'],
              ['month', 'Mes'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={period === value}
              className={period === value ? 'on-neutral' : ''}
              onClick={() => {
                setPeriod(value);
                setOffset(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {isAll ? (
        <p className="period-all small muted">
          <Icon name="calendar" size={14} /> Todo el historial · {stats.label.toLowerCase()} hasta hoy
        </p>
      ) : (
        <div className="period-nav">
          <button className="icon-btn" onClick={() => setOffset((o) => o - 1)} aria-label="Periodo anterior">
            <Icon name="back" />
          </button>
          <span key={stats.label}>{stats.label}</span>
          <button className="icon-btn" onClick={() => setOffset((o) => Math.min(0, o + 1))} disabled={offset >= 0} aria-label="Periodo siguiente">
            <Icon name="next" />
          </button>
        </div>
      )}

      <section className="card stagger" style={stagger(0)}>
        <div className="stats-hero">
          <span className="label">Ahorro acumulado</span>
          <strong>
            <AnimatedNumber value={stats.closing} format={money} />
          </strong>
          <span className={`small ${net > 0 ? 'text-success' : net < 0 ? 'text-danger' : 'muted'}`}>
            {isAll
              ? `${allTime.count} movimientos en total`
              : net === 0
                ? 'Sin cambios en el periodo'
                : `${signedMoney(net, net < 0)} en ${period === 'week' ? 'la semana' : 'el mes'}`}
          </span>
        </div>
        <LineChart points={stats.points} period={period} />
        <button className="link-btn" onClick={() => setShowTable((s) => !s)}>
          {showTable ? 'Ocultar detalle por día' : 'Ver detalle por día'}
        </button>
        {showTable && (
          <div className="table-scroll">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Día</th>
                  <th className="num">Ingresos</th>
                  <th className="num">Retiros</th>
                  <th className="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {activeDays.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted center pad">
                      Sin movimientos en este periodo
                    </td>
                  </tr>
                ) : (
                  activeDays.map((p) => (
                    <tr key={p.date}>
                      <td className="nowrap">
                        {weekdayOf(p.date)} {shortDate(p.date)}
                      </td>
                      <td className="num text-success">{p.deposits ? `+${money(p.deposits)}` : '—'}</td>
                      <td className="num text-danger">{p.withdrawals ? `-${money(p.withdrawals)}` : '—'}</td>
                      <td className="num">{money(p.balance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!isAll && (
        <p className="tiles-caption small muted">
          <Icon name="calendar" size={14} /> Solo {periodName}
        </p>
      )}
      <div className="stat-tiles">
        <div className="card stat-tile stagger" style={stagger(1)}>
          <span className="label">{isAll ? 'Total ingresado' : `Ingresos ${periodShort}`}</span>
          <strong className="text-success">
            <AnimatedNumber value={stats.deposits} format={money} />
          </strong>
        </div>
        <div className="card stat-tile stagger" style={stagger(2)}>
          <span className="label">{isAll ? 'Total retirado' : `Retiros ${periodShort}`}</span>
          <strong className="text-danger">
            <AnimatedNumber value={stats.withdrawals} format={(n) => (n ? `-${money(n)}` : money(0))} />
          </strong>
        </div>
        <div className="card stat-tile stagger" style={stagger(3)}>
          <span className="label">{isAll ? 'Ahorro actual' : `Saldo al iniciar ${periodShort}`}</span>
          <strong>
            <AnimatedNumber value={isAll ? stats.closing : stats.opening} format={money} />
          </strong>
        </div>
        <div className="card stat-tile stagger" style={stagger(4)}>
          <span className="label">{isAll ? 'Movimientos' : `Movimientos ${periodShort}`}</span>
          <strong>
            <AnimatedNumber value={stats.movementsCount} format={String} duration={600} />
          </strong>
          {isAll && (
            <small className="muted">
              {allTime.depositCount} ingresos · {allTime.withdrawalCount} {allTime.withdrawalCount === 1 ? 'retiro' : 'retiros'}
            </small>
          )}
        </div>
      </div>

      {!isAll && (
      <section className="card all-time stagger" style={stagger(5)}>
        <div className="card-title">
          <h3>Desde el inicio</h3>
          <span className="small muted">Totales de toda la historia</span>
        </div>
        <div className="all-time-grid">
          <div>
            <span className="label">Total ingresado</span>
            <strong className="text-success">{money(allTime.deposits)}</strong>
          </div>
          <div>
            <span className="label">Total retirado</span>
            <strong className="text-danger">{allTime.withdrawals ? `-${money(allTime.withdrawals)}` : money(0)}</strong>
          </div>
          <div>
            <span className="label">Ahorro actual</span>
            <strong>{money(allTime.deposits - allTime.withdrawals)}</strong>
          </div>
          <div>
            <span className="label">Movimientos</span>
            <strong>
              {allTime.count} <small className="muted">({allTime.depositCount} ingresos · {allTime.withdrawalCount} retiros)</small>
            </strong>
          </div>
        </div>
      </section>
      )}

      <section className="card stagger" style={stagger(5)}>
        <div className="card-title">
          <h3>Ingresos vs. retiros</h3>
          <span className="small muted">{period === 'week' ? 'Por día' : isAll ? 'Por mes' : 'Por semana'}</span>
        </div>
        <IncomeBars key={`${stats.start}-${period}`} groups={barGroups} />
      </section>

      <section className="card stagger" style={stagger(6)}>
        <div className="card-title">
          <h3>¿Dónde está tu plata?</h3>
          <span className="small muted">Saldo actual por ubicación</span>
        </div>
        <LocationDonut key={String(effectiveGoal)} slices={slices} />
      </section>

      {effectiveGoal === 'all' && perGoal.length > 0 && (
        <section className="card stagger" style={stagger(5)}>
          <h3>Por meta</h3>
          <ul className="location-list">
            {perGoal.map((g) => (
              <li key={g.id}>
                <button className="link-row" onClick={() => setGoalId(g.id)}>
                  <span>{g.name}</span>
                  <span className="per-goal-values">
                    <strong>{money(g.closing)}</strong>
                    <span className={`small ${g.net > 0 ? 'text-success' : g.net < 0 ? 'text-danger' : 'muted'}`}>
                      {g.net === 0 ? 'sin cambios' : signedMoney(g.net, g.net < 0)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
