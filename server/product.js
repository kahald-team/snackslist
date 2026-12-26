import { normalizeMoney } from './money.js';

const LOTTE_HOST_PATTERN = /(^|\.)lottemart\.vn$/i;

export function validateLotteUrl(input) {
  let parsed;
  try {
    parsed = new URL(String(input || '').trim());
  } catch {
    throw Object.assign(new Error('Link sản phẩm không hợp lệ.'), { statusCode: 400 });
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || !LOTTE_HOST_PATTERN.test(parsed.hostname)) {
    throw Object.assign(new Error('Chỉ hỗ trợ link từ lottemart.vn.'), { statusCode: 400 });
  }
  if (!parsed.pathname.includes('/product/')) {
    throw Object.assign(new Error('Link cần trỏ đến trang sản phẩm Lotte Mart.'), {
      statusCode: 400,
    });
  }
  return parsed;
}

export async function fetchProduct(url) {
  const parsedUrl = validateLotteUrl(url);
  const requestOptions = {
    redirect: 'follow',
    headers: {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'vi,en-US;q=0.9,en;q=0.8',
      'cache-control': 'no-cache',
      pragma: 'no-cache',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36',
    },
  };
  let response;
  let lastError;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await fetch(parsedUrl.toString(), requestOptions);
      break;
    } catch (error) {
      lastError = error;
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  }

  if (!response) {
    throw Object.assign(lastError || new Error('Không thể tải trang sản phẩm Lotte Mart.'), {
      statusCode: 502,
    });
  }

  if (!response.ok) {
    throw Object.assign(new Error(`Lotte Mart trả về HTTP ${response.status}.`), {
      statusCode: 502,
      upstreamStatus: response.status,
    });
  }

  // Discontinued products answer 200 after redirecting to a page of suggestions.
  if (response.url && new URL(response.url).pathname.includes('/disabled-product/')) {
    throw Object.assign(new Error('Sản phẩm này đã ngừng bán trên Lotte Mart.'), {
      statusCode: 422,
      outOfStock: true,
    });
  }

  const html = await response.text();
  const product = extractProductFromHtml(html, parsedUrl.toString());
  return {
    ...product,
    url: parsedUrl.toString(),
    scrapedAt: new Date().toISOString(),
  };
}

export function extractProductFromHtml(html, productUrl) {
  const sourceUrl = new URL(productUrl);
  const nextDataProduct = extractNextDataProduct(html, sourceUrl);
  const meta = readMetaTags(html, sourceUrl);
  const jsonCandidates = extractProductCandidatesFromJson(html, sourceUrl);
  const bestJsonCandidate =
    nextDataProduct ||
    jsonCandidates.find((candidate) => candidate.name && candidate.unitPrice) ||
    jsonCandidates.find((candidate) => candidate.name) ||
    {};
  const fallbackName = titleFromSlug(sourceUrl.pathname) || 'Sản phẩm Lotte Mart';
  const product = {
    name: cleanText(bestJsonCandidate.name || meta.title || fallbackName),
    unitPrice:
      nextDataProduct?.unitPrice ||
      findDisplayedDiscountPrice(html) ||
      bestJsonCandidate.unitPrice ||
      meta.price ||
      findPriceInHtml(html),
    image: bestJsonCandidate.image || meta.image || imageFromBarcode(sourceUrl.pathname),
    currency: bestJsonCandidate.currency || meta.currency || 'VND',
    category: bestJsonCandidate.category || 'Khác',
    inStock: bestJsonCandidate.inStock !== false,
  };

  if (!product.unitPrice) {
    throw Object.assign(new Error('Không tìm thấy giá sản phẩm trên trang Lotte Mart.'), {
      statusCode: 422,
      outOfStock: !product.inStock,
    });
  }
  return product;
}

