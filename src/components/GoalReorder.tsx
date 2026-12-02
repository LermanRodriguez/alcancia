import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Goal } from '../db/types';
import { Icon } from './Icon';

interface Drag {
  id: number;
  /** Posición Y (de página) donde quedaría el dedo si la tarjeta no se hubiera movido de su hueco actual. */
  originY: number;
  offset: number;
}

const EDGE = 90; // px del borde de la pantalla donde empieza el auto-scroll
const SCROLL_STEP = 12;

/**
 * Lista para reordenar metas arrastrando el asa ⠿ (dedo o mouse).
 * Las ancladas y las no ancladas se ordenan cada grupo por separado: una anclada siempre va arriba.
 */
export function GoalReorder({ goals, onChange }: { goals: Goal[]; onChange: (ids: number[]) => void }) {
  const [order, setOrderState] = useState<number[]>(() => goals.map((g) => g.id!));
  const orderRef = useRef(order);
  const setOrder = (list: number[]) => {
    orderRef.current = list;
    setOrderState(list);
  };
  const startOrder = useRef<number[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const items = useRef(new Map<number, HTMLLIElement>());
  const pointerY = useRef(0);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  const byId = new Map(goals.map((g) => [g.id!, g]));
  const ids = order.filter((id) => byId.has(id));

  // Mueve la tarjeta arrastrada si el dedo pasó la mitad de la vecina (solo dentro de su grupo).
  const update = (pageY: number) => {
    const d = dragRef.current;
    if (!d) return;
    let { originY } = d;
    const list = orderRef.current.filter((id) => byId.has(id));
    let index = list.indexOf(d.id);
    const pinned = !!byId.get(d.id)?.pinned;
    let changed = false;
    for (;;) {
      const offset = pageY - originY;
      const dir = offset > 0 ? 1 : -1;
      const neighborId = list[index + dir];
      if (neighborId === undefined || !!byId.get(neighborId)?.pinned !== pinned) break;
      const el = items.current.get(neighborId);
      if (!el) break;
      const h = el.getBoundingClientRect().height + gap(el);
      if (Math.abs(offset) < h / 2) break;
      list[index] = neighborId;
      list[index + dir] = d.id;
      index += dir;
      originY += dir * h; // el hueco de la tarjeta se movió una posición
      changed = true;
    }
    if (changed) setOrder(list);
    const next = { ...d, originY, offset: pageY - originY };
    dragRef.current = next;
    setDrag(next);
  };

  // Auto-scroll cuando el dedo se acerca al borde superior o inferior.
  useEffect(() => {
    if (!drag) return;
    const timer = window.setInterval(() => {
      const y = pointerY.current;
      const step = y < EDGE ? -SCROLL_STEP : y > window.innerHeight - EDGE ? SCROLL_STEP : 0;
      if (!step) return;
      const before = window.scrollY;
      window.scrollBy(0, step);
      if (window.scrollY !== before) update(y + window.scrollY);
    }, 16);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.id]);

  const end = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDrag(null);
    const list = orderRef.current;
    if (list.join() !== startOrder.current.join()) onChange(list);
  };

  const move = (id: number, dir: -1 | 1) => {
    const list = [...ids];
    const i = list.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= list.length || !!byId.get(list[j])?.pinned !== !!byId.get(id)?.pinned) return;
    [list[i], list[j]] = [list[j], list[i]];
    setOrder(list);
    onChange(list);
  };

  return (
    <ul className="reorder-list" aria-label="Arrastra para ordenar tus metas">
      {ids.map((id, index) => {
        const g = byId.get(id)!;
        const dragging = drag?.id === id;
        const prev = ids[index - 1];
        const nextId = ids[index + 1];
        const canUp = prev !== undefined && !!byId.get(prev)?.pinned === !!g.pinned;
        const canDown = nextId !== undefined && !!byId.get(nextId)?.pinned === !!g.pinned;
        return (
          <li
            key={id}
            ref={(el) => {
              if (el) items.current.set(id, el);
              else items.current.delete(id);
            }}
            className={`reorder-item ${dragging ? 'is-dragging' : ''}`}
            style={{ '--goal': g.color, transform: dragging ? `translateY(${drag.offset}px)` : undefined } as CSSProperties}
          >
            <span className="goal-avatar">{g.emoji}</span>
            <strong className="reorder-name">
              {g.pinned && (
                <span className="pin-badge" aria-label="Anclada">
                  📌
                </span>
              )}
              {g.name}
            </strong>
            <span className="reorder-arrows">
              <button type="button" className="icon-btn" disabled={!canUp} onClick={() => move(id, -1)} aria-label={`Subir ${g.name}`}>
                <Icon name="up" size={18} />
              </button>
              <button type="button" className="icon-btn" disabled={!canDown} onClick={() => move(id, 1)} aria-label={`Bajar ${g.name}`}>
                <Icon name="down" size={18} />
              </button>
            </span>
            <span
              className="reorder-handle"
              aria-hidden="true"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                pointerY.current = e.clientY;
                navigator.vibrate?.(15);
                startOrder.current = orderRef.current;
                const d = { id, originY: e.clientY + window.scrollY, offset: 0 };
                dragRef.current = d;
                setDrag(d);
              }}
              onPointerMove={(e) => {
                if (dragRef.current?.id !== id) return;
                pointerY.current = e.clientY;
                update(e.clientY + window.scrollY);
              }}
              onPointerUp={end}
              onPointerCancel={end}
              onLostPointerCapture={end}
            >
              <Icon name="grip" size={22} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function gap(el: HTMLElement): number {
  const parent = el.parentElement;
  return parent ? parseFloat(getComputedStyle(parent).rowGap) || 0 : 0;
}
