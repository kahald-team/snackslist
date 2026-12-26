import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import { test } from 'vitest';

import { normalizeMoney } from '../server/money.js';
import {
  applySyncResults,
  buildAttendanceReport,
  buildMemberCartItems,
  canAutosaveLockedCart,
  isSummaryView,
  normalizePeriod,
  normalizeProductIdentity,
} from '../server/period.js';
import {
  extractProductFromHtml,
  fetchProduct,
  syncProduct,
  validateLotteUrl,
} from '../server/product.js';
import { buildWorkbook, colLetter, crc32 } from '../server/xlsx.js';

test('legacy period normalization does not throw', () => {
  const period = normalizePeriod(
    {
      shoppingLocked: true,
      updatedAt: '2026-06-11T00:00:00.000Z',
      members: [],
      items: [],
    },
    {
      key: '2026-06',
      year: 2026,
      month: 6,
    },
    200000,
  );

  assert.equal(period.shoppingLocked, true);
  assert.equal(period.shoppingLockedAt, '2026-06-11T00:00:00.000Z');
});

test('canAutosaveLockedCart only allows the short post-lock autosave window', () => {
  const period = {
    shoppingLocked: true,
    shoppingLockedAt: '2026-06-11T00:00:00.000Z',
  };
  const headers = new Headers({ 'x-lotte-lock-autosave': 'true' });
  const lockedAt = Date.parse(period.shoppingLockedAt);

  assert.equal(canAutosaveLockedCart(period, headers, lockedAt + 1000), true);
  assert.equal(canAutosaveLockedCart(period, headers, lockedAt + 31000), false);
  assert.equal(canAutosaveLockedCart(period, new Headers(), lockedAt + 1000), false);
});

test('buildMemberCartItems preserves picked and delivered state and merges duplicate products', () => {
  const url = 'https://www.lottemart.vn/vi-wle/product/snack-pinattssu-oishi-80g-p123';
  const existing = [
    {
      id: 'existing-item',
      memberId: 'member-1',
      name: 'Snack',
      url,
      image: '',
      category: 'Bánh Kẹo',
      unitPrice: 10000,
      quantity: 1,
      picked: true,
      delivered: true,
      addedAt: '2026-06-01T00:00:00.000Z',
      updatedAt: '2026-06-01T00:00:00.000Z',
    },
  ];
  const incoming = [
    { id: 'existing-item', name: 'Snack', url, unitPrice: 9000, quantity: 2 },
    { id: 'draft-item', name: 'Snack', url: `${url}?ref=test`, unitPrice: 9000, quantity: 3 },
  ];

  const items = buildMemberCartItems(existing, incoming, 'member-1', '2026-06-11T00:00:00.000Z');

  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'existing-item');
  assert.equal(items[0].quantity, 5);
  assert.equal(items[0].unitPrice, 9000);
  assert.equal(items[0].picked, true);
  assert.equal(items[0].delivered, true);
});

test('normalizePeriod defaults delivered to false and accepts existing value', () => {
  const period = normalizePeriod(
    {
      members: [{ id: 'm', name: 'A' }],
      items: [
        { url: 'https://www.lottemart.vn/vi-wle/product/x-p1', unitPrice: 1000, quantity: 1 },
        {
          url: 'https://www.lottemart.vn/vi-wle/product/y-p2',
          unitPrice: 1000,
          quantity: 1,
          delivered: true,
        },
      ],
    },
    { key: '2026-06', year: 2026, month: 6 },
    200000,
  );

  assert.equal(period.items[0].delivered, false);
  assert.equal(period.items[1].delivered, true);
});

test('isSummaryView only permits picked updates from the summary view', () => {
  assert.equal(isSummaryView(new Headers({ 'x-lotte-view': 'summary' })), true);
  assert.equal(isSummaryView(new Headers({ 'x-lotte-view': 'shopping' })), false);
  assert.equal(isSummaryView(new Headers()), false);
});

test('normalizeMoney handles Vietnamese currency strings', () => {
  assert.equal(normalizeMoney('50.000 ₫'), 50000);
  assert.equal(normalizeMoney('139.500đ'), 139500);
  assert.equal(normalizeMoney(200000.4), 200000);
});

