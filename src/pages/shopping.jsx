import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { EmptyState, Panel, ProductImage, SectionHeading } from '@/components/shared';
import { MemberPicker } from '@/components/member-picker';
import { formatMoney, formatSavedAt, normalizeForSearch, normalizeProductKey } from '@/lib/products';
import { totalCost } from '@/lib/period';
import { cn } from '@/lib/utils';

let draftSequence = 0;

function createDraftItem(product, memberId, quantity) {
  draftSequence += 1;
  return {
    ...product,
    id: 'draft-' + Date.now().toString(36) + '-' + draftSequence,
    memberId,
    quantity,
    picked: false,
    delivered: false,
    addedAt: new Date().toISOString()
  };
}

function memberItems(period, memberId) {
  return period.items.filter((item) => item.memberId === memberId);
}

function readMember(key) {
  return localStorage.getItem('lotte-selected-member-' + key) || '';
}

export function ShoppingPage({ period, setPeriod, api, route }) {
  const [memberId, setMemberId] = useState(() => readMember(period.key));
  const [url, setUrl] = useState('');
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState(() => new Map());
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

  async function persistCart(id, lockAutosave = false) {
    const draft = draftsRef.current.get(id);
    if (!draft) return;
    const next = await api.period('/carts/' + encodeURIComponent(id), {
      method: 'PUT',
      body: { items: draft },
      headers: lockAutosave ? { 'x-lotte-lock-autosave': 'true' } : undefined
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
      if (results.every(Boolean)) toast.success('Danh sách đã chốt và giỏ nháp đã được tự động lưu.');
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
    row.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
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
      const product = await api.request('/api/extract', { method: 'POST', body: { url: productUrl } });
      const cart = latestItems(selectedId);
      const key = normalizeProductKey(product.url);
      const existing = cart.find((item) => normalizeProductKey(item.url) === key);
      const next = existing
        ? cart.map((item) => item.id === existing.id
          ? { ...item, ...product, quantity: Math.min(999, item.quantity + 1) }
          : item)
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
      const lastPeriod = await api.request(api.path('', previous.getFullYear(), previous.getMonth() + 1));
      const previousMember = lastPeriod.members.find((entry) =>
        entry.name.trim().toLowerCase() === member.name.trim().toLowerCase());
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
    updateDraft(selectedId, latestItems(selectedId).map((entry) => entry.id === item.id ? { ...entry, quantity } : entry));
  }

  function removeItem(id) {
    if (locked || busy) return;
    updateDraft(selectedId, latestItems(selectedId).filter((item) => item.id !== id));
  }

  function markDelivered(item, delivered) {
    void act(async () => {
      receive(await api.period('/items/' + encodeURIComponent(item.id), {
        method: 'PATCH', body: { delivered }
      }));
    });
  }

  return <div className="grid items-start gap-5 md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[24rem_minmax(0,1fr)]">
    <Panel as="aside" className="grid gap-6 md:sticky md:top-27">
      <section className="grid gap-4">
        <SectionHeading title={locked ? 'Chọn giỏ hàng' : 'Thêm sản phẩm'} />
        <form className="grid gap-4" onSubmit={addProduct} aria-busy={busy}>
          <div className="grid gap-2">
            <Label htmlFor="member" id="member-label">Thành viên</Label>
            <MemberPicker id="member" members={period.members} selected={member} onSelect={selectMember} disabled={busy} />
          </div>
          {!locked && <>
            <div className="grid gap-2">
              <Label htmlFor="productUrl">Link sản phẩm LOTTE Mart</Label>
              <Input id="productUrl" type="url" placeholder="https://www.lottemart.vn/…" className="h-11" value={url} onChange={(event) => setUrl(event.target.value)} disabled={busy || !selectedId} required />
            </div>
            <div className="grid gap-2">
              <Button className="h-11" type="submit" disabled={busy || !selectedId}>Thêm sản phẩm</Button>
              {period.members.length > 0 && <Button className="h-11" type="button" variant="outline" disabled={busy || !selectedId} onClick={copyPreviousMonth}>Sao chép tháng trước</Button>}
            </div>
          </>}
        </form>
      </section>
      {locked && <SearchCard period={period} query={query} setQuery={setQuery} busy={busy} onSelect={(item) => {
        selectMember(item.memberId);
        setTarget(item.id);
      }} />}
    </Panel>
    <Panel className="grid min-w-0 gap-5 sm:gap-6">
      <SectionHeading
        title={member ? 'Giỏ của ' + member.name : 'Giỏ cá nhân'}
        description={member && (dirty ? 'Có thay đổi chưa lưu' : formatSavedAt(member.cartSavedAt))}
        action={member && !locked && <Button className="h-11 min-w-20" type="button" onClick={saveCart} disabled={busy || !dirty}>Lưu</Button>}
      />
      {member && <Budget items={items} budget={member.budget ?? period.monthlyBudget} />}
      {items.length ? <CartTable items={items} locked={locked} busy={busy} savedById={savedById} target={target}
        onQuantity={changeQuantity} onRemove={removeItem} onDelivered={markDelivered} /> : <EmptyState title={member ? 'Giỏ đang trống' : 'Bạn chưa chọn thành viên'}
        description={member ? (locked ? 'Giỏ này chưa có sản phẩm đã lưu.' : 'Thêm link LOTTE Mart hoặc sao chép từ tháng trước.') : 'Chọn tên ở mục Thành viên để mở giỏ cá nhân.'} />}
    </Panel>
  </div>;
}

function Budget({ items, budget }) {
  const total = totalCost(items);
  const progress = budget > 0 ? Math.min(100, total * 100 / budget) : 0;
  return <div className="grid gap-3">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <p className="text-sm text-muted-foreground">Chi tiêu dự kiến</p>
        <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums">{formatMoney(total)}</p>
      </div>
      <p className="text-sm text-muted-foreground">Ngân sách <strong className="ml-1 font-medium text-foreground tabular-nums">{formatMoney(budget)}</strong></p>
    </div>
    <Progress value={progress} aria-label="Tỷ lệ sử dụng ngân sách" className={cn('h-2 bg-muted', total > budget && '[&>[data-slot=progress-indicator]]:bg-destructive')} />
  </div>;
}

// Below `lg` each row becomes a small grid, because the columns do not fit. Changing `display`
// removes the table semantics in some browsers, so the roles are written out.
const cell = 'lg:px-2 lg:py-3 lg:align-middle xl:px-3';

function CartTable({ items, locked, savedById, target, ...actions }) {
  const heading = 'px-2 py-2.5 xl:px-3 font-medium whitespace-nowrap';
  return <div className="lg:overflow-hidden lg:rounded-lg lg:border">
    <table role="table" aria-label="Danh sách món" className="block w-full text-sm lg:table">
      <thead role="rowgroup" className="sr-only lg:not-sr-only lg:table-header-group">
        <tr role="row" className="border-b bg-muted text-left text-xs text-muted-foreground">
          <th role="columnheader" scope="col" className={cn(heading, 'w-full')}>Sản phẩm</th>
          <th role="columnheader" scope="col" className={cn(heading, 'hidden text-right xl:table-cell')}>Đơn giá</th>
          <th role="columnheader" scope="col" className={cn(heading, 'text-center')}>Số lượng</th>
          <th role="columnheader" scope="col" className={cn(heading, 'text-right')}>Thành tiền</th>
          {locked ? <>
            <th role="columnheader" scope="col" className={cn(heading, 'text-center')}>Trạng thái</th>
            <th role="columnheader" scope="col" className={cn(heading, 'text-center')}>Đã lấy</th>
          </> : <th role="columnheader" scope="col" className={heading}><span className="sr-only">Xóa</span></th>}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block divide-y border-y lg:table-row-group lg:border-y-0">
        {items.map((item) => <CartRow key={item.id} item={item} locked={locked}
          pending={!savedById.has(item.id)} highlighted={target === item.id} {...actions} />)}
      </tbody>
    </table>
  </div>;
}

function CartRow({ item, locked, busy, pending, highlighted, onQuantity, onRemove, onDelivered }) {
  return <tr role="row" id={'item-' + item.id} tabIndex={-1} className={cn(
    'grid items-center gap-x-3 gap-y-2 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring lg:table-row',
    locked ? 'grid-cols-[auto_auto_1fr_auto]' : 'grid-cols-[auto_1fr_auto]', highlighted && 'product-focus')}>
    <td role="cell" className={cn(cell, 'col-span-full')}>
      <div className="flex min-w-0 items-center gap-3">
        <ProductImage item={item} />
        <div className="min-w-0">
          <a href={item.url} target="_blank" rel="noreferrer" className="wrap-anywhere font-medium hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring">{item.name}</a>
          <p className="mt-1 text-xs text-muted-foreground xl:hidden">{formatMoney(item.unitPrice)} / món</p>
        </div>
      </div>
    </td>
    <td role="cell" className={cn(cell, 'hidden text-right whitespace-nowrap text-muted-foreground tabular-nums xl:table-cell')}>{formatMoney(item.unitPrice)}</td>
    <td role="cell" className={cn(cell, 'text-center whitespace-nowrap tabular-nums')}>
      {locked ? <><span className="text-muted-foreground lg:sr-only">SL </span>{item.quantity}</>
        : <div className="inline-flex items-center rounded-md border bg-card">
          <Button type="button" size="icon" className="size-11 sm:size-9" variant="ghost" aria-label={'Giảm số lượng ' + item.name} disabled={busy || item.quantity <= 1} onClick={() => onQuantity(item, -1)}><Minus /></Button>
          <span className="min-w-6 text-center text-xs font-semibold">{item.quantity}</span>
          <Button type="button" size="icon" className="size-11 sm:size-9" variant="ghost" aria-label={'Tăng số lượng ' + item.name} disabled={busy || item.quantity >= 999} onClick={() => onQuantity(item, 1)}><Plus /></Button>
        </div>}
    </td>
    <td role="cell" className={cn(cell, 'text-right font-semibold whitespace-nowrap tabular-nums', locked && 'order-last lg:order-none')}>{formatMoney(item.unitPrice * item.quantity)}</td>
    {locked ? <>
      <td role="cell" className={cn(cell, 'text-center')}>
        <Badge variant="secondary" className={item.picked ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'}>{item.picked ? 'Đã mua' : 'Chưa mua'}</Badge>
      </td>
      <td role="cell" className={cn(cell, 'text-center')}>
        <Label className="min-h-11 cursor-pointer whitespace-nowrap lg:w-full lg:justify-center">
          <Checkbox checked={item.delivered} disabled={busy || pending} onCheckedChange={(value) => onDelivered(item, value === true)}
            aria-label={'Đã lấy ' + item.name} /> <span className="lg:hidden">Đã lấy</span>
        </Label>
      </td>
    </> : <td role="cell" className={cell}>
      <Button type="button" size="icon" variant="ghost" className="size-11 text-muted-foreground hover:text-destructive sm:size-9" aria-label={'Xóa ' + item.name} disabled={busy} onClick={() => onRemove(item.id)}><Trash2 /></Button>
    </td>}
  </tr>;
}

function SearchCard({ period, query, setQuery, onSelect, busy }) {
  const needle = normalizeForSearch(query.trim());
  const members = new Map(period.members.map((member) => [member.id, member.name]));
  const results = needle ? period.items
    .filter((item) => !item.delivered && normalizeForSearch(item.name).includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi') || (members.get(a.memberId) || '').localeCompare(members.get(b.memberId) || '', 'vi')) : [];
  return <section className="grid gap-3 border-t pt-5">
    <SectionHeading title="Tìm món chưa nhận" />
    <Input type="search" className="h-11" aria-label="Tìm tên sản phẩm" placeholder="Nhập tên sản phẩm" value={query} onChange={(event) => setQuery(event.target.value)} />
    {needle && (results.length ? <ul className="divide-y">
      {results.map((item) => <li key={item.id}>
        <button type="button" disabled={busy} onClick={() => onSelect(item)} className="flex min-h-11 w-full items-center gap-2.5 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
          <ProductImage item={item} className="size-9" />
          <span className="min-w-0 break-words text-sm font-medium">
            {item.name}
            <small className="block text-xs font-normal text-muted-foreground">{members.get(item.memberId) || 'Không rõ'} · SL {item.quantity}</small>
          </span>
        </button>
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">Không tìm thấy món phù hợp.</p>)}
  </section>;
}
