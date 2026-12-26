import { ChevronRight, LoaderCircle } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { toast } from 'sonner';

import { EmptyState, ProductImage, SectionHeading } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { forEachLinkBatch, totalCost } from '@/lib/period';
import { formatMoney, getCategoryGroups } from '@/lib/products';

export function SummaryPage({ period, setPeriod, api }) {
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const active = useRef(false);
  const version = useRef(0);
  const backfillStarted = useRef(false);
  const groups = getCategoryGroups(period.items);
  const productCount = groups.reduce((count, group) => count + group.products.length, 0);
  const pickedCount = groups.reduce((count, group) => count + group.picked, 0);

  const refresh = useEffectEvent(async () => {
    if (active.current) return;
    const ticket = ++version.current;
    try {
      const next = await api.period();
      if (ticket !== version.current) return;
      setPeriod(next);
      if (
        !backfillStarted.current &&
        next.items.some((item) => !item.category || item.category === 'Khác')
      ) {
        backfillStarted.current = true;
        await perform('categories', async () => {
          await forEachLinkBatch(
            next.items.filter((item) => !item.category || item.category === 'Khác'),
            async (urls) => {
              setPeriod(await api.period('/categories', { method: 'POST', body: { urls } }));
            },
          );
        });
      }
    } catch {
      // Keep the last visible list until the next refresh.
    }
  });

  useEffect(() => {
    return api.watch(() => {
      void refresh();
    });
  }, [api]);

  async function perform(name, action) {
    if (active.current) return;
    active.current = true;
    version.current += 1;
    setBusy(name);
    try {
      await action();
    } catch (error) {
      toast.error(error.message);
    } finally {
      active.current = false;
      setBusy('');
    }
  }

  function syncProducts() {
    void perform('sync', async () => {
      let updated = 0;
      let removed = 0;
      let failed = 0;
      setProgress('');
      await forEachLinkBatch(period.items, async (urls, done, total) => {
        const result = await api.period('/sync', { method: 'POST', body: { urls } });
        setPeriod(result.period);
        setProgress(done + '/' + total);
        updated += result.priceUpdates.length;
        removed += result.removedItems.length;
        failed += result.errors.length;
      });
      const changes = [];
      if (updated) changes.push(updated + ' lượt cập nhật giá');
      if (removed) changes.push(removed + ' món hết hàng đã xóa');
      const message = changes.length
        ? changes.join(' · ')
        : 'Không có thay đổi về giá hoặc tồn kho';
      if (failed)
        toast.warning(message + ' · ' + failed + ' món chưa đọc được giá, vẫn giữ trong giỏ');
      else toast.success(message);
    });
  }

  function togglePicked(product, picked) {
    void perform('picked', async () => {
      setPeriod(
        await api.period('/items', {
          method: 'PATCH',
          body: { itemIds: product.items.map((item) => item.id), picked },
        }),
      );
    });
  }

  return (
    <div className="grid gap-6">
      <Card
        as="dl"
        className="grid grid-cols-2 gap-5 sm:grid-cols-3 sm:divide-x"
        aria-label="Tổng hợp mua hàng"
      >
        <Metric label="Mặt hàng" value={productCount} />
        <Metric label="Đã mua đủ" value={pickedCount + ' / ' + productCount} />
        <Metric label="Tổng dự kiến" value={formatMoney(totalCost(period.items))} />
      </Card>
      <Card className="grid gap-4">
        <SectionHeading
          title="Khu vực lấy hàng"
          action={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" asChild>
                <a href={api.path('/export')} download>
                  Xuất Excel
                </a>
              </Button>
              <Button
                variant="outline"
                type="button"
                disabled={Boolean(busy) || !period.items.length}
                onClick={syncProducts}
              >
                {busy === 'sync' && (
                  <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
                )}
                {busy === 'sync' ? 'Đang đồng bộ ' + progress + '…' : 'Đồng bộ giá'}
              </Button>
            </div>
          }
        />
        {groups.length ? (
          <ul className="divide-y border-y">
            {groups.map((group) => (
              <li key={group.key}>
                <Category group={group} busy={Boolean(busy)} onPicked={togglePicked} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="Chưa có sản phẩm để mua"
            description="Sản phẩm xuất hiện sau khi thành viên lưu giỏ hàng."
          />
        )}
      </Card>
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="min-w-0 last:col-span-2 sm:px-6 sm:first:pl-0 sm:last:col-span-1 sm:last:pr-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold wrap-anywhere tracking-tight tabular-nums">
        {value}
      </dd>
    </div>
  );
}

function Category({ group, busy, onPicked }) {
  const count = group.products.length;
  const total = group.products.reduce((sum, product) => sum + totalCost(product.items), 0);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="control min-h-16 w-full gap-3 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring sm:gap-5"
        >
          <span className="min-w-0 flex-1">
            <strong className="block wrap-anywhere text-sm font-semibold">{group.name}</strong>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {count} mặt hàng · {formatMoney(total)}
            </span>
          </span>
          <Badge variant="secondary">
            {group.picked}/{count} đã mua
          </Badge>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="pr-7">
          <DialogTitle>{group.name}</DialogTitle>
          <DialogDescription>
            {group.picked}/{count} mặt hàng đã mua · {formatMoney(total)}
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y border-y">
          {group.products.map((product) => (
            <ProductToBuy key={product.key} product={product} busy={busy} onPicked={onPicked} />
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function ProductToBuy({ product, busy, onPicked }) {
  const prices = [...product.prices].sort((a, b) => a - b);
  const price =
    prices.length > 1
      ? formatMoney(prices[0]) + ' – ' + formatMoney(prices.at(-1))
      : formatMoney(prices[0]);
  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <ProductImage item={product} />
        <div className="min-w-0">
          <a
            href={product.url}
            target="_blank"
            rel="noreferrer"
            className="break-words text-sm font-medium hover:text-primary hover:underline"
          >
            {product.name}
          </a>
          <p className="mt-1 text-xs text-muted-foreground">
            SL {product.quantity} · {price} / món
          </p>
        </div>
      </div>
      <Label className="min-h-11 cursor-pointer whitespace-nowrap text-sm">
        <Checkbox
          checked={product.picked}
          disabled={busy}
          onCheckedChange={(value) => onPicked(product, value === true)}
          aria-label={'Đã mua ' + product.name}
        />
        Đã mua
      </Label>
    </li>
  );
}
