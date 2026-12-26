const views = ['shopping', 'summary', 'settings'];

export function pathFor(view, year, month) {
  return '/' + view + '/' + year + '/' + String(month).padStart(2, '0');
}

export function getRoute() {
  const [, view, year, month] = window.location.pathname.split('/');
  if (views.includes(view) && year && month) {
    return { view, year: Number(year), month: Number(month) };
  }

  const now = new Date();
  const route = { view: 'shopping', year: now.getFullYear(), month: now.getMonth() + 1 };
  window.history.replaceState(null, '', pathFor(route.view, route.year, route.month));
  return route;
}

export function createPeriodApi(route) {
  const path = (suffix = '', year = route.year, month = route.month) =>
    '/api/months/' + year + '/' + String(month).padStart(2, '0') + suffix;

  async function request(url, { method = 'GET', body, headers } = {}) {
    const response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', 'x-lotte-view': route.view, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error || 'Không thể xử lý yêu cầu.');
    }
    return payload;
  }

  return {
    path,
    request,
    period: (suffix, options) => request(path(suffix), options)
  };
}

export function totalCost(items) {
  return items.reduce((total, item) => total + item.unitPrice * item.quantity, 0);
}
