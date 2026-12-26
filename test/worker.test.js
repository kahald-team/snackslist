import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import worker from '../worker/index.js';

const ORIGIN = 'https://snacks.test';
const signedIn = { access: { aud: 'test' } };
const link = (id, store = 'vi-nsg') => `https://www.lottemart.vn/${store}/product/snack-${id}-p${id}`;
let month = 0;
let base;
let lotte;

/** A page in the shape Lotte Mart served in December 2026. */
function lottePage(data) {
  const detail = { queryKey: ['product', 'detail', 'nsg', 'vi', '1', ''], state: { data } };
  const reviews = { queryKey: ['product', 'reviewSummary'], state: { data: { ratingSummary: 5 } } };
  const json = JSON.stringify({ props: { pageProps: { dehydratedState: { queries: [reviews, detail] } } } });
  return new Response(`<script id="__NEXT_DATA__" type="application/json">${json}</script>`);
}

function product(overrides) {
  return {
    name: 'Snack', price: 10000, finalPrice: { originalAmount: 12000, amount: 10000 }, inStock: true,
    category: 'Virtual', imageUrl: 'https://www.lottemart.vn/media/catalog/product/1.jpg',
    categoryFullPath: ['Virtual cat / Giao 60 Phút', 'THỰC PHẨM KHÔ', 'THỰC PHẨM KHÔ / Bánh Kẹo'],
    ...overrides
  };
}

function redirected(path) {
  const response = new Response('<html></html>');
  Object.defineProperty(response, 'url', { value: `https://www.lottemart.vn${path}` });
  return response;
}

