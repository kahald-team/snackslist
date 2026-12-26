const moneyFormatter = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});

export function formatMoney(value) {
  return moneyFormatter.format(Number(value) || 0);
}

export function formatSavedAt(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa lưu';
  return (
    'Lưu lúc ' +
    new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(value))
  );
}

export function normalizeForSearch(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function normalizeProductKey(value) {
  try {
    const url = new URL(value);
    const productId = url.pathname.match(/-(p\d+)\/?$/i)?.[1];
    if (productId) return 'lottemart:' + productId.toLowerCase();
    url.hash = '';
    url.search = '';
    return url.toString().replace(/\/$/, '').toLowerCase();
  } catch {
    return String(value || '')
      .trim()
      .toLowerCase();
  }
}

export function getCategoryGroups(items) {
  const categories = new Map();
  for (const item of items) {
    const name = item.category?.trim() || 'Khác';
    const key = name.toLocaleLowerCase('vi');
    if (!categories.has(key)) categories.set(key, { key, name, products: new Map() });
    const products = categories.get(key).products;
    const productKey = normalizeProductKey(item.url || item.name);
    if (!products.has(productKey)) {
      products.set(productKey, {
        key: productKey,
        name: item.name,
        image: item.image,
        url: item.url,
        items: [],
        quantity: 0,
        prices: new Set(),
        addedAt: item.addedAt || '',
      });
    }
    const product = products.get(productKey);
    product.items.push(item);
    product.quantity += item.quantity;
    product.prices.add(item.unitPrice);
    if (item.addedAt && (!product.addedAt || item.addedAt < product.addedAt))
      product.addedAt = item.addedAt;
  }

  return [...categories.values()]
    .map((category) => {
      const products = [...category.products.values()]
        .map((product) => ({ ...product, picked: product.items.every((item) => item.picked) }))
        .sort((a, b) => a.addedAt.localeCompare(b.addedAt));
      return {
        ...category,
        products,
        picked: products.filter((product) => product.picked).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}
