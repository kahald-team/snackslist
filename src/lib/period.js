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
    let response;
    try {
      response = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json', 'x-lotte-view': route.view, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch {
      throw new Error('Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.');
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error || 'Không thể xử lý yêu cầu.');
    }
    return payload;
  }

  return {
    path,
    request,
    period: (suffix, options) => request(path(suffix), options),
    watch: (onChange) => watchPeriod(path('/events'), onChange)
  };
}

/** Calls onChange when the month changes, and whenever updates may have been missed. */
function watchPeriod(path, onChange) {
  let source;
  let retryTimer;

  function connect() {
    window.clearTimeout(retryTimer);
    source = new EventSource(path);
    source.addEventListener('open', onChange);
    source.addEventListener('period-change', onChange);
    source.addEventListener('error', () => {
      // The browser reconnects by itself unless the server answered with an error.
      if (source.readyState === EventSource.CLOSED) retryTimer = window.setTimeout(connect, 5000);
    });
  }

  function onVisible() {
    if (document.visibilityState !== 'visible') return;
    if (source.readyState === EventSource.CLOSED) connect();
    else onChange();
  }

  connect();
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    window.clearTimeout(retryTimer);
    document.removeEventListener('visibilitychange', onVisible);
    source.close();
  };
}

const LOTTE_BATCH_SIZE = 4;

/** The server checks a few Lotte links per request; this walks through all of them. */
export async function forEachLinkBatch(items, run) {
  const urls = [...new Set(items.map((item) => item.url))];
  for (let index = 0; index < urls.length; index += LOTTE_BATCH_SIZE) {
    const batch = urls.slice(index, index + LOTTE_BATCH_SIZE);
    await run(batch, Math.min(index + batch.length, urls.length), urls.length);
  }
}

export function totalCost(items) {
  return items.reduce((total, item) => total + item.unitPrice * item.quantity, 0);
}
