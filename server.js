const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { normalizeMoney, normalizeQuantity } = require('./server/money');
const {
  extractProductFromHtml,
  fetchProduct,
  normalizeProductPayload,
  syncProduct,
  validateLotteUrl
} = require('./server/product');
const { buildWorkbook } = require('./server/xlsx');

const ROOT_DIR = __dirname;
const STATIC_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'list.json');
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '0.0.0.0';
const DEFAULT_BUDGET = 200000;
const MAX_BODY_BYTES = 1024 * 1024;
const LOCK_AUTOSAVE_WINDOW_MS = 30000;
const sseClients = new Map();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function createInitialState() {
  return {
    settings: {
      monthlyBudget: DEFAULT_BUDGET
    },
    periods: {},
    updatedAt: new Date().toISOString()
  };
}

function ensureDataFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    writeState(createInitialState());
  }
}

function normalizeState(state) {
  const now = new Date().toISOString();
  const source = state && typeof state === 'object' ? state : createInitialState();
  const next = {
    settings: source.settings && typeof source.settings === 'object' ? source.settings : {},
    periods: source.periods && typeof source.periods === 'object' ? source.periods : {},
    updatedAt: source.updatedAt || now
  };

  next.settings.monthlyBudget = normalizeMoney(next.settings.monthlyBudget) || DEFAULT_BUDGET;

  if ((Array.isArray(source.members) && source.members.length) || (Array.isArray(source.items) && source.items.length)) {
    const key = currentPeriodKey();
    next.periods[key] = {
      key,
      monthlyBudget: next.settings.monthlyBudget,
      members: source.members || [],
      items: source.items || [],
      createdAt: source.createdAt || now,
      updatedAt: source.updatedAt || now
    };
  }

  const normalizedPeriods = {};
  for (const [key, period] of Object.entries(next.periods)) {
    const parsed = parsePeriodKey(key);
    if (!parsed) {
      continue;
    }
    normalizedPeriods[parsed.key] = normalizePeriod(period, parsed, next.settings.monthlyBudget);
  }
  next.periods = normalizedPeriods;

  return next;
}

function normalizePeriod(period, parsed, defaultBudget) {
  const now = new Date().toISOString();
  const source = period && typeof period === 'object' ? period : {};
  const monthlyBudget = normalizeMoney(source.monthlyBudget || source.budget) || defaultBudget || DEFAULT_BUDGET;
  const members = Array.isArray(source.members) ? source.members : [];
  const items = Array.isArray(source.items) ? source.items : [];
  const normalizedMembers = members.map((member) => ({
    id: String(member.id || crypto.randomUUID()),
    name: String(member.name || '').trim(),
    createdAt: member.createdAt || now,
    cartSavedAt: member.cartSavedAt || ''
  })).filter((member) => member.name);
  const memberIds = new Set(normalizedMembers.map((member) => member.id));
  const legacySpecialIds = members
    .filter((member) => normalizeMoney(member.budgetOverride || member.monthlyBudget))
    .map((member) => String(member.id || ''));
  const specialBudgetMemberIds = (Array.isArray(source.specialBudgetMemberIds)
    ? source.specialBudgetMemberIds
    : legacySpecialIds)
    .map((id) => String(id || ''))
    .filter((id) => memberIds.has(id));
  const legacySpecialBudget = members
    .map((member) => normalizeMoney(member.budgetOverride || member.monthlyBudget))
    .find(Boolean);
  const shoppingLocked = Boolean(source.shoppingLocked || source.locked || source.finalized);

  return {
    key: parsed.key,
    year: parsed.year,
    month: parsed.month,
    monthlyBudget,
    specialMonthlyBudget: specialBudgetMemberIds.length
      ? normalizeMoney(source.specialMonthlyBudget || source.specialBudget || legacySpecialBudget)
      : 0,
    specialBudgetMemberIds,
    shoppingLocked,
    shoppingLockedAt: shoppingLocked ? source.shoppingLockedAt || source.updatedAt || now : '',
    members: normalizedMembers,
    items: items.map((item) => ({
      id: String(item.id || crypto.randomUUID()),
      memberId: String(item.memberId || ''),
      name: String(item.name || '').trim() || 'Sản phẩm Lotte Mart',
      url: String(item.url || '').trim(),
      image: String(item.image || '').trim(),
      category: String(item.category || '').trim() || 'Khác',
      unitPrice: normalizeMoney(item.unitPrice),
      quantity: normalizeQuantity(item.quantity),
      picked: Boolean(item.picked || item.purchased),
      delivered: Boolean(item.delivered),
      addedAt: item.addedAt || now,
      updatedAt: item.updatedAt || item.addedAt || now
    })).filter((item) => item.url),
    createdAt: source.createdAt || now,
    updatedAt: source.updatedAt || now
  };
}