test('extractProductFromHtml reads JSON-LD product data', () => {
  const html = `
    <html>
      <head>
        <script type="application/ld+json">
          {
            "@type": "Product",
            "name": "Đậu Hà Lan Choice L Vị Wasabi 200G",
            "image": "https://www.lottemart.vn/media/catalog/product/cache/75x75/8/9/8935149555307-1.jpg.webp",
            "offers": {
              "@type": "Offer",
              "price": "50000",
              "priceCurrency": "VND"
            }
          }
        </script>
      </head>
    </html>
  `;

  const product = extractProductFromHtml(
    html,
    'https://www.lottemart.vn/vi-wle/product/choice-l-wasabi-green-peas-200g-8935149555307-p27766',
  );

  assert.equal(product.name, 'Đậu Hà Lan Choice L Vị Wasabi 200G');
  assert.equal(product.unitPrice, 50000);
  assert.equal(product.currency, 'VND');
  assert.match(product.image, /8935149555307-1\.jpg\.webp$/);
});

test('extractProductFromHtml falls back to meta tags and visible price', () => {
  const html = `
    <html>
      <head>
        <meta property="og:title" content="Choice L Wasabi Green Peas 200G - LOTTE Mart">
        <meta property="og:image" content="/media/catalog/product/cache/75x75/8/9/8935149555307-1.jpg.webp">
      </head>
      <body>
        <h1>Choice L Wasabi Green Peas 200G</h1>
        <strong>50.000 ₫</strong>
      </body>
    </html>
  `;

  const product = extractProductFromHtml(
    html,
    'https://www.lottemart.vn/vi-wle/product/choice-l-wasabi-green-peas-200g-8935149555307-p27766',
  );

  assert.equal(product.name, 'Choice L Wasabi Green Peas 200G');
  assert.equal(product.unitPrice, 50000);
  assert.equal(
    product.image,
    'https://www.lottemart.vn/media/catalog/product/cache/75x75/8/9/8935149555307-1.jpg.webp',
  );
});

test('extractProductFromHtml prefers Lotte Next.js product content', () => {
  const html = `
    <html>
      <head>
        <meta property="og:title" content="Đậu Hà Lan Choice L Vị Wasabi 200G,giá chỉ 50.000 ₫ - Mua ngay tại LOTTE Mart!">
        <meta property="og:image" content="https://www.lottemart.vn/media/catalog/product/cache/300x300/8/9/8935149555307-1.jpg">
      </head>
      <body>
        <script id="__NEXT_DATA__" type="application/json">
          {
            "props": {
              "pageProps": {
                "title": "Đậu Hà Lan Choice L Vị Wasabi 200G",
                "content": {
                  "name": "Đậu Hà Lan Choice L Vị Wasabi 200G",
                  "sku": "8935149555307",
                  "price": {
                    "VND": {
                      "default": 50000,
                      "default_formated": "50.000 ₫",
                      "price": 50000,
                      "price_formated": "50.000 ₫"
                    }
                  },
                  "category_full_path": [
                    "THỰC PHẨM KHÔ",
                    "THỰC PHẨM KHÔ / Bánh Kẹo",
                    "THỰC PHẨM KHÔ / Bánh Kẹo / Các Loại Hạt"
                  ],
                  "image_url": "https://www.lottemart.vn/media/catalog/product/cache/300x300/8/9/8935149555307-1.jpg.webp"
                }
              }
            }
          }
        </script>
        <script type="application/json">
          {"name":"Sản phẩm liên quan","price":{"VND":{"price":18000}}}
        </script>
      </body>
    </html>
  `;

  const product = extractProductFromHtml(
    html,
    'https://www.lottemart.vn/vi-wle/product/choice-l-wasabi-green-peas-200g-8935149555307-p27766',
  );

  assert.equal(product.name, 'Đậu Hà Lan Choice L Vị Wasabi 200G');
  assert.equal(product.unitPrice, 50000);
  assert.equal(product.category, 'Bánh Kẹo');
  assert.match(product.image, /8935149555307-1\.jpg\.webp$/);
});

test('extractProductFromHtml prefers the discounted Lotte price over the original price', () => {
  const html = `
    <script id="__NEXT_DATA__" type="application/json">
      {
        "props": {
          "pageProps": {
            "content": {
              "name": "Nước Ngọt 7Up Hương Chanh Lon 320ml",
              "price": {
                "VND": {
                  "default": 7900,
                  "special_price": 7900,
                  "price": 9400,
                  "default_original": 9400,
                  "default_discount_label": "-16%"
                }
              }
            }
          }
        }
      }
    </script>
  `;

  const product = extractProductFromHtml(
    html,
    'https://www.lottemart.vn/vi-wle/product/nuoc-ngot-7up-huong-chanh-lon-320ml-8934588672118-p10761',
  );

  assert.equal(product.unitPrice, 7900);
});