function readMetaTags(html, sourceUrl) {
  const meta = {};
  const tagPattern = /<meta\b[^>]*>/gi;
  let match;
  while ((match = tagPattern.exec(html)) !== null) {
    const attrs = readAttributes(match[0]);
    const key = attrs.property || attrs.name || attrs.itemprop;
    if (!key || attrs.content === undefined) {
      continue;
    }
    const value = decodeHtml(attrs.content);
    if (['og:title', 'twitter:title', 'title'].includes(key)) {
      meta.title ||= cleanProductTitle(value);
      meta.price ||= findPriceInText(value);
    }
    if (['og:image', 'twitter:image', 'image'].includes(key)) {
      meta.image ||= absolutizeUrl(value, sourceUrl);
    }
    if (['og:description', 'description', 'twitter:description'].includes(key)) {
      meta.price ||= findPriceInText(value);
    }
    if (['product:price:amount', 'og:price:amount', 'price', 'twitter:data1'].includes(key)) {
      meta.price ||= normalizeMoney(value);
    }
    if (['product:price:currency', 'og:price:currency'].includes(key)) {
      meta.currency ||= value.toUpperCase();
    }
  }
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (title && !meta.title) {
    meta.title = cleanProductTitle(decodeHtml(stripTags(title[1])));
  }
  return meta;
}

function readAttributes(tag) {
  const attrs = {};
  const attrPattern = /([a-zA-Z_:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = attrPattern.exec(tag)) !== null) {
    attrs[match[1].toLowerCase()] = match[3] ?? match[4] ?? match[5] ?? '';
  }
  return attrs;
}

function extractProductCandidatesFromJson(html, sourceUrl) {
  const candidates = [];
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptPattern.exec(html)) !== null) {
    const attrs = readAttributes(match[1]);
    const type = attrs.type || '';
    const id = attrs.id || '';
    if (!type.includes('json') && id !== '__NEXT_DATA__') {
      continue;
    }
    const raw = decodeHtml(match[2].trim());
    if (!raw) {
      continue;
    }
    try {
      const json = JSON.parse(raw);
      collectProductCandidates(json, sourceUrl, candidates);
    } catch {
      // Some e-commerce script tags contain invalid JSON fragments; ignore them.
    }
  }
  return candidates;
}

function extractNextDataProduct(html, sourceUrl) {
  const scripts = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>[\s\S]*?<\/script>/i);
  if (!scripts) {
    return null;
  }
  const raw = scripts[0]
    .replace(/^<script\b[^>]*>/i, '')
    .replace(/<\/script>$/i, '')
    .trim();
  if (!raw) {
    return null;
  }
  try {
    const data = JSON.parse(decodeHtml(raw));
    const content =
      data?.props?.pageProps?.content ||
      data?.props?.pageProps?.product ||
      data?.props?.pageProps?.data?.product ||
      dehydratedProduct(data?.props?.pageProps?.dehydratedState);
    if (!content || typeof content !== 'object') {
      return null;
    }
    const candidate = candidateFromObject(content, sourceUrl);
    if (!candidate.name || !candidate.unitPrice) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

/** Current Lotte pages keep the product in a serialized React Query cache. */
function dehydratedProduct(state) {
  const queries = Array.isArray(state?.queries) ? state.queries : [];
  const detail = queries.find(
    ({ queryKey } = {}) =>
      Array.isArray(queryKey) && queryKey[0] === 'product' && queryKey[1] === 'detail',
  );
  return detail?.state?.data;
}

function collectProductCandidates(value, sourceUrl, candidates, depth = 0) {
  if (depth > 24 || value === null || value === undefined) {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectProductCandidates(item, sourceUrl, candidates, depth + 1);
    }
    return;
  }
  if (typeof value !== 'object') {
    return;
  }

  const candidate = candidateFromObject(value, sourceUrl);
  if (candidate.name || candidate.unitPrice || candidate.image) {
    const score =
      Number(Boolean(candidate.name)) * 3 +
      Number(Boolean(candidate.unitPrice)) * 4 +
      Number(Boolean(candidate.image)) * 2;
    if (score >= 5) {
      candidates.push(candidate);
    }
  }

  for (const child of Object.values(value)) {
    collectProductCandidates(child, sourceUrl, candidates, depth + 1);
  }
}