function readState() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return normalizeState(JSON.parse(raw));
  } catch (error) {
    console.error('Could not read data file. Recreating it.', error);
    const fallback = createInitialState();
    writeState(fallback);
    return fallback;
  }
}

function writeState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const normalized = normalizeState({
    ...state,
    updatedAt: new Date().toISOString()
  });
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(normalized, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
  return normalized;
}

function currentPeriodKey() {
  const now = new Date();
  return makePeriodKey(now.getFullYear(), now.getMonth() + 1);
}

function makePeriodKey(year, month) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function parsePeriodKey(key) {
  const match = String(key || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return null;
  }
  return validatePeriodParts(match[1], match[2]);
}

function validatePeriodParts(yearValue, monthValue) {
  const year = Number(yearValue);
  const month = Number(monthValue);
  if (!Number.isInteger(year) || !Number.isInteger(month) || year < 2000 || year > 2100 || month < 1 || month > 12) {
    throw Object.assign(new Error('Tháng không hợp lệ. URL cần có dạng /YYYY/MM.'), { statusCode: 400 });
  }
  return {
    year,
    month,
    key: makePeriodKey(year, month)
  };
}

function getOrCreatePeriod(state, parsed) {
  if (!state.periods[parsed.key]) {
    state.periods[parsed.key] = normalizePeriod({}, parsed, state.settings.monthlyBudget);
  }
  return state.periods[parsed.key];
}

function periodPayload(period) {
  const specialMemberIds = new Set(period.specialBudgetMemberIds || []);
  return {
    key: period.key,
    year: period.year,
    month: period.month,
    label: `${String(period.month).padStart(2, '0')}/${period.year}`,
    monthlyBudget: period.monthlyBudget,
    specialMonthlyBudget: period.specialMonthlyBudget,
    specialBudgetMemberIds: period.specialBudgetMemberIds,
    shoppingLocked: Boolean(period.shoppingLocked),
    shoppingLockedAt: period.shoppingLockedAt || '',
    members: period.members.map((member) => ({
      ...member,
      budget: specialMemberIds.has(member.id)
        ? period.specialMonthlyBudget || period.monthlyBudget
        : period.monthlyBudget
    })),
    items: period.items,
    updatedAt: period.updatedAt
  };
}

function normalizeMemberNames(body) {
  const source = Array.isArray(body.members)
    ? body.members.join('\n')
    : String(body.membersText || body.names || '');
  const seen = new Set();
  const names = [];
  for (const rawName of source.split(/[\n,;]/)) {
    const name = String(rawName || '').trim().replace(/\s+/g, ' ');
    const key = name.toLowerCase();
    if (!name || seen.has(key)) {
      continue;
    }
    seen.add(key);
    names.push(name);
  }
  return names;
}

function normalizeNames(value) {
  const seen = new Set();
  const names = [];
  for (const rawName of String(value || '').split(/[\n,;]/)) {
    const name = String(rawName || '').trim().replace(/\s+/g, ' ');
    const key = name.toLowerCase();
    if (!name || seen.has(key)) {
      continue;
    }
    seen.add(key);
    names.push(name);
  }
  return names;
}

function normalizeProductIdentity(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    const productId = parsed.pathname.match(/-(p\d+)\/?$/i)?.[1];
    if (productId) {
      return `lottemart:${productId.toLowerCase()}`;
    }
    const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return `${parsed.hostname.toLowerCase()}${pathname}`;
  } catch {
    return String(value || '').trim().toLowerCase();
  }
}

