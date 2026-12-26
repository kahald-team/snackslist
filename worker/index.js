import { validatePeriodParts } from '../server/period.js';
import { errorResponse, HttpError, json, readJson } from './http.js';

export { LotteReader } from './lotte-reader.js';
export { PeriodRoom } from './period-room.js';

const PERIOD_PATH = /^\/api\/months\/(\d{4})\/(\d{1,2})(?:\/([^/]+)(?:\/([^/]+))?)?$/;

function authorize(request, url, ctx) {
  // Cloudflare Access sets ctx.access. Without it the site is not protected, so fail closed.
  if (!ctx.access) {
    throw new HttpError(403, 'Bạn cần đăng nhập để dùng trang này.');
  }
  // The Access cookie is ambient, so another site must not be able to write or open a socket with it.
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) {
    throw new HttpError(403, 'Yêu cầu đến từ trang khác bị từ chối.');
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (!url.pathname.startsWith('/api/')) {
        return env.ASSETS.fetch(request);
      }
      authorize(request, url, ctx);

      if (request.method === 'POST' && url.pathname === '/api/extract') {
        const body = await readJson(request);
        const { product, error } = await env.LOTTE.getByName('reader').read(String(body.url || ''));
        return error ? json({ error: error.message }, error.status) : json(product);
      }

      const match = url.pathname.match(PERIOD_PATH);
      if (match) {
        const { key } = validatePeriodParts(match[1], match[2]);
        return await env.PERIODS.getByName(key).fetch(request);
      }
      throw new HttpError(404, 'API không tồn tại.');
    } catch (error) {
      return errorResponse(error);
    }
  }
};