function candidateFromObject(obj, sourceUrl) {
  const name = firstString(
    obj.name,
    obj.productName,
    obj.product_name,
    obj.title,
    obj.meta_title,
    obj.displayName,
  );
  const lottePrice = obj.price?.VND ?? obj.price?.vnd;
  const unitPrice = firstPrice(
    lottePrice?.special_price,
    lottePrice?.special_price_formated,
    obj.special_price,
    obj.specialPrice,
    obj.finalPrice,
    obj.final_price,
    lottePrice?.default,
    lottePrice?.default_formated,
    lottePrice?.price,
    lottePrice?.price_formated,
    lottePrice?.default_original,
    lottePrice?.default_original_formated,
    obj.price,
    obj.regular_price,
    obj.priceValue,
    obj.price_value,
    obj?.offers?.price,
    obj?.offers?.lowPrice,
    obj?.price_range?.minimum_price?.final_price?.value,
    obj?.priceRange?.minimumPrice?.finalPrice?.value,
    obj?.prices?.price?.value,
    obj?.price_info?.final_price,
  );
  const image = firstImage(
    sourceUrl,
    obj.image,
    obj.image_url,
    obj.imageUrl,
    obj.thumbnail_url,
    obj.thumbnailUrl,
    obj.images,
    obj.thumbnail,
    obj.small_image,
    obj.media_gallery_entries,
    obj.mediaGallery,
    obj.media_gallery,
  );
  const currency = firstString(obj.priceCurrency, obj.currency, obj?.offers?.priceCurrency);
  const category = categoryFromObject(obj);
  return {
    name: name ? cleanText(name) : '',
    unitPrice,
    image,
    currency: currency ? currency.toUpperCase() : '',
    category,
    inStock: obj.inStock,
  };
}

function categoryFromObject(obj) {
  const paths =
    obj.category_full_path || obj.categoryFullPath || obj.category_path || obj.categoryPath;
  const values = Array.isArray(paths) ? paths : [paths];

  for (const value of values) {
    if (typeof value !== 'string') {
      continue;
    }
    const segments = value
      .split('/')
      .map((segment) => cleanText(segment))
      .filter(Boolean);
    // "Virtual cat" paths describe delivery promotions, not a store aisle.
    if (segments.length >= 2 && segments[0].toLowerCase() !== 'virtual cat') {
      return segments[1];
    }
  }

  return firstString(obj.category_name, obj.categoryName, obj.category);
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

function firstPrice(...values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return normalizeMoney(value);
    }
    if (typeof value === 'string') {
      const price = normalizeMoney(value);
      if (price > 0) {
        return price;
      }
    }
    if (value && typeof value === 'object') {
      const price = firstPrice(
        value.finalPrice,
        value.final_price,
        value.specialPrice,
        value.special_price,
        value.default,
        value.value,
        value.amount,
        value.price,
        value.VND?.special_price,
        value.VND?.default,
        value.VND?.price,
        value.vnd?.special_price,
        value.vnd?.default,
        value.vnd?.price,
      );
      if (price > 0) {
        return price;
      }
    }
  }
  return 0;
}

function firstImage(sourceUrl, ...values) {
  for (const value of values) {
    const image = imageFromValue(sourceUrl, value);
    if (image) {
      return image;
    }
  }
  return '';
}

function imageFromValue(sourceUrl, value) {
  if (!value) {
    return '';
  }
  if (typeof value === 'string') {
    return looksLikeImage(value) ? absolutizeUrl(value, sourceUrl) : '';
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const image = imageFromValue(sourceUrl, item);
      if (image) {
        return image;
      }
    }
    return '';
  }
  if (typeof value === 'object') {
    return firstImage(
      sourceUrl,
      value.url,
      value.src,
      value.image,
      value.file,
      value.path,
      value.large,
      value.medium,
    );
  }
  return '';
}