function buildMemberCartItems(existingItems, incomingItems, memberId, now = new Date().toISOString()) {
  const existingById = new Map(existingItems.map((item) => [item.id, item]));
  const existingByProduct = new Map(existingItems.map((item) => [normalizeProductIdentity(item.url), item]));
  const savedItems = [];
  const savedByProduct = new Map();

  for (const source of incomingItems) {
    const product = normalizeProductPayload(source, source?.url);
    const productKey = normalizeProductIdentity(product.url);
    const existing = existingById.get(String(source?.id || '')) || existingByProduct.get(productKey);
    const duplicate = savedByProduct.get(productKey);
    const quantity = normalizeQuantity(source?.quantity);

    if (duplicate) {
      duplicate.quantity = normalizeQuantity(duplicate.quantity + quantity);
      duplicate.updatedAt = now;
      continue;
    }

    const item = {
      id: existing?.id || crypto.randomUUID(),
      memberId,
      name: product.name,
      url: product.url,
      image: product.image,
      category: product.category || 'Khác',
      unitPrice: product.unitPrice,
      quantity,
      picked: Boolean(existing?.picked),
      delivered: Boolean(existing?.delivered),
      addedAt: existing?.addedAt || now,
      updatedAt: now
    };
    savedItems.push(item);
    savedByProduct.set(productKey, item);
  }

  return savedItems;
}

function buildAttendanceReport(period) {
  const label = `${String(period.month).padStart(2, '0')}/${period.year}`;
  const participantIds = new Set(period.items.map((item) => item.memberId).filter(Boolean));
  const participants = period.members.filter((member) => participantIds.has(member.id));
  const bordered = (value) => ({ value, style: 2 });

  const rows = [
    ['LG Electronics Development Viet Nam'],
    [{ value: `SWE1 TEAM ACTIVITIES ${label}`, style: 1 }],
    ['LIST OF PARTICIPANTS'],
    ['No', 'ID mail', 'Department', 'Remark'].map(bordered)
  ];
  participants.forEach((member, index) => {
    rows.push([
      bordered(index + 1),
      bordered(member.name),
      bordered('SWE1'),
      bordered('')
    ]);
  });
  return buildWorkbook({
    sheetName: `SWE1 ${period.year}-${String(period.month).padStart(2, '0')}`,
    rows
  });
}

async function syncPeriodProducts(period) {
  // The same product ID can have different prices across Lotte storefronts.
  const urls = [...new Set(period.items.map((item) => item.url))];
  const updates = new Map();
  const outOfStock = new Set();
  const errors = [];

  for (let index = 0; index < urls.length; index += 4) {
    const batch = urls.slice(index, index + 4);
    const results = await Promise.all(batch.map(async (url) => ({
      url,
      result: await syncProduct(url)
    })));

    for (const { url, result } of results) {
      if (result.status === 'out-of-stock') {
        outOfStock.add(url);
        continue;
      }
      if (result.status === 'ok') {
        updates.set(url, result.product);
        continue;
      }
      errors.push({ url, message: result.message });
    }
  }

  const removedItems = [];
  const priceUpdates = [];
  const nextItems = [];
  const now = new Date().toISOString();

  for (const item of period.items) {
    if (outOfStock.has(item.url)) {
      removedItems.push({ id: item.id, name: item.name });
      continue;
    }
    const update = updates.get(item.url);
    if (update && update.unitPrice && update.unitPrice !== item.unitPrice) {
      priceUpdates.push({
        id: item.id,
        name: item.name,
        oldPrice: item.unitPrice,
        newPrice: update.unitPrice
      });
      nextItems.push({
        ...item,
        unitPrice: update.unitPrice,
        name: update.name || item.name,
        image: update.image || item.image,
        category: update.category || item.category,
        updatedAt: now
      });
      continue;
    }
    nextItems.push(item);
  }

  period.items = nextItems;

  return {
    syncedAt: now,
    checkedProductCount: urls.length,
    priceUpdates,
    removedItems,
    outOfStockCount: outOfStock.size,
    errors
  };
}

