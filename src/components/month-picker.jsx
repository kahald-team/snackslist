import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const firstYear = 2000;
const lastYear = 2100;
const months = Array.from({ length: 12 }, (_, index) => index + 1);

export function MonthPicker({ year, month, onSelect }) {
  const [open, setOpen] = useState(false);
  const [yearText, setYearText] = useState(String(year));
  const yearId = useId();
  const displayYear = Number(yearText);
  const validYear = yearText.length === 4 && displayYear >= firstYear && displayYear <= lastYear;
  const label = 'Tháng ' + String(month).padStart(2, '0') + '/' + year;

  function toggle(opening) {
    if (opening) setYearText(String(year));
    setOpen(opening);
  }

  function stepYear(step) {
    const next = (validYear ? displayYear : year) + step;
    setYearText(String(Math.min(lastYear, Math.max(firstYear, next))));
  }

  function choose(selectedMonth) {
    setOpen(false);
    if (displayYear !== year || selectedMonth !== month) onSelect(displayYear, selectedMonth);
  }

  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={'Chọn tháng, ' + label}
          className="gap-2 bg-card px-2.5 data-[state=open]:border-ring sm:h-9"
        >
          <CalendarDays
            className="hidden size-4 sm:block text-muted-foreground"
            aria-hidden="true"
          />
          <span className="tabular-nums">
            <span className="hidden sm:inline">Tháng </span>
            {label.replace('Tháng ', '')}
          </span>
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        aria-label="Chọn tháng và năm"
        className="max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain p-0"
      >
        <div className="flex items-center justify-between gap-1 border-b p-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Năm trước"
            disabled={validYear && displayYear === firstYear}
            onClick={() => stepYear(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <div className="flex items-center gap-2">
            <Label htmlFor={yearId} className="text-muted-foreground">
              Năm
            </Label>
            <Input
              id={yearId}
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={yearText}
              onChange={(event) => setYearText(event.target.value.replace(/[^0-9]/g, ''))}
              aria-invalid={!validYear && yearText.length === 4}
              aria-describedby={!validYear ? yearId + '-hint' : undefined}
              className="h-9 w-16 text-center font-semibold tabular-nums"
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Năm sau"
            disabled={validYear && displayYear === lastYear}
            onClick={() => stepYear(1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        {!validYear && (
          <p id={yearId + '-hint'} className="px-3 pt-3 text-xs text-muted-foreground">
            Nhập năm từ {firstYear} đến {lastYear}.
          </p>
        )}
        <div className="grid grid-cols-3 gap-1.5 p-2.5" role="group" aria-label="Tháng">
          {months.map((item) => (
            <Button
              key={item}
              type="button"
              variant="ghost"
              disabled={!validYear}
              aria-pressed={displayYear === year && item === month}
              onClick={() => choose(item)}
              className="h-11 min-w-0 px-1 font-normal aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-accent-foreground"
            >
              Tháng {item}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
