import { MemberPicker } from '@/components/member-picker';
import { EmptyState, SectionHeading } from '@/components/shared';
import { CartBudget, CartTable, MemberProductSearch } from '@/components/shopping-cart';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useShoppingCart } from '@/hooks/use-shopping-cart';
import { formatSavedAt } from '@/lib/products';

export function ShoppingPage({ period, setPeriod, api, route }) {
  const {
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
  } = useShoppingCart({ period, setPeriod, api, route });

  return (
    <div className="grid items-start gap-5 md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-6">
      <Card as="aside" className="grid gap-6 md:sticky md:top-22">
        <section className="grid gap-4">
          <SectionHeading title={locked ? 'Chọn giỏ hàng' : 'Thêm sản phẩm'} />
          <form className="grid gap-4" onSubmit={addProduct} aria-busy={busy}>
            <div className="grid gap-2">
              <Label htmlFor="member" id="member-label">
                Thành viên
              </Label>
              <MemberPicker
                id="member"
                members={period.members}
                selected={member}
                onSelect={selectMember}
                disabled={busy}
              />
            </div>
            {!locked && (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="productUrl">Link sản phẩm LOTTE Mart</Label>
                  <Input
                    id="productUrl"
                    type="url"
                    placeholder="https://www.lottemart.vn/…"
                    className="h-11 sm:h-9"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    disabled={busy || !selectedId}
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Button type="submit" disabled={busy || !selectedId}>
                    Thêm sản phẩm
                  </Button>
                  {period.members.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy || !selectedId}
                      onClick={copyPreviousMonth}
                    >
                      Sao chép tháng trước
                    </Button>
                  )}
                </div>
              </>
            )}
          </form>
        </section>
        {locked && (
          <MemberProductSearch
            period={period}
            query={query}
            setQuery={setQuery}
            busy={busy}
            onSelect={selectProduct}
          />
        )}
      </Card>
      <Card className="grid min-w-0 gap-5 sm:gap-6">
        <SectionHeading
          title={member ? 'Giỏ của ' + member.name : 'Giỏ cá nhân'}
          description={
            member && (dirty ? 'Có thay đổi chưa lưu' : formatSavedAt(member.cartSavedAt))
          }
          action={
            member &&
            !locked && (
              <Button
                className="min-w-20"
                type="button"
                onClick={saveCart}
                disabled={busy || !dirty}
              >
                Lưu
              </Button>
            )
          }
        />
        {member && <CartBudget items={items} budget={member.budget ?? period.monthlyBudget} />}
        {items.length ? (
          <CartTable
            items={items}
            locked={locked}
            busy={busy}
            savedById={savedById}
            target={target}
            onQuantity={changeQuantity}
            onRemove={removeItem}
            onDelivered={markDelivered}
          />
        ) : (
          <EmptyState
            title={member ? 'Giỏ đang trống' : 'Bạn chưa chọn thành viên'}
            description={
              member
                ? locked
                  ? 'Giỏ này chưa có sản phẩm đã lưu.'
                  : 'Thêm link LOTTE Mart hoặc sao chép từ tháng trước.'
                : 'Chọn tên ở mục Thành viên để mở giỏ cá nhân.'
            }
          />
        )}
      </Card>
    </div>
  );
}
