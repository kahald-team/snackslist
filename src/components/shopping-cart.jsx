import { Minus, Plus, Trash2 } from 'lucide-react';

import { ProductImage, SectionHeading } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { totalCost } from '@/lib/period';
import { formatMoney, normalizeForSearch } from '@/lib/products';
import { cn } from '@/lib/utils';

export function CartBudget({ items, budget }) {
  const total = totalCost(items);
  const progress = budget > 0 ? Math.min(100, (total * 100) / budget) : 0;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">Chi tiêu dự kiến</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
            {formatMoney(total)}
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          Ngân sách{' '}
          <strong className="ml-1 font-medium text-foreground tabular-nums">
            {formatMoney(budget)}
          </strong>
        </p>
      </div>
      <Progress
        value={progress}
        aria-label="Tỷ lệ sử dụng ngân sách"
        className={cn(
          'h-2 bg-muted',
          total > budget && '[&>[data-slot=progress-indicator]]:bg-destructive',
        )}
      />
    </div>
  );
}

// Below `lg` each row becomes a small grid, because the columns do not fit. Changing `display`
// removes the table semantics in some browsers, so the roles are written out.
const cell = 'lg:px-2 lg:py-3 lg:align-middle xl:px-3';

export function CartTable({ items, locked, savedById, target, ...actions }) {
  const heading = 'px-2 py-2.5 xl:px-3 font-medium whitespace-nowrap';
  return (
    <div className="lg:overflow-hidden lg:rounded-lg lg:border">
      <table role="table" aria-label="Danh sách món" className="block w-full text-sm lg:table">
        <thead role="rowgroup" className="sr-only lg:not-sr-only lg:table-header-group">
          <tr role="row" className="border-b bg-muted text-left text-xs text-muted-foreground">
            <th role="columnheader" scope="col" className={cn(heading, 'w-full')}>
              Sản phẩm
            </th>
            <th
              role="columnheader"
              scope="col"
              className={cn(heading, 'hidden text-right xl:table-cell')}
            >
              Đơn giá
            </th>
            <th role="columnheader" scope="col" className={cn(heading, 'text-center')}>
              Số lượng
            </th>
            <th role="columnheader" scope="col" className={cn(heading, 'text-right')}>
              Thành tiền
            </th>
            {locked ? (
              <>
                <th role="columnheader" scope="col" className={cn(heading, 'text-center')}>
                  Trạng thái
                </th>
                <th role="columnheader" scope="col" className={cn(heading, 'text-center')}>
                  Đã lấy
                </th>
              </>
            ) : (
              <th role="columnheader" scope="col" className={heading}>
                <span className="sr-only">Xóa</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block divide-y border-y lg:table-row-group lg:border-y-0">
          {items.map((item) => (
            <CartRow
              key={item.id}
              item={item}
              locked={locked}
              pending={!savedById.has(item.id)}
              highlighted={target === item.id}
              {...actions}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CartRow({ item, locked, busy, pending, highlighted, onQuantity, onRemove, onDelivered }) {
  return (
    <tr
      role="row"
      id={'item-' + item.id}
      tabIndex={-1}
      className={cn(
        'grid items-center gap-x-3 gap-y-2 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring lg:table-row',
        locked ? 'grid-cols-[auto_auto_1fr_auto]' : 'grid-cols-[auto_1fr_auto]',
        highlighted && 'product-focus',
      )}
    >
      <td role="cell" className={cn(cell, 'col-span-full')}>
        <div className="flex min-w-0 items-center gap-3">
          <ProductImage item={item} />
          <div className="min-w-0">
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="wrap-anywhere font-medium hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {item.name}
            </a>
            <p className="mt-1 text-xs text-muted-foreground xl:hidden">
              {formatMoney(item.unitPrice)} / món
            </p>
          </div>
        </div>
      </td>
      <td
        role="cell"
        className={cn(
          cell,
          'hidden text-right whitespace-nowrap text-muted-foreground tabular-nums xl:table-cell',
        )}
      >
        {formatMoney(item.unitPrice)}
      </td>
      <td role="cell" className={cn(cell, 'text-center whitespace-nowrap tabular-nums')}>
        {locked ? (
          <>
            <span className="text-muted-foreground lg:sr-only">SL </span>
            {item.quantity}
          </>
        ) : (
          <div className="inline-flex items-center rounded-md border bg-card">
            <Button
              type="button"
              size="icon"
              className="size-11 sm:size-9"
              variant="ghost"
              aria-label={'Giảm số lượng ' + item.name}
              disabled={busy || item.quantity <= 1}
              onClick={() => onQuantity(item, -1)}
            >
              <Minus />
            </Button>
            <span className="min-w-6 text-center text-xs font-semibold">{item.quantity}</span>
            <Button
              type="button"
              size="icon"
              className="size-11 sm:size-9"
              variant="ghost"
              aria-label={'Tăng số lượng ' + item.name}
              disabled={busy || item.quantity >= 999}
              onClick={() => onQuantity(item, 1)}
            >
              <Plus />
            </Button>
          </div>
        )}
      </td>
      <td
        role="cell"
        className={cn(
          cell,
          'text-right font-semibold whitespace-nowrap tabular-nums',
          locked && 'order-last lg:order-none',
        )}
      >
        {formatMoney(item.unitPrice * item.quantity)}
      </td>
      {locked ? (
        <>
          <td role="cell" className={cn(cell, 'text-center')}>
            <Badge
              variant="secondary"
              className={
                item.picked ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'
              }
            >
              {item.picked ? 'Đã mua' : 'Chưa mua'}
            </Badge>
          </td>
          <td role="cell" className={cn(cell, 'text-center')}>
            <Label className="min-h-11 cursor-pointer whitespace-nowrap lg:w-full lg:justify-center">
              <Checkbox
                checked={item.delivered}
                disabled={busy || pending}
                onCheckedChange={(value) => onDelivered(item, value === true)}
                aria-label={'Đã lấy ' + item.name}
              />{' '}
              <span className="lg:hidden">Đã lấy</span>
            </Label>
          </td>
        </>
      ) : (
        <td role="cell" className={cell}>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11 text-muted-foreground hover:text-destructive sm:size-9"
            aria-label={'Xóa ' + item.name}
            disabled={busy}
            onClick={() => onRemove(item.id)}
          >
            <Trash2 />
          </Button>
        </td>
      )}
    </tr>
  );
}

export function MemberProductSearch({ period, query, setQuery, onSelect, busy }) {
  const needle = normalizeForSearch(query.trim());
  const members = new Map(period.members.map((member) => [member.id, member.name]));
  const results = needle
    ? period.items
        .filter((item) => !item.delivered && normalizeForSearch(item.name).includes(needle))
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name, 'vi') ||
            (members.get(a.memberId) || '').localeCompare(members.get(b.memberId) || '', 'vi'),
        )
    : [];
  return (
    <section className="grid gap-3 border-t pt-5">
      <SectionHeading title="Tìm món chưa nhận" />
      <Input
        type="search"
        className="h-11 sm:h-9"
        aria-label="Tìm tên sản phẩm"
        placeholder="Nhập tên sản phẩm"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {needle &&
        (results.length ? (
          <ul className="divide-y">
            {results.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSelect(item)}
                  className="control min-h-11 w-full gap-2.5 py-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <ProductImage item={item} className="size-9" />
                  <span className="min-w-0 break-words text-sm font-medium">
                    {item.name}
                    <small className="block text-xs font-normal text-muted-foreground">
                      {members.get(item.memberId) || 'Không rõ'} · SL {item.quantity}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Không tìm thấy món phù hợp.</p>
        ))}
    </section>
  );
}
