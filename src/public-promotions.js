import { serverClock } from './server-clock.js';

const refreshInterval = 5 * 60 * 1000;

function dateBound(value, unbounded) {
  if (value === null) return unbounded;
  return typeof value === 'string' ? Date.parse(value) : NaN;
}

async function readSnapshot(client, signal, rpc, key) {
  const sent = performance.now();
  const { data, error } = await client.rpc(rpc).abortSignal(signal);
  signal.throwIfAborted();
  const clock = serverClock(data?.server_now, sent);
  const sampled = Date.parse(data?.server_now);
  const scheduled = dateBound(data?.next_start_at, Infinity);
  const nextStart = scheduled >= sampled ? scheduled : Infinity;
  if (error || !Array.isArray(data?.[key])) {
    throw new Error('Respuesta de publicaciones inválida.');
  }

  const rows = [];
  for (const row of data[key]) {
    const start = dateBound(row?.starts_at, -Infinity);
    const end = dateBound(row?.ends_at, Infinity);
    if (start <= sampled && sampled < end) rows.push({ row, end });
  }
  return { clock, nextStart, rows };
}

export function watchPromotions(client, render, initialSignal) {
  return watchPublicEntries(client, render, initialSignal, 'landing_public_promotions', 'promotions');
}

export function watchPublicEntries(client, render, initialSignal, rpc, key) {
  let snapshot;
  let request;
  let timer;
  let nextRefresh;
  let visible = !document.hidden;

  function paint() {
    if (!snapshot) {
      render([]);
      return;
    }
    const now = snapshot.clock.latest();
    render(snapshot.rows.filter(({ end }) => end > now).map(({ row }) => row));
  }

  function refreshDelay() {
    if (request) return Infinity;
    let delay = nextRefresh - performance.now();
    if (snapshot) {
      const { clock, nextStart, rows } = snapshot;
      // Consultar cuando el límite ya pasó con certeza. Se puede retirar la
      // tarjeta antes, si el límite superior indica que ya pudo vencer.
      const now = clock.earliest();
      delay = Math.min(delay, nextStart - now + 1);
      for (const { end } of rows) delay = Math.min(delay, end - now + 1);
    }
    return delay;
  }

  function schedule() {
    clearTimeout(timer);
    if (!visible) return;

    let delay = refreshDelay();
    if (snapshot) {
      const now = snapshot.clock.latest();
      for (const { end } of snapshot.rows) {
        if (end > now) delay = Math.min(delay, end - now);
      }
    }
    if (Number.isFinite(delay)) {
      timer = setTimeout(() => {
        paint();
        if (refreshDelay() <= 0) void refresh();
        else schedule();
      }, Math.max(0, Math.ceil(delay)));
    }
  }

  async function refresh(deadline = AbortSignal.timeout(5000)) {
    if (!visible || request) return;
    const controller = new AbortController();
    request = controller;
    schedule();
    try {
      const result = await readSnapshot(client, AbortSignal.any([controller.signal, deadline]), rpc, key);
      if (!controller.signal.aborted) snapshot = result;
    } catch {
      if (!controller.signal.aborted) snapshot = undefined;
    } finally {
      if (request === controller) {
        request = undefined;
        nextRefresh = performance.now() + refreshInterval;
        paint();
        schedule();
      }
    }
  }

  function suspend() {
    visible = false;
    clearTimeout(timer);
    request?.abort();
    request = undefined;
    snapshot = undefined;
    paint();
  }

  function resume() {
    if (document.hidden || visible) return;
    visible = true;
    void refresh();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else resume();
  });
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', resume);

  return refresh(initialSignal);
}
