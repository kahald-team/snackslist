import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { errorResponse, HttpError, json, readJson } from './http.js';
import { PeriodRoom } from './period-room.js';
import { validatePeriodParts } from './period.js';
import { fetchProduct } from './product.js';
import { createStore } from './store.js';

const PERIOD_PATH = /^\/api\/months\/(\d{4})\/(\d{1,2})(?:\/([^/]+)(?:\/([^/]+))?)?$/;
const PAGE_PATH = /^\/(?:(?:settings|shopping|summary)\/\d{4}\/\d{1,2}\/?)?$/;
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf'
};

/** Returns a function that answers a web Request with a Response. */
export function createApp({ dataFile, staticDir }) {
  const store = createStore(dataFile);
  const rooms = new Map();

  function roomFor(key) {
    if (!rooms.has(key)) rooms.set(key, new PeriodRoom(store));
    return rooms.get(key);
  }

  async function api(request, url) {
    // The site has no sign-in, so another website must not be able to use a visitor's network access.
    const origin = request.headers.get('origin');
    if (origin && URL.parse(origin)?.host !== url.host) {
      throw new HttpError(403, 'Yêu cầu đến từ trang khác bị từ chối.');
    }
    if (request.method === 'POST' && url.pathname === '/api/extract') {
      const body = await readJson(request);
      try {
        return json(await fetchProduct(String(body.url || '')));
      } catch (error) {
        throw error.statusCode ? error : new HttpError(502, 'Không thể tải trang sản phẩm Lotte Mart.');
      }
    }
    const match = url.pathname.match(PERIOD_PATH);
    if (!match) {
      throw new HttpError(404, 'API không tồn tại.');
    }
    return roomFor(validatePeriodParts(match[1], match[2]).key).fetch(request);
  }

  async function page(request, url) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw new HttpError(405, 'Phương thức không được hỗ trợ.');
    }
    const isPage = PAGE_PATH.test(url.pathname);
    const file = resolve(staticDir, isPage ? 'index.html' : `.${url.pathname}`);
    if (!file.startsWith(resolve(staticDir) + sep)) {
      throw new HttpError(404, 'Không tìm thấy trang.');
    }
    let data;
    try {
      data = await readFile(file);
    } catch {
      throw new HttpError(404, 'Không tìm thấy trang.');
    }
    return new Response(data, {
      headers: {
        'content-type': MIME_TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
        // Built files carry a content hash in their name; the page itself must always be fresh.
        'cache-control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-store',
        'x-content-type-options': 'nosniff'
      }
    });
  }

  return async function handle(request) {
    try {
      const url = new URL(request.url);
      return await (url.pathname.startsWith('/api/') ? api(request, url) : page(request, url));
    } catch (error) {
      return errorResponse(error);
    }
  };
}

function toRequest(req) {
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  return new Request(`http://${req.headers.host || 'localhost'}${req.url}`, {
    method: req.method,
    headers,
    ...(hasBody && { body: Readable.toWeb(req), duplex: 'half' })
  });
}

export function createServer(options) {
  const handle = createApp(options);
  return http.createServer(async (req, res) => {
    try {
      let request;
      try {
        request = toRequest(req);
      } catch {
        res.writeHead(400).end();
        return;
      }
      const response = await handle(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (!response.body || req.method === 'HEAD') {
        res.end();
        return;
      }
      await pipeline(Readable.fromWeb(response.body), res);
    } catch (error) {
      // A visitor closing the page ends its event stream early; that is normal.
      if (!['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'ABORT_ERR'].includes(error.code)) console.error(error);
      res.destroy();
    }
  });
}
