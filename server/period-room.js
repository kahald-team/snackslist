import { errorResponse, HttpError, json, readJson } from './http.js';
import { normalizeMoney, normalizeQuantity } from './money.js';
import {
  applyCategories,
  applySyncResults,
  buildAttendanceReport,
  buildMemberCartItems,
  canAutosaveLockedCart,
  DEFAULT_BUDGET,
  isSummaryView,
  normalizeNames,
  normalizePeriod,
  normalizeProductIdentity,
  periodPayload,
  validatePeriodParts,
} from './period.js';
import { fetchProduct, normalizeProductPayload, syncProduct } from './product.js';

// Limit upstream requests to avoid overwhelming Lotte.
const LOTTE_BATCH_SIZE = 4;

/**
 * One month of shopping. Requests interleave only at an `await`, so every handler finishes its
 * network and body reads first, then loads, changes and saves the period without awaiting.
 */
export class PeriodRoom {
  constructor(store) {
    this.store = store;
    this.listeners = new Set();
  }

  async fetch(request) {
    try {
      const [, , , year, month, section = '', id = ''] = new URL(request.url).pathname.split('/');
      return await this.route(
        request,
        validatePeriodParts(year, month),
        section,
        decodeURIComponent(id),
      );
    } catch (error) {
      return errorResponse(error);
    }
  }

  route(request, parsed, section, id) {
    const action = `${request.method} ${section}${id ? '/:id' : ''}`;
    switch (action) {
      case 'GET ':
        return json(periodPayload(this.load(parsed)));
      case 'GET events':
        return this.connect();
      case 'GET export':
        return this.exportReport(parsed);
      case 'POST sync':
        return this.sync(request, parsed);
      case 'POST categories':
        return this.fillCategories(request, parsed);
      case 'PUT settings':
        return this.saveSettings(request, parsed);
      case 'PUT carts/:id':
        return this.saveCart(request, parsed, id);
      case 'POST items':
        return this.addItem(request, parsed);
      case 'PATCH items':
        return this.pickItems(request, parsed);
      case 'PATCH items/:id':
        return this.updateItem(request, parsed, id);
      case 'DELETE items/:id':
        return this.deleteItem(parsed, id);
      default:
        throw new HttpError(404, 'API tháng không tồn tại.');
    }
  }

  load(parsed) {
    return normalizePeriod(this.store.get(parsed.key), parsed, DEFAULT_BUDGET);
  }

  save(period, action) {
    period.updatedAt = new Date().toISOString();
    this.store.put(period);
    for (const send of this.listeners) send({ action });
    return periodPayload(period);
  }

