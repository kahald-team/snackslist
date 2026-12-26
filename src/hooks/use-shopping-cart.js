import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { toast } from 'sonner';

import { normalizeProductKey } from '@/lib/products';

function createDraftItem(product, memberId, quantity) {
  return {
    ...product,
    id: 'draft-' + crypto.randomUUID(),
    memberId,
    quantity,
    picked: false,
    delivered: false,
    addedAt: new Date().toISOString(),
  };
}

function memberItems(period, memberId) {
  return period.items.filter((item) => item.memberId === memberId);
}

function readMember(key) {
  return localStorage.getItem('lotte-selected-member-' + key) || '';
}

export function useShoppingCart({ period, setPeriod, api, route }) {
  const [memberId, setMemberId] = useState(() => readMember(period.key));
  const [url, setUrl] = useState('');
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState(() => new Map());
  // Async saves and SSE callbacks need the latest drafts, even before React renders.
  const draftsRef = useRef(drafts);
  const periodRef = useRef(period);
  const queue = useRef(Promise.resolve());
  const actionActive = useRef(false);
  const refreshQueued = useRef(false);

  const member = period.members.find((item) => item.id === memberId);
  const selectedId = member?.id || '';
  const locked = period.shoppingLocked;
  const savedItems = memberItems(period, selectedId);
  const savedById = new Map(savedItems.map((item) => [item.id, item]));
  const dirty = drafts.has(selectedId);
  const items = (drafts.get(selectedId) || savedItems).map((item) => {
    const saved = savedById.get(item.id);
    return saved ? { ...item, picked: saved.picked, delivered: saved.delivered } : item;
  });

  // Serialize saves and refreshes so a late response cannot replace newer cart state.
  const enqueue = useCallback((operation) => {
    const result = queue.current.then(operation);
    queue.current = result.catch(() => {});
    return result;
  }, []);

  function receive(next) {
    periodRef.current = next;
    setPeriod(next);
  }

  function updateDraft(id, nextItems) {
    const next = new Map(draftsRef.current);
    if (nextItems) next.set(id, nextItems);
    else next.delete(id);
    draftsRef.current = next;
    setDrafts(next);
  }

  function latestItems(id) {
    return draftsRef.current.get(id) || memberItems(periodRef.current, id);
  }

  function selectMember(id) {
    setMemberId(id);
    setUrl('');
    setTarget('');
    if (id) localStorage.setItem('lotte-selected-member-' + period.key, id);
    else localStorage.removeItem('lotte-selected-member-' + period.key);
  }

  function selectProduct(item) {
    selectMember(item.memberId);
    setTarget(item.id);
  }

  async function persistCart(id, lockAutosave = false) {
    const draft = draftsRef.current.get(id);
    if (!draft) return;
    const next = await api.period('/carts/' + encodeURIComponent(id), {
      method: 'PUT',
      body: { items: draft },
      headers: lockAutosave ? { 'x-lotte-lock-autosave': 'true' } : undefined,
    });
    receive(next);
    updateDraft(id, null);
  }

  const refresh = useEffectEvent(() => {
    if (refreshQueued.current) return;
    refreshQueued.current = true;
    void enqueue(async () => {
      refreshQueued.current = false;
      const wasLocked = periodRef.current.shoppingLocked;
      const next = await api.period();
      receive(next);
      if (wasLocked || !next.shoppingLocked || !draftsRef.current.size) return;

      const results = [];
      for (const id of draftsRef.current.keys()) {
        try {
          await persistCart(id, true);
          results.push(true);
        } catch {
          results.push(false);
        }
      }
      if (results.every(Boolean))
        toast.success('Danh sách đã chốt và giỏ nháp đã được tự động lưu.');
      else toast.error('Danh sách đã chốt nhưng có giỏ nháp chưa thể lưu.');
    }).catch(() => {});
  });

  useEffect(() => {
    const stopWatching = api.watch(() => refresh());
    const warnUnsaved = (event) => {
      if (!draftsRef.current.size) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnUnsaved);
    return () => {
      stopWatching();
      window.removeEventListener('beforeunload', warnUnsaved);
    };
  }, [api]);

  useEffect(() => {
    if (!target) return;
    const row = document.getElementById('item-' + target);
    if (!row) return;
    row.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center',
    });
    row.focus({ preventScroll: true });
    const timer = window.setTimeout(() => setTarget(''), 2000);
    return () => window.clearTimeout(timer);
  }, [target]);

  async function act(operation) {
    if (actionActive.current) return;
    actionActive.current = true;
    setBusy(true);
    try {
      await enqueue(operation);
    } catch (error) {
      toast.error(error.message);
    } finally {
      actionActive.current = false;
      setBusy(false);
    }
  }

  function addProduct(event) {
    event.preventDefault();
    const productUrl = url.trim();
    if (!selectedId || !productUrl) return;
    void act(async () => {
      if (periodRef.current.shoppingLocked) return;
      const product = await api.request('/api/extract', {
        method: 'POST',
        body: { url: productUrl },
      });
      const cart = latestItems(selectedId);
      const key = normalizeProductKey(product.url);
      const existing = cart.find((item) => normalizeProductKey(item.url) === key);
      const next = existing
        ? cart.map((item) =>
            item.id === existing.id
              ? { ...item, ...product, quantity: Math.min(999, item.quantity + 1) }
              : item,
          )
        : [...cart, createDraftItem(product, selectedId, 1)];
      updateDraft(selectedId, next);
      setUrl('');
      toast.success('Đã thêm vào giỏ nháp. Bấm Lưu để xác nhận.');
    });
  }

  function copyPreviousMonth() {
    if (!member) return;
    void act(async () => {
      if (periodRef.current.shoppingLocked) return;
      const previous = new Date(route.year, route.month - 2, 1);
      const lastPeriod = await api.request(
        api.path('', previous.getFullYear(), previous.getMonth() + 1),
      );
      const previousMember = lastPeriod.members.find(
        (entry) => entry.name.trim().toLowerCase() === member.name.trim().toLowerCase(),
      );
      const previousItems = previousMember ? memberItems(lastPeriod, previousMember.id) : [];
      if (!previousItems.length) {
        toast.info('Không có sản phẩm nào ở tháng trước cho thành viên này.');
        return;
      }
      const cart = latestItems(selectedId);
      const existing = new Set(cart.map((item) => normalizeProductKey(item.url)));
      const additions = previousItems
        .filter((item) => !existing.has(normalizeProductKey(item.url)))
        .map((item) => createDraftItem(item, selectedId, item.quantity));
      if (!additions.length) {
        toast.info('Giỏ hàng đã có đủ sản phẩm của tháng trước.');
        return;
      }
      updateDraft(selectedId, [...cart, ...additions]);
      toast.success('Đã sao chép ' + additions.length + ' sản phẩm. Bấm Lưu để xác nhận.');
    });
  }

  function saveCart() {
    if (!selectedId || !dirty) return;
    void act(async () => {
      if (periodRef.current.shoppingLocked) return;
      await persistCart(selectedId);
      toast.success('Đã lưu giỏ hàng.');
    });
  }

  function changeQuantity(item, delta) {
    if (locked || busy) return;
    const quantity = Math.max(1, Math.min(999, item.quantity + delta));
    updateDraft(
      selectedId,
      latestItems(selectedId).map((entry) =>
        entry.id === item.id ? { ...entry, quantity } : entry,
      ),
    );
  }

  function removeItem(id) {
    if (locked || busy) return;
    updateDraft(
      selectedId,
      latestItems(selectedId).filter((item) => item.id !== id),
    );
  }

  function markDelivered(item, delivered) {
    void act(async () => {
      receive(
        await api.period('/items/' + encodeURIComponent(item.id), {
          method: 'PATCH',
          body: { delivered },
        }),
      );
    });
  }

  return {
    member,
    selectedId,
    locked,
    items,
    dirty,
    busy,
    url,
    setUrl,
    query,
    setQuery,
    target,
    selectProduct,
    savedById,
    selectMember,
    addProduct,
    copyPreviousMonth,
    saveCart,
    changeQuantity,
    removeItem,
    markDelivered,
  };
}
