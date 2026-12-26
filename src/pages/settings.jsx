import { useState } from 'react';
import { toast } from 'sonner';

import { SectionHeading } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

function formValues(period) {
  const special = new Set(period.specialBudgetMemberIds);
  return {
    membersText: period.members.map((member) => member.name).join('\n'),
    monthlyBudget: String(period.monthlyBudget),
    specialMonthlyBudget: period.specialMonthlyBudget ? String(period.specialMonthlyBudget) : '',
    specialMembersText: period.members
      .filter((member) => special.has(member.id))
      .map((member) => member.name)
      .join('\n'),
    shoppingLocked: period.shoppingLocked,
  };
}

export function SettingsPage({ period, setPeriod, api }) {
  const [values, setValues] = useState(() => formValues(period));
  const [saving, setSaving] = useState(false);

  function change(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const next = await api.period('/settings', { method: 'PUT', body: values });
      setPeriod(next);
      setValues(formValues(next));
      toast.success('Đã lưu cài đặt tháng.');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={save}
      aria-busy={saving}
      className="grid gap-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-6"
    >
      <Card className="grid min-w-0 content-start gap-4">
        <h2>
          <Label htmlFor="members" className="text-base font-semibold tracking-tight">
            Danh sách thành viên
          </Label>
        </h2>
        <div className="grid gap-2">
          <Textarea
            id="members"
            className="min-h-44 resize-y md:min-h-64"
            placeholder="Mỗi người một dòng"
            aria-describedby="member-help"
            value={values.membersText}
            onChange={(event) => change('membersText', event.target.value)}
            disabled={saving}
            required
          />
          <p id="member-help" className="text-sm text-muted-foreground">
            Nhập mỗi người trên một dòng.
          </p>
        </div>
      </Card>
      <Card className="grid min-w-0 content-start gap-4">
        <SectionHeading title="Ngân sách" />
        <BudgetInput
          id="monthly-budget"
          label="Ngân sách mỗi người"
          value={values.monthlyBudget}
          onChange={(value) => change('monthlyBudget', value)}
          disabled={saving}
        />
        <fieldset className="grid min-w-0 gap-3.5">
          <legend className="mb-3 w-full border-t pt-4 text-sm font-semibold">
            Ngân sách riêng
          </legend>
          <BudgetInput
            id="special-budget"
            label="Ngân sách cho nhóm này"
            value={values.specialMonthlyBudget}
            onChange={(value) => change('specialMonthlyBudget', value)}
            disabled={saving}
          />
          <div className="grid gap-2">
            <Label htmlFor="special-members">Thành viên áp dụng</Label>
            <Textarea
              id="special-members"
              rows={3}
              placeholder="Mỗi người một dòng"
              value={values.specialMembersText}
              onChange={(event) => change('specialMembersText', event.target.value)}
              disabled={saving}
            />
          </div>
        </fieldset>
      </Card>
      <Card
        as="div"
        className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 md:col-span-2"
      >
        <div className="flex min-h-11 items-center gap-4">
          <div className="min-w-0 flex-1">
            <Label htmlFor="shopping-locked" className="cursor-pointer font-semibold">
              Chốt danh sách
            </Label>
            <p id="lock-help" className="mt-1 text-sm leading-relaxed text-muted-foreground">
              Dừng thêm, sửa và xóa món trong giỏ.
            </p>
          </div>
          <Switch
            id="shopping-locked"
            aria-describedby="lock-help"
            className="relative before:absolute before:inset-[-14px] before:content-['']"
            checked={values.shoppingLocked}
            onCheckedChange={(value) => change('shoppingLocked', value)}
            disabled={saving}
          />
        </div>
        <Button className="w-full sm:w-auto" type="submit" disabled={saving}>
          {saving ? 'Đang lưu…' : 'Lưu cài đặt'}
        </Button>
      </Card>
    </form>
  );
}

function BudgetInput({ id, label, value, onChange, disabled }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          className="pr-14 tabular-nums"
        />
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs font-medium text-muted-foreground">
          VND
        </span>
      </div>
    </div>
  );
}