test('extractProductFromHtml uses the displayed Lotte discount when product JSON is missing', () => {
  const html = `
    <div class="field-price-old fontsize-20">59.000 ₫</div>
    <div class="field-price fontsize-34 font-weight-lightsemibold">
      <span class="lbl-discount">-16%</span><span>49.500 ₫</span>
    </div>
  `;

  const product = extractProductFromHtml(
    html,
    'https://www.lottemart.vn/vi-wle/product/banh-chocopie-12p-396g-8936036020380-p4271',
  );

  assert.equal(product.unitPrice, 49500);
});

test('extractProductFromHtml uses the second Lotte category path level as the aisle', () => {
  const html = `
    <script id="__NEXT_DATA__" type="application/json">
      {
        "props": {
          "pageProps": {
            "content": {
              "name": "Xúc Xích Tiệt Trùng Vissan",
              "price": {"VND": {"price": 25000}},
              "category_full_path": [
                "THỰC PHẨM KHÔ",
                "THỰC PHẨM KHÔ / Thực Phẩm Đông Lạnh",
                "THỰC PHẨM KHÔ / Thực Phẩm Đông Lạnh / Cá Viên, Xúc Xích"
              ]
            }
          }
        }
      }
    </script>
  `;

  const product = extractProductFromHtml(
    html,
    'https://www.lottemart.vn/vi-wle/product/vissan-sterilized-pork-sausage-90g-5-stick-x-18g-8934572174413-p17353',
  );

  assert.equal(product.category, 'Thực Phẩm Đông Lạnh');
});

test('validateLotteUrl rejects unsupported domains', () => {
  assert.throws(() => validateLotteUrl('https://example.com/product/test'), /lottemart\.vn/);
});

test('normalizeProductIdentity ignores query strings and trailing slash', () => {
  const first = normalizeProductIdentity(
    'https://www.lottemart.vn/vi-wle/product/snack-pinattssu-oishi-80g-p123?utm=test',
  );
  const second = normalizeProductIdentity(
    'https://www.lottemart.vn/vi-wle/product/snack-pinattssu-oishi-80g-p123/',
  );

  assert.equal(first, second);
});

test('normalizeProductIdentity collapses different store-locale URLs to the same product id', () => {
  const wle = normalizeProductIdentity(
    'https://www.lottemart.vn/vi-wle/product/dau-phong-pinattsu-vi-nuoc-cot-dua-95g-8934803043730-p11735',
  );
  const bdh = normalizeProductIdentity(
    'https://www.lottemart.vn/vi-bdh/product/dau-phong-pinattsu-vi-nuoc-cot-dua-95g-8934803043730-p11735',
  );

  assert.equal(wle, bdh);
  assert.equal(wle, 'lottemart:p11735');
});

test('colLetter maps positive indexes to spreadsheet column letters', () => {
  assert.equal(colLetter(1), 'A');
  assert.equal(colLetter(26), 'Z');
  assert.equal(colLetter(27), 'AA');
  assert.equal(colLetter(52), 'AZ');
  assert.equal(colLetter(703), 'AAA');
});

