import { normalizeMoney, normalizeQuantity } from './money.js';
import { normalizeProductPayload } from './product.js';
import { buildWorkbook } from './xlsx.js';

export const DEFAULT_BUDGET = 200000;
const LOCK_AUTOSAVE_WINDOW_MS = 30000;

export function normalizePeriod(period, parsed, defaultBudget) {
  const now = new Date().toISOString();
  const source = period && typeof period === 'object' ? period : {};
  const monthlyBudget =
    normalizeMoney(source.monthlyBudget || source.budget) || defaultBudget || DEFAULT_BUDGET;
  const members = Array.isArray(source.members) ? source.members : [];
  const items = Array.isArray(source.items) ? source.items : [];
  const normalizedMembers = members
    .map((member) => ({
      id: String(member.id || crypto.randomUUID()),
      name: String(member.name || '').trim(),
      createdAt: member.createdAt || now,
      cartSavedAt: member.cartSavedAt || '',
    }))
    .filter((member) => member.name);
  const memberIds = new Set(normalizedMembers.map((member) => member.id));
  const legacySpecialIds = members
    .filter((member) => normalizeMoney(member.budgetOverride || member.monthlyBudget))
    .map((member) => String(member.id || ''));
  const specialBudgetMemberIds = (
    Array.isArray(source.specialBudgetMemberIds) ? source.specialBudgetMemberIds : legacySpecialIds
  )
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
    items: items
      .map((item) => ({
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
        updatedAt: item.updatedAt || item.addedAt || now,
      }))
      .filter((item) => item.url),
    createdAt: source.createdAt || now,
    updatedAt: source.updatedAt || now,
  };
}

function makePeriodKey(year, month) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function validatePeriodParts(yearValue, monthValue) {
  const year = Number(yearValue);
  const month = Number(monthValue);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12
  ) {
    throw Object.assign(new Error('Tháng không hợp lệ. URL cần có dạng /YYYY/MM.'), {
      statusCode: 400,
    });
  }
  return {
    year,
    month,
    key: makePeriodKey(year, month),
  };
}

export function periodPayload(period) {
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
        : period.monthlyBudget,
    })),
    items: period.items,
    updatedAt: period.updatedAt,
  };
}

export function normalizeNames(value) {
  const seen = new Set();
  const names = [];
  for (const rawName of String(value || '').split(/[\n,;]/)) {
    const name = String(rawName || '')
      .trim()
      .replace(/\s+/g, ' ');
    const key = name.toLowerCase();
    if (!name || seen.has(key)) {
      continue;
    }
    seen.add(key);
    names.push(name);
  }
  return names;
}

export function normalizeProductIdentity(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    const productId = parsed.pathname.match(/-(p\d+)\/?$/i)?.[1];
    if (productId) {
      return `lottemart:${productId.toLowerCase()}`;
    }
    const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();
    return `${parsed.hostname.toLowerCase()}${pathname}`;
  } catch {
    return String(value || '')
      .trim()
      .toLowerCase();
  }
}

export function buildMemberCartItems(
  existingItems,
  incomingItems,
  memberId,
  now = new Date().toISOString(),
) {
  const existingById = new Map(existingItems.map((item) => [item.id, item]));
  const existingByProduct = new Map(
    existingItems.map((item) => [normalizeProductIdentity(item.url), item]),
  );
  const savedItems = [];
  const savedByProduct = new Map();

  for (const source of incomingItems) {
    const product = normalizeProductPayload(source, source?.url);
    const productKey = normalizeProductIdentity(product.url);
    const existing =
      existingById.get(String(source?.id || '')) || existingByProduct.get(productKey);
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
      updatedAt: now,
    };
    savedItems.push(item);
    savedByProduct.set(productKey, item);
  }

  return savedItems;
}

export function buildAttendanceReport(period) {
  const label = `${String(period.month).padStart(2, '0')}/${period.year}`;
  const participantIds = new Set(period.items.map((item) => item.memberId).filter(Boolean));
  const participants = period.members.filter((member) => participantIds.has(member.id));
  const bordered = (value) => ({ value, style: 2 });

  const rows = [
    ['LG Electronics Development Viet Nam'],
    [{ value: `SWE1 TEAM ACTIVITIES ${label}`, style: 1 }],
    ['LIST OF PARTICIPANTS'],
    ['No', 'ID mail', 'Department', 'Remark'].map(bordered),
  ];
  participants.forEach((member, index) => {
    rows.push([bordered(index + 1), bordered(member.name), bordered('SWE1'), bordered('')]);
  });
  return buildWorkbook({
    sheetName: `SWE1 ${period.year}-${String(period.month).padStart(2, '0')}`,
    rows,
  });
}

export function isSummaryView(headers) {
  return headers.get('x-lotte-view') === 'summary';
}

export function canAutosaveLockedCart(period, headers, now = Date.now()) {
  if (!period.shoppingLocked || headers.get('x-lotte-lock-autosave') !== 'true') {
    return false;
  }
  const lockedAt = Date.parse(period.shoppingLockedAt || '');
  return (
    Number.isFinite(lockedAt) && now - lockedAt >= 0 && now - lockedAt <= LOCK_AUTOSAVE_WINDOW_MS
  );
}

/** Applies fetched Lotte results by link, so it is safe on carts saved while they were loading. */
export function applySyncResults(period, results, now = new Date().toISOString()) {
  const byUrl = new Map(results.map(({ url, result }) => [url, result]));
  const removedItems = [];
  const priceUpdates = [];

  period.items = period.items.flatMap((item) => {
    const result = byUrl.get(item.url);
    if (result?.status === 'out-of-stock') {
      removedItems.push({ id: item.id, name: item.name });
      return [];
    }
    const product = result?.product;
    if (!product?.unitPrice || product.unitPrice === item.unitPrice) {
      return [item];
    }
    priceUpdates.push({
      id: item.id,
      name: item.name,
      oldPrice: item.unitPrice,
      newPrice: product.unitPrice,
    });
    return [
      {
        ...item,
        unitPrice: product.unitPrice,
        name: product.name || item.name,
        image: product.image || item.image,
        category: hasCategory(product) ? product.category : item.category,
        updatedAt: now,
      },
    ];
  });

  return {
    syncedAt: now,
    checkedProductCount: results.length,
    priceUpdates,
    removedItems,
    errors: results
      .filter(({ result }) => result.status === 'error')
      .map(({ url, result }) => ({ url, message: result.message })),
  };
}

/** Fills in aisles for items that have none; returns whether anything changed. */
export function applyCategories(period, results, now = new Date().toISOString()) {
  const categories = new Map(
    results
      .filter(({ result }) => hasCategory(result.product))
      .map(({ url, result }) => [normalizeProductIdentity(url), result.product.category]),
  );
  let changed = false;
  for (const item of period.items) {
    const category = categories.get(normalizeProductIdentity(item.url));
    if (!category || hasCategory(item)) {
      continue;
    }
    item.category = category;
    item.updatedAt = now;
    changed = true;
  }
  return changed;
}

function hasCategory(value) {
  return Boolean(value?.category) && value.category !== 'Khác';
}
