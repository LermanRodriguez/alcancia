// Pila de manejadores para el botón "atrás" de Android: el más reciente (p. ej. un modal) se atiende primero.
type Handler = () => void;
const stack: Handler[] = [];

export function pushBackHandler(handler: Handler): () => void {
  stack.push(handler);
  return () => {
    const i = stack.lastIndexOf(handler);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Devuelve true si algún manejador consumió el evento. */
export function handleBack(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top();
  return true;
}