async function call(path, { method = 'GET', body, headers, ctx = signedIn } = {}) {
  const response = await worker.fetch(new Request(ORIGIN + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-lotte-view': 'summary', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env, ctx);
  return response;
}

async function ok(path, options) {
  const response = await call(path, options);
  const payload = await response.json();
  expect(payload.error, path).toBeUndefined();
  return payload;
}

async function setUp(names = 'An\nBình') {
  const period = await ok(`${base}/settings`, { method: 'PUT', body: { membersText: names, monthlyBudget: '300000' } });
  return period.members;
}

function saveCart(member, items) {
  return ok(`${base}/carts/${member.id}`, { method: 'PUT', body: { items } });
}

const draft = (id, unitPrice = 9000, category = 'Bánh Kẹo') => ({ url: link(id), name: `Món ${id}`, unitPrice, quantity: 1, category });

beforeEach(() => {
  month += 1;
  base = `/api/months/2031/${String(month).padStart(2, '0')}`;
  lotte = vi.fn(async () => lottePage(product()));
  vi.stubGlobal('fetch', lotte);
});

afterEach(() => { vi.unstubAllGlobals(); });

test('rejects requests without Cloudflare Access or from another site', async () => {
  expect((await call(base, { ctx: {} })).status).toBe(403);
  expect((await call('/api/extract', { method: 'POST', body: {}, ctx: {} })).status).toBe(403);
  expect((await call(base, { headers: { origin: 'https://evil.test' } })).status).toBe(403);
  expect((await call(base, { headers: { origin: ORIGIN } })).status).toBe(200);
});

test('extract reads price, aisle and image from the current Lotte page', async () => {
  const result = await ok('/api/extract', { method: 'POST', body: { url: link(1) } });
  expect(result).toMatchObject({ name: 'Snack', unitPrice: 10000, category: 'Bánh Kẹo', url: link(1) });
  expect(result.image).toMatch(/1\.jpg$/);

  lotte.mockResolvedValue(redirected('/vi-nsg/disabled-product/snack-1-p1'));
  const gone = await call('/api/extract', { method: 'POST', body: { url: link(1) } });
  expect(gone.status).toBe(422);
  expect((await gone.json()).error).toMatch(/ngừng bán/);
  expect((await call('/api/extract', { method: 'POST', body: { url: 'https://evil.test/product/x' } })).status).toBe(400);
});

test('a cart saved while prices are syncing is kept', async () => {
  const [an, binh] = await setUp();
  await saveCart(an, [draft(1)]);

  // Poll a flag: a promise resolved from the test cannot resume another Durable Object's request.
  let released = false;
  lotte.mockImplementation(async () => {
    while (!released) await new Promise((resolve) => { setTimeout(resolve, 5); });
    return lottePage(product());
  });
  const syncing = ok(`${base}/sync`, { method: 'POST', body: { urls: [link(1)] } });
  await vi.waitFor(() => expect(lotte).toHaveBeenCalled());
  await saveCart(binh, [draft(2)]);
  await saveCart(an, [draft(1), draft(3)]);
  released = true;

  const { priceUpdates } = await syncing;
  expect(priceUpdates).toHaveLength(1);
  const { items } = await ok(base);
  expect(items.map((item) => [item.url, item.unitPrice])).toEqual([
    [link(2), 9000], [link(1), 10000], [link(3), 9000]
  ]);
});

test('sync removes only products Lotte says are unavailable', async () => {
  const [an] = await setUp();
  await saveCart(an, [draft(1), draft(2), draft(3), draft(4)]);
  lotte.mockImplementation(async (url) => {
    if (url === link(1)) return new Response('<html>Bảo trì</html>');
    if (url === link(2)) return lottePage(product({ inStock: false }));
    if (url === link(3)) return redirected('/vi-nsg/disabled-product/snack-3-p3');
    return new Response('', { status: 503 });
  });
  const result = await ok(`${base}/sync`, { method: 'POST', body: { urls: [1, 2, 3, 4].map((id) => link(id)) } });
  expect(result.period.items.map((item) => item.url)).toEqual([link(1), link(4)]);
  expect(result.removedItems).toHaveLength(2);
  expect(result.errors.map(({ url }) => url)).toEqual([link(1), link(4)]);
});

test('Lotte reads are limited to small batches of links already in a cart', async () => {
  const [an] = await setUp();
  await saveCart(an, [draft(1)]);
  const tooMany = await call(`${base}/sync`, { method: 'POST', body: { urls: [1, 2, 3, 4, 5].map((id) => link(id)) } });
  expect(tooMany.status).toBe(400);
  const result = await ok(`${base}/sync`, { method: 'POST', body: { urls: [link(1), link(99)] } });
  expect(result.checkedProductCount).toBe(1);
  expect(lotte).toHaveBeenCalledTimes(1);
});

test('category backfill only fills items without an aisle', async () => {
  const [an] = await setUp();
  await saveCart(an, [draft(1, 9000, 'Khác'), draft(2, 9000, 'Đồ Uống')]);
  const period = await ok(`${base}/categories`, { method: 'POST', body: { urls: [link(1), link(2)] } });
  expect(period.items.map((item) => item.category)).toEqual(['Bánh Kẹo', 'Đồ Uống']);
});

test('locking stops edits except the short autosave, and pickup still works', async () => {
  const [an] = await setUp();
  const { items: [item] } = await saveCart(an, [draft(1)]);
  await ok(`${base}/settings`, { method: 'PUT', body: { membersText: 'An\nBình', monthlyBudget: 1, shoppingLocked: true } });

  const cart = { method: 'PUT', body: { items: [draft(1), draft(2)] } };
  expect((await call(`${base}/carts/${an.id}`, cart)).status).toBe(423);
  await ok(`${base}/carts/${an.id}`, { ...cart, headers: { 'x-lotte-lock-autosave': 'true' } });
  expect((await call(`${base}/items/${item.id}`, { method: 'DELETE' })).status).toBe(423);

  const pick = { method: 'PATCH', body: { itemIds: [item.id], picked: true } };
  expect((await call(`${base}/items`, { ...pick, headers: { 'x-lotte-view': 'shopping' } })).status).toBe(403);
  await ok(`${base}/items`, pick);
  const period = await ok(`${base}/items/${item.id}`, { method: 'PATCH', body: { delivered: true } });
  expect(period.items.find(({ id }) => id === item.id)).toMatchObject({ picked: true, delivered: true });
});

test('settings refuse to drop a member who has items', async () => {
  const [an] = await setUp();
  await saveCart(an, [draft(1)]);
  expect((await call(`${base}/settings`, { method: 'PUT', body: { membersText: 'Bình' } })).status).toBe(409);
});

test('open pages are told about changes, and months stay separate', async () => {
  const [an] = await setUp();
  const response = await call(`${base}/events`, { headers: { upgrade: 'websocket' } });
  expect(response.status).toBe(101);
  const messages = [];
  response.webSocket.accept();
  response.webSocket.addEventListener('message', ({ data }) => { messages.push(JSON.parse(data)); });
  await saveCart(an, [draft(1)]);
  await vi.waitFor(() => expect(messages).toEqual([{ type: 'period-change', action: 'cart-saved' }]));
  response.webSocket.close();
  expect((await ok('/api/months/2032/01')).items).toEqual([]);
});

test('exports an Excel file and rejects invalid months', async () => {
  const response = await call(`${base}/export`);
  expect(response.headers.get('content-disposition')).toContain('attendance_list.xlsx');
  expect(new Uint8Array(await response.arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
  expect((await call('/api/months/2031/13')).status).toBe(400);
});
