// El servidor tomó la muestra entre el envío y la recepción. El reloj
// monotónico evita depender de la hora configurada en el navegador.
export function serverClock(value, sent, received = performance.now()) {
  const sampled = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(sampled)) throw new Error('Hora del servidor inválida.');
  return {
    earliest: () => sampled + (performance.now() - received),
    latest: () => sampled + (performance.now() - sent) + 1,
  };
}