function looksLikeImage(value) {
  return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(value) || value.includes('/media/catalog/product/');
}

function findDisplayedDiscountPrice(html) {
  const blocks = html.matchAll(
    /<div\b[^>]*\bclass=["'](field-price(?:-old)?)(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/div>/gi,
  );
  const originalBlock = blocks.next().value;
  const discountedBlock = blocks.next().value;
  if (originalBlock?.[1] !== 'field-price-old' || discountedBlock?.[1] !== 'field-price') {
    return 0;
  }
  const original = findPriceInHtml(originalBlock[2]);
  const discounted = findPriceInHtml(discountedBlock[2]);
  return discounted < original ? discounted : 0;
}

function findPriceInHtml(html) {
  const text = decodeHtml(stripTags(html)).replace(/\s+/g, ' ');
  return findPriceInText(text);
}

function findPriceInText(text) {
  const match = String(text || '').match(/(\d{1,3}(?:[.\s]\d{3})+|\d+)\s*(?:₫|đ|VND|â‚«)/i);
  return match ? normalizeMoney(match[1]) : 0;
}

function imageFromBarcode(pathname) {
  const barcode = pathname.match(/(\d{8,14})(?:-p\d+)?$/)?.[1];
  if (!barcode) {
    return '';
  }
  return `https://www.lottemart.vn/media/catalog/product/cache/75x75/${barcode[0]}/${barcode[1]}/${barcode}.jpg.webp`;
}

function titleFromSlug(pathname) {
  const productPart = pathname.split('/product/')[1] || '';
  const slug = productPart.replace(/-\d{8,14}-p\d+$/i, '').replace(/-p\d+$/i, '');
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => (word.length <= 2 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
    .join(' ');
}

function withoutSiteSuffix(value) {
  return cleanText(value)
    .replace(/\s*[-|]\s*LOTTE\s*Mart.*$/i, '')
    .replace(/\s*[-|]\s*Lotte.*$/i, '');
}

function cleanProductTitle(value) {
  return withoutSiteSuffix(value)
    .replace(/\s*,?\s*giá\s+chỉ\s+.+$/i, '')
    .replace(/\s*,?\s*mua\s+ngay\s+.+$/i, '')
    .trim();
}

function stripTags(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ');
}

function cleanText(value) {
  return decodeHtml(String(value || ''))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([a-f0-9]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}

function absolutizeUrl(value, sourceUrl) {
  if (!value) {
    return '';
  }
  try {
    return new URL(value, sourceUrl).toString();
  } catch {
    return '';
  }
}

export function normalizeProductPayload(product, fallbackUrl) {
  const parsedUrl = validateLotteUrl(product.url || fallbackUrl);
  const normalized = {
    name: cleanText(product.name) || titleFromSlug(parsedUrl.pathname) || 'Sản phẩm Lotte Mart',
    unitPrice: normalizeMoney(product.unitPrice || product.price),
    image: String(product.image || '').trim(),
    category: cleanText(product.category) || 'Khác',
    url: parsedUrl.toString(),
  };
  if (!normalized.unitPrice) {
    throw Object.assign(new Error('Sản phẩm chưa có giá hợp lệ.'), { statusCode: 400 });
  }
  return normalized;
}

export async function syncProduct(url) {
  try {
    const product = await fetchProduct(url);
    return product.inStock ? { status: 'ok', product } : { status: 'out-of-stock' };
  } catch (error) {
    // An unreadable price is an error, never proof that the product is gone.
    if (error.outOfStock || error.upstreamStatus === 404 || error.upstreamStatus === 410) {
      return { status: 'out-of-stock' };
    }
    return {
      status: 'error',
      message: error.upstreamStatus ? `HTTP ${error.upstreamStatus}` : error.message,
    };
  }
}