test('crc32 matches the standard PKZIP polynomial for known input', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('buildWorkbook produces a valid ZIP containing the expected XLSX entries and styles', () => {
  const buffer = buildWorkbook({
    sheetName: 'Sheet1',
    rows: [
      [{ value: 'Title', style: 1 }],
      [
        { value: 'No', style: 2 },
        { value: 'Email', style: 2 },
      ],
    ],
  });

  // ZIP local-header signature at offset 0, end-of-central-directory at end.
  assert.equal(buffer.readUInt32LE(0), 0x04034b50);
  assert.equal(buffer.readUInt32LE(buffer.length - 22), 0x06054b50);

  const text = buffer.toString('latin1');
  assert.ok(text.includes('[Content_Types].xml'));
  assert.ok(text.includes('xl/workbook.xml'));
  assert.ok(text.includes('xl/worksheets/sheet1.xml'));
  assert.ok(text.includes('xl/styles.xml'));
  // Each styled cell renders the s="…" attribute referring to the cellXfs index.
  assert.ok(/<c r="A1" s="1"/.test(text));
  assert.ok(/<c r="A2" s="2"/.test(text));
});

test('buildAttendanceReport only lists members who saved items, with styled header + data rows', () => {
  const period = {
    year: 2026,
    month: 6,
    members: [
      { id: 'm1', name: 'anh9.do' },
      { id: 'm2', name: 'tuan12.nguyen' },
      { id: 'm3', name: 'nam11.nguyen' },
    ],
    items: [{ memberId: 'm1' }, { memberId: 'm3' }],
  };
  const buffer = buildAttendanceReport(period);
  const text = buffer.toString('latin1');

  // m1 and m3 participated, m2 did not.
  assert.ok(text.includes('anh9.do'));
  assert.ok(text.includes('nam11.nguyen'));
  assert.ok(!text.includes('tuan12.nguyen'));

  // Title row uses style 1 (34pt); header/data rows use style 2 (bordered).
  assert.ok(/<c r="A2" s="1"/.test(text));
  assert.ok(/<c r="A4" s="2"/.test(text));
  assert.ok(/<c r="B5" s="2"/.test(text));
});

test('adding and syncing use the sale price when present and price each Lotte link independently', async () => {
  const originalFetch = globalThis.fetch;
  const productPath = '/product/banh-chocopie-12p-396g-8936036020380-p4271';
  const discountedUrl = `https://www.lottemart.vn/vi-wle${productPath}`;
  const regularUrl = `https://www.lottemart.vn/vi-bdh${productPath}`;
  const unavailableUrl = 'https://www.lottemart.vn/vi-wle/product/removed-p200';
  const unchangedUrl = 'https://www.lottemart.vn/vi-wle/product/unchanged-p300';
  const prices = new Map([
    [discountedUrl, { price: 59000, VND: { special_price: 49500, default: 49500, price: 59000 } }],
    [regularUrl, { VND: { special_price: 0, price: 59000 } }],
    [unchangedUrl, { VND: { price: 8000 } }],
  ]);
  const requestedUrls = [];
  const productHtml = (price) => `
    <script id="__NEXT_DATA__" type="application/json">
      ${JSON.stringify({ props: { pageProps: { content: { name: 'Snack', price } } } })}
    </script>
  `;
  globalThis.fetch = async (url) => {
    requestedUrls.push(url);
    if (url === unavailableUrl) {
      return { ok: false, status: 404, text: async () => '' };
    }
    return { ok: true, status: 200, text: async () => productHtml(prices.get(url)) };
  };

  try {
    const discountedPrice = (await fetchProduct(discountedUrl)).unitPrice;
    const regularPrice = (await fetchProduct(regularUrl)).unitPrice;
    assert.equal(discountedPrice, 49500);
    assert.equal(regularPrice, 59000);

    const item = (id, url, unitPrice) => ({ id, url, name: 'Snack', unitPrice });
    const period = {
      key: '2026-06',
      items: [
        item('a1', discountedUrl, 59000),
        item('a2', regularUrl, 49500),
        item('a3', discountedUrl, 59000),
        item('b1', unavailableUrl, 5000),
        item('c1', unchangedUrl, 8000),
      ],
    };

    requestedUrls.length = 0;
    const urls = [...new Set(period.items.map(({ url }) => url))];
    const result = applySyncResults(
      period,
      await Promise.all(urls.map(async (url) => ({ url, result: await syncProduct(url) }))),
    );

    assert.deepEqual(requestedUrls, [discountedUrl, regularUrl, unavailableUrl, unchangedUrl]);
    assert.equal(result.checkedProductCount, 4);
    assert.deepEqual(
      result.removedItems.map(({ id }) => id),
      ['b1'],
    );
    assert.deepEqual(
      result.priceUpdates.map(({ id, newPrice }) => [id, newPrice]),
      [
        ['a1', discountedPrice],
        ['a2', regularPrice],
        ['a3', discountedPrice],
      ],
    );
    assert.deepEqual(
      period.items.map(({ id, unitPrice }) => [id, unitPrice]),
      [
        ['a1', discountedPrice],
        ['a2', regularPrice],
        ['a3', discountedPrice],
        ['c1', 8000],
      ],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