async function backfillPeriodCategories(period) {
  const unresolvedItems = period.items.filter((item) => !item.category || item.category === 'Khác');
  const urls = [...new Map(unresolvedItems.map((item) => [
    normalizeProductIdentity(item.url),
    item.url
  ])).values()];
  let changed = false;

  for (let index = 0; index < urls.length; index += 4) {
    const products = await Promise.all(urls.slice(index, index + 4).map(async (url) => {
      try {
        return await fetchProduct(url);
      } catch (error) {
        console.error(`Could not resolve category for ${url}`, error.message);
        return null;
      }
    }));

    for (const product of products) {
      if (!product?.category || product.category === 'Khác') {
        continue;
      }
      const productKey = normalizeProductIdentity(product.url);
      for (const item of period.items) {
        if (normalizeProductIdentity(item.url) !== productKey) {
          continue;
        }
        item.category = product.category;
        item.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
  }

  return changed;
}

function shoppingLockedError(res) {
  sendError(res, 423, 'Danh sách shopping đã được chốt. Không thể thêm, sửa hoặc xoá sản phẩm.');
}

function isSummaryView(req) {
  return req.headers['x-lotte-view'] === 'summary';
}

function requireSummaryView(req, res) {
  if (isSummaryView(req)) {
    return true;
  }
  sendError(res, 403, 'Chỉ trang mua hàng mới có quyền cập nhật trạng thái đã lấy.');
  return false;
}

function canAutosaveLockedCart(period, req, now = Date.now()) {
  if (!period.shoppingLocked || req.headers['x-lotte-lock-autosave'] !== 'true') {
    return false;
  }
  const lockedAt = Date.parse(period.shoppingLockedAt || '');
  return Number.isFinite(lockedAt) && now - lockedAt >= 0 && now - lockedAt <= LOCK_AUTOSAVE_WINDOW_MS;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

function sendError(res, status, message, details) {
  sendJson(res, status, {
    error: message,
    details
  });
}

function sendSse(res, event, payload) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function handlePeriodEvents(req, res, periodKey) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no'
  });
  res.write(': connected\n\n');
  sendSse(res, 'ready', { periodKey, at: new Date().toISOString() });

  if (!sseClients.has(periodKey)) {
    sseClients.set(periodKey, new Set());
  }
  const clients = sseClients.get(periodKey);
  clients.add(res);

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
    if (!clients.size) {
      sseClients.delete(periodKey);
    }
  });
}

