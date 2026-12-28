import { campaignRepository } from './campaign-data.js';
import { withTimeout } from './promotion-data.js';

export function mountDashboard(client) {
  const root = document.querySelector('#dashboard');
  const campaigns = campaignRepository(client);
  const format = new Intl.NumberFormat('es-AR');
  let revision = 0;

  async function count(query) {
    const { count, error } = await withTimeout(query);
    if (error) throw error;
    return count;
  }

  const queries = {
    customers: () => count(client.from('landing_customers').select('id', { count: 'exact', head: true })),
    promotions: async () => {
      const { data, error } = await withTimeout(client.rpc('landing_public_promotions'));
      if (error) throw error;
      return Array.isArray(data?.promotions) ? data.promotions.length : null;
    },
    campaigns: () => campaigns.count('draft'),
    products: () => count(client.from('landing_featured_products')
      .select('id', { count: 'exact', head: true }).eq('status', 'published')),
  };
  const indicators = [...root.querySelectorAll('[data-indicator]')];

  function reset() {
    ++revision;
    root.hidden = true;
    for (const indicator of indicators) indicator.textContent = '';
  }

  return {
    reset,
    setVisible(visible) {
      if (!visible && !root.hidden) reset();
      if (!visible || !root.hidden) return;
      root.hidden = false;
      const current = ++revision;

      for (const indicator of indicators) {
        indicator.textContent = 'Consultando…';
        void (async () => {
          let value;
          try {
            value = await queries[indicator.dataset.indicator]();
          } catch {
            // La consulta de un indicador puede fallar independientemente.
          }
          if (current !== revision) return;
          indicator.textContent = Number.isSafeInteger(value) && value >= 0
            ? format.format(value)
            : 'Sin datos: no se pudo consultar';
        })();
      }
    },
  };
}