  // Notify open pages to fetch the latest month without sending the full cart over SSE.
  connect() {
    const encoder = new TextEncoder();
    let send;
    let heartbeat;
    const stop = () => {
      clearInterval(heartbeat);
      this.listeners.delete(send);
    };
    const body = new ReadableStream({
      start: (controller) => {
        const write = (text) => controller.enqueue(encoder.encode(text));
        send = (change) => write(`event: period-change\ndata: ${JSON.stringify(change)}\n\n`);
        this.listeners.add(send);
        write('retry: 3000\n\n');
        heartbeat = setInterval(() => write(': ping\n\n'), 25000);
      },
      cancel: stop,
    });
    return new Response(body, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
      },
    });
  }

  exportReport(parsed) {
    const filename = `SWE1_${parsed.key}_attendance_list.xlsx`;
    return new Response(buildAttendanceReport(this.load(parsed)), {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="${filename}"`,
        'cache-control': 'no-store',
      },
    });
  }

  /** Fetches a batch of links, accepting only links that are already in this month's carts. */
  async readBatch(request, parsed) {
    const { urls } = await readJson(request);
    if (!Array.isArray(urls) || !urls.length || urls.length > LOTTE_BATCH_SIZE) {
      throw new HttpError(400, `Mỗi lần chỉ kiểm tra từ 1 đến ${LOTTE_BATCH_SIZE} sản phẩm.`);
    }
    const known = new Set(this.load(parsed).items.map((item) => item.url));
    return Promise.all(
      [...new Set(urls)]
        .filter((url) => known.has(url))
        .map(async (url) => ({ url, result: await syncProduct(url) })),
    );
  }

  async sync(request, parsed) {
    requireSummaryView(request);
    const results = await this.readBatch(request, parsed);
    const period = this.load(parsed);
    const summary = applySyncResults(period, results);
    const changed = summary.priceUpdates.length || summary.removedItems.length;
    return json({
      period: changed ? this.save(period, 'sync') : periodPayload(period),
      ...summary,
    });
  }

  async fillCategories(request, parsed) {
    const results = await this.readBatch(request, parsed);
    const period = this.load(parsed);
    const changed = applyCategories(period, results);
    return json(changed ? this.save(period, 'categories-updated') : periodPayload(period));
  }

  async saveSettings(request, parsed) {
    const body = await readJson(request);
    const period = this.load(parsed);
    const names = normalizeNames(body.membersText);
    const specialNames = normalizeNames(body.specialMembersText);
    if (!names.length) {
      throw new HttpError(400, 'Vui lòng nhập ít nhất một thành viên.');
    }

    const now = new Date().toISOString();
    const existing = new Map(period.members.map((member) => [member.name.toLowerCase(), member]));
    const members = names.map(
      (name) =>
        existing.get(name.toLowerCase()) || {
          id: crypto.randomUUID(),
          name,
          createdAt: now,
          cartSavedAt: '',
        },
    );
    const memberIds = new Set(members.map((member) => member.id));
    const removedWithItems = period.members.filter(
      (member) =>
        !memberIds.has(member.id) && period.items.some((item) => item.memberId === member.id),
    );
    if (removedWithItems.length) {
      throw new HttpError(
        409,
        `Không thể xoá ${removedWithItems.map((member) => member.name).join(', ')} vì đã có sản phẩm trong tháng này.`,
      );
    }

    const byName = new Map(members.map((member) => [member.name.toLowerCase(), member]));
    const unknown = specialNames.filter((name) => !byName.has(name.toLowerCase()));
    if (unknown.length) {
      throw new HttpError(
        400,
        `Thành viên có budget đặc biệt chưa có trong danh sách chung: ${unknown.join(', ')}.`,
      );
    }
    const specialBudget = normalizeMoney(body.specialMonthlyBudget);
    if (specialNames.length && !specialBudget) {
      throw new HttpError(400, 'Vui lòng nhập budget đặc biệt hợp lệ.');
    }

    const wasLocked = period.shoppingLocked;
    period.monthlyBudget = normalizeMoney(body.monthlyBudget) || DEFAULT_BUDGET;
    period.specialMonthlyBudget = specialNames.length ? specialBudget : 0;
    period.specialBudgetMemberIds = specialNames.map((name) => byName.get(name.toLowerCase()).id);
    period.members = members;
    period.shoppingLocked = Boolean(body.shoppingLocked);
    if (!period.shoppingLocked) {
      period.shoppingLockedAt = '';
    } else if (!wasLocked) {
      period.shoppingLockedAt = now;
    }
    return json(this.save(period, 'settings'));
  }

  async saveCart(request, parsed, memberId) {
    const body = await readJson(request);
    if (!Array.isArray(body.items)) {
      throw new HttpError(400, 'Giỏ hàng không hợp lệ.');
    }
    const period = this.load(parsed);
    if (!canAutosaveLockedCart(period, request.headers)) {
      requireUnlocked(period);
    }
    const member = period.members.find((entry) => entry.id === memberId);
    if (!member) {
      throw new HttpError(404, 'Không tìm thấy thành viên.');
    }
    const now = new Date().toISOString();
    const existing = period.items.filter((item) => item.memberId === memberId);
    const saved = buildMemberCartItems(existing, body.items, memberId, now);
    period.items = period.items.filter((item) => item.memberId !== memberId).concat(saved);
    member.cartSavedAt = now;
    return json(this.save(period, 'cart-saved'));
  }

  async addItem(request, parsed) {
    const body = await readJson(request);
    const product =
      body.product && typeof body.product === 'object'
        ? normalizeProductPayload(body.product, body.url)
        : normalizeProductPayload(await fetchProduct(body.url));
    const period = this.load(parsed);
    requireUnlocked(period);
    const member = period.members.find((entry) => entry.id === String(body.memberId || ''));
    if (!member) {
      throw new HttpError(400, 'Vui lòng chọn thành viên trước khi thêm sản phẩm.');
    }

    const now = new Date().toISOString();
    const quantity = normalizeQuantity(body.quantity);
    const key = normalizeProductIdentity(product.url);
    const existing = period.items.find(
      (item) => item.memberId === member.id && normalizeProductIdentity(item.url) === key,
    );
    if (existing) {
      Object.assign(existing, product, {
        quantity: normalizeQuantity(existing.quantity + quantity),
        picked: false,
        updatedAt: now,
      });
    } else {
      period.items.push({
        id: crypto.randomUUID(),
        memberId: member.id,
        ...product,
        quantity,
        picked: false,
        delivered: false,
        addedAt: now,
        updatedAt: now,
      });
    }
    return json(this.save(period, existing ? 'item-merged' : 'item-created'), existing ? 200 : 201);
  }

  async pickItems(request, parsed) {
    requireSummaryView(request);
    const body = await readJson(request);
    const ids = new Set(Array.isArray(body.itemIds) ? body.itemIds.map(String) : []);
    if (!ids.size || body.picked === undefined) {
      throw new HttpError(400, 'Danh sách sản phẩm hoặc trạng thái đã lấy không hợp lệ.');
    }
    const period = this.load(parsed);
    const items = period.items.filter((item) => ids.has(item.id));
    if (items.length !== ids.size) {
      throw new HttpError(404, 'Không tìm thấy một hoặc nhiều sản phẩm.');
    }
    const now = new Date().toISOString();
    for (const item of items) {
      item.picked = Boolean(body.picked);
      item.updatedAt = now;
    }
    return json(this.save(period, 'picked-batch-updated'));
  }

  async updateItem(request, parsed, id) {
    const body = await readJson(request);
    const period = this.load(parsed);
    const item = period.items.find((entry) => entry.id === id);
    if (!item) {
      throw new HttpError(404, 'Không tìm thấy sản phẩm.');
    }
    if (body.quantity !== undefined || body.memberId !== undefined) {
      requireUnlocked(period);
    }
    if (body.picked !== undefined) {
      requireSummaryView(request);
      item.picked = Boolean(body.picked);
    }
    if (body.quantity !== undefined) {
      item.quantity = normalizeQuantity(body.quantity);
    }
    if (body.memberId !== undefined) {
      if (!period.members.some((entry) => entry.id === String(body.memberId))) {
        throw new HttpError(400, 'Thành viên không hợp lệ.');
      }
      item.memberId = String(body.memberId);
    }
    if (body.delivered !== undefined) {
      item.delivered = Boolean(body.delivered);
    }
    item.updatedAt = new Date().toISOString();
    return json(this.save(period, 'item-updated'));
  }

  deleteItem(parsed, id) {
    const period = this.load(parsed);
    requireUnlocked(period);
    period.items = period.items.filter((item) => item.id !== id);
    return json(this.save(period, 'item-deleted'));
  }
}

function requireSummaryView(request) {
  if (!isSummaryView(request.headers)) {
    throw new HttpError(403, 'Chỉ trang mua hàng mới có quyền cập nhật trạng thái đã lấy.');
  }
}

function requireUnlocked(period) {
  if (period.shoppingLocked) {
    throw new HttpError(
      423,
      'Danh sách shopping đã được chốt. Không thể thêm, sửa hoặc xoá sản phẩm.',
    );
  }
}