function broadcastPeriodChange(periodKey, action) {
  const clients = sseClients.get(periodKey);
  if (!clients?.size) {
    return;
  }

  const payload = {
    periodKey,
    action,
    at: new Date().toISOString()
  };
  for (const client of clients) {
    sendSse(client, 'period-change', payload);
  }
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let body = '';
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body is too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error('JSON không hợp lệ.'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, requestUrl) {
  try {
    if (req.method === 'GET' && requestUrl.pathname === '/api/state') {
      sendJson(res, 200, readState());
      return;
    }

    if (req.method === 'POST' && requestUrl.pathname === '/api/extract') {
      const body = await readRequestBody(req);
      const product = await fetchProduct(body.url);
      sendJson(res, 200, product);
      return;
    }

    const periodMatch = requestUrl.pathname.match(/^\/api\/months\/(\d{4})\/(\d{1,2})(?:\/([^/]+)(?:\/([^/]+))?)?$/);
    if (periodMatch) {
      await handlePeriodApi(req, res, periodMatch);
      return;
    }

    sendError(res, 404, 'API không tồn tại.');
  } catch (error) {
    const status = error.statusCode || 500;
    const details = status >= 500 ? undefined : error.message;
    console.error(error);
    sendError(res, status, status >= 500 ? 'Có lỗi server. Vui lòng thử lại.' : error.message, details);
  }
}

async function handlePeriodApi(req, res, match) {
  const parsed = validatePeriodParts(match[1], match[2]);
  const section = match[3] || '';
  const resourceId = match[4] || '';

  if (req.method === 'GET' && section === 'events' && !resourceId) {
    handlePeriodEvents(req, res, parsed.key);
    return;
  }

  const state = readState();
  const period = getOrCreatePeriod(state, parsed);

  if (req.method === 'GET' && !section) {
    sendJson(res, 200, periodPayload(period));
    return;
  }

  if (req.method === 'GET' && section === 'export' && !resourceId) {
    const buffer = buildAttendanceReport(period);
    const filename = `SWE1_${parsed.year}-${String(parsed.month).padStart(2, '0')}_attendance_list.xlsx`;
    res.writeHead(200, {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${filename}"`,
      'content-length': buffer.length,
      'cache-control': 'no-store'
    });
    res.end(buffer);
    return;
  }

  if (req.method === 'POST' && section === 'sync' && !resourceId) {
    if (!requireSummaryView(req, res)) {
      return;
    }
    const result = await syncPeriodProducts(period);
    period.updatedAt = new Date().toISOString();
    const savedPeriod = writeState(state).periods[period.key];
    sendJson(res, 200, { period: periodPayload(savedPeriod), ...result });
    broadcastPeriodChange(period.key, 'sync');
    return;
  }

  if (req.method === 'POST' && section === 'categories' && !resourceId) {
    const changed = await backfillPeriodCategories(period);
    if (!changed) {
      sendJson(res, 200, periodPayload(period));
      return;
    }
    period.updatedAt = new Date().toISOString();
    const savedPeriod = writeState(state).periods[period.key];
    sendJson(res, 200, periodPayload(savedPeriod));
    broadcastPeriodChange(period.key, 'categories-updated');
    return;
  }

  if (req.method === 'PUT' && section === 'settings' && !resourceId) {
    const body = await readRequestBody(req);
    const names = normalizeMemberNames(body);
    const specialMemberNames = normalizeNames(body.specialMembersText);
    if (!names.length) {
      sendError(res, 400, 'Vui lòng nhập ít nhất một thành viên.');
      return;
    }

    const existingByName = new Map(period.members.map((member) => [member.name.toLowerCase(), member]));
    const nextMembers = names.map((name) => {
      const existing = existingByName.get(name.toLowerCase());
      return existing || {
        id: crypto.randomUUID(),
        name,
        createdAt: new Date().toISOString()
      };
    });
    const nextIds = new Set(nextMembers.map((member) => member.id));
    const removedWithItems = period.members
      .filter((member) => !nextIds.has(member.id))
      .filter((member) => period.items.some((item) => item.memberId === member.id));

    if (removedWithItems.length) {
      sendError(res, 409, `Không thể xoá ${removedWithItems.map((member) => member.name).join(', ')} vì đã có sản phẩm trong tháng này.`);
      return;
    }

    const membersByName = new Map(nextMembers.map((member) => [member.name.toLowerCase(), member]));
    const unknownSpecialMembers = specialMemberNames.filter((name) => !membersByName.has(name.toLowerCase()));
    if (unknownSpecialMembers.length) {
      sendError(res, 400, `Thành viên có budget đặc biệt chưa có trong danh sách chung: ${unknownSpecialMembers.join(', ')}.`);
      return;
    }

    const specialMonthlyBudget = normalizeMoney(body.specialMonthlyBudget);
    if (specialMemberNames.length && !specialMonthlyBudget) {
      sendError(res, 400, 'Vui lòng nhập budget đặc biệt hợp lệ.');
      return;
    }

    period.monthlyBudget = normalizeMoney(body.monthlyBudget) || DEFAULT_BUDGET;
    period.specialMonthlyBudget = specialMemberNames.length ? specialMonthlyBudget : 0;
    period.specialBudgetMemberIds = specialMemberNames
      .map((name) => membersByName.get(name.toLowerCase()).id);
    const wasShoppingLocked = period.shoppingLocked;
    period.shoppingLocked = Boolean(body.shoppingLocked);
    if (period.shoppingLocked && !wasShoppingLocked) {
      period.shoppingLockedAt = new Date().toISOString();
    } else if (!period.shoppingLocked) {
      period.shoppingLockedAt = '';
    }
    period.members = nextMembers;
    period.updatedAt = new Date().toISOString();
    const savedPeriod = writeState(state).periods[period.key];
    sendJson(res, 200, periodPayload(savedPeriod));
    broadcastPeriodChange(period.key, 'settings');
    return;
  }

  if (req.method === 'POST' && section === 'items' && !resourceId) {
    if (period.shoppingLocked) {
      shoppingLockedError(res);
      return;
    }
    const body = await readRequestBody(req);
    const member = period.members.find((entry) => entry.id === String(body.memberId || ''));
    if (!member) {
      sendError(res, 400, 'Vui lòng chọn thành viên trước khi thêm sản phẩm.');
      return;
    }
    const product = body.product && typeof body.product === 'object'
      ? normalizeProductPayload(body.product, body.url)
      : await fetchProduct(body.url);
    const quantity = normalizeQuantity(body.quantity);
    const productKey = normalizeProductIdentity(product.url);
    const existingItem = period.items.find((item) => (
      item.memberId === member.id
      && normalizeProductIdentity(item.url) === productKey
    ));
    const now = new Date().toISOString();

    if (existingItem) {
      existingItem.name = product.name;
      existingItem.url = product.url;
      existingItem.image = product.image;
      existingItem.category = product.category || 'Khác';
      existingItem.unitPrice = product.unitPrice;
      existingItem.quantity = normalizeQuantity(existingItem.quantity + quantity);
      existingItem.picked = false;
      existingItem.updatedAt = now;
    } else {
      period.items.push({
        id: crypto.randomUUID(),
        memberId: member.id,
        name: product.name,
        url: product.url,
        image: product.image,
        category: product.category || 'Khác',
        unitPrice: product.unitPrice,
        quantity,
        picked: false,
        delivered: false,
        addedAt: now,
        updatedAt: now
      });
    }
    period.updatedAt = new Date().toISOString();
    const savedPeriod = writeState(state).periods[period.key];
    sendJson(res, existingItem ? 200 : 201, periodPayload(savedPeriod));
    broadcastPeriodChange(period.key, existingItem ? 'item-merged' : 'item-created');
    return;
  }

  if (req.method === 'PUT' && section === 'carts' && resourceId) {
    const body = await readRequestBody(req);
    if (!Array.isArray(body.items)) {
      sendError(res, 400, 'Giỏ hàng không hợp lệ.');
      return;
    }

    // Autosaves can arrive together after locking, so merge against the latest disk state.
    const latestState = readState();
    const latestPeriod = getOrCreatePeriod(latestState, parsed);
    if (latestPeriod.shoppingLocked && !canAutosaveLockedCart(latestPeriod, req)) {
      shoppingLockedError(res);
      return;
    }
    const member = latestPeriod.members.find((entry) => entry.id === resourceId);
    if (!member) {
      sendError(res, 404, 'Không tìm thấy thành viên.');
      return;
    }

    const existingItems = latestPeriod.items.filter((item) => item.memberId === member.id);
    const now = new Date().toISOString();
    const savedItems = buildMemberCartItems(existingItems, body.items, member.id, now);

    latestPeriod.items = latestPeriod.items
      .filter((item) => item.memberId !== member.id)
      .concat(savedItems);
    member.cartSavedAt = now;
    latestPeriod.updatedAt = now;
    const savedPeriod = writeState(latestState).periods[latestPeriod.key];
    sendJson(res, 200, periodPayload(savedPeriod));
    broadcastPeriodChange(latestPeriod.key, 'cart-saved');
    return;
  }

  if (section === 'items' && !resourceId && req.method === 'PATCH') {
    if (!requireSummaryView(req, res)) {
      return;
    }
    const body = await readRequestBody(req);
    const itemIds = Array.isArray(body.itemIds)
      ? [...new Set(body.itemIds.map((id) => String(id || '')).filter(Boolean))]
      : [];
    if (!itemIds.length || body.picked === undefined) {
      sendError(res, 400, 'Danh sách sản phẩm hoặc trạng thái đã lấy không hợp lệ.');
      return;
    }

    const ids = new Set(itemIds);
    const matchedItems = period.items.filter((item) => ids.has(item.id));
    if (matchedItems.length !== ids.size) {
      sendError(res, 404, 'Không tìm thấy một hoặc nhiều sản phẩm.');
      return;
    }

    const now = new Date().toISOString();
    for (const item of matchedItems) {
      item.picked = Boolean(body.picked);
      item.updatedAt = now;
    }
    period.updatedAt = now;
    const savedPeriod = writeState(state).periods[period.key];
    sendJson(res, 200, periodPayload(savedPeriod));
    broadcastPeriodChange(period.key, 'picked-batch-updated');
    return;
  }

  if (section === 'items' && resourceId && req.method === 'PATCH') {
    const body = await readRequestBody(req);
    const item = period.items.find((entry) => entry.id === resourceId);
    if (!item) {
      sendError(res, 404, 'Không tìm thấy sản phẩm.');
      return;
    }
    if (period.shoppingLocked && (body.quantity !== undefined || body.memberId !== undefined)) {
      shoppingLockedError(res);
      return;
    }
    if (body.quantity !== undefined) {
      item.quantity = normalizeQuantity(body.quantity);
    }
    if (body.memberId !== undefined) {
      const member = period.members.find((entry) => entry.id === String(body.memberId));
      if (!member) {
        sendError(res, 400, 'Thành viên không hợp lệ.');
        return;
      }
      item.memberId = member.id;
    }
    if (body.picked !== undefined) {
      if (!requireSummaryView(req, res)) {
        return;
      }
      item.picked = Boolean(body.picked);
    }
    if (body.delivered !== undefined) {
      item.delivered = Boolean(body.delivered);
    }
    item.updatedAt = new Date().toISOString();
    period.updatedAt = new Date().toISOString();
    const savedPeriod = writeState(state).periods[period.key];
    sendJson(res, 200, periodPayload(savedPeriod));
    let action = 'item-updated';
    if (body.picked !== undefined) {
      action = 'picked-updated';
    } else if (body.delivered !== undefined) {
      action = 'delivered-updated';
    }
    broadcastPeriodChange(period.key, action);
    return;
  }

  if (section === 'items' && resourceId && req.method === 'DELETE') {
    if (period.shoppingLocked) {
      shoppingLockedError(res);
      return;
    }
    period.items = period.items.filter((item) => item.id !== resourceId);
    period.updatedAt = new Date().toISOString();
    const savedPeriod = writeState(state).periods[period.key];
    sendJson(res, 200, periodPayload(savedPeriod));
    broadcastPeriodChange(period.key, 'item-deleted');
    return;
  }

  sendError(res, 404, 'API tháng không tồn tại.');
}

function serveStatic(req, res, requestUrl) {
  const requestedPath = requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname;
  const decodedPath = decodeURIComponent(requestedPath);
  const filePath = path.resolve(STATIC_DIR, `.${decodedPath}`);
  if (!filePath.startsWith(`${STATIC_DIR}${path.sep}`) && filePath !== STATIC_DIR) {
    sendError(res, 403, 'Không có quyền truy cập file này.');
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      if (error.code === 'ENOENT' && !path.extname(filePath)) {
        const isAppRoute = /^\/(settings|shopping|summary)\/\d{4}\/\d{1,2}\/?$/.test(requestUrl.pathname);
        if (!isAppRoute) {
          sendError(res, 404, 'Không tìm thấy trang.');
          return;
        }
        fs.readFile(path.join(STATIC_DIR, 'index.html'), (fallbackError, fallbackData) => {
          if (fallbackError) {
            sendError(res, 404, 'Không tìm thấy trang.');
            return;
          }
          res.writeHead(200, {
            'content-type': MIME_TYPES['.html'],
            'cache-control': 'no-store'
          });
          res.end(fallbackData);
        });
        return;
      }
      sendError(res, error.code === 'ENOENT' ? 404 : 500, error.code === 'ENOENT' ? 'Không tìm thấy trang.' : 'Không đọc được file.');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME_TYPES[ext] || 'application/octet-stream',
      'cache-control': 'no-store'
    });
    res.end(data);
  });
}

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const values of Object.values(interfaces)) {
    for (const details of values || []) {
      if (details.family === 'IPv4' && !details.internal) {
        addresses.push(details.address);
      }
    }
  }
  return addresses;
}

function createServer() {
  ensureDataFile();
  return http.createServer((req, res) => {
    const requestUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (requestUrl.pathname.startsWith('/api/')) {
      handleApi(req, res, requestUrl);
      return;
    }
    serveStatic(req, res, requestUrl);
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`Lotte team cart is running at http://localhost:${PORT}`);
    for (const address of getLanAddresses()) {
      console.log(`LAN: http://${address}:${PORT}`);
    }
  });
}

module.exports = {
  buildAttendanceReport,
  buildMemberCartItems,
  canAutosaveLockedCart,
  createInitialState,
  createServer,
  extractProductFromHtml,
  isSummaryView,
  normalizeMoney,
  normalizePeriod,
  normalizeProductIdentity,
  syncPeriodProducts,
  validateLotteUrl
};
