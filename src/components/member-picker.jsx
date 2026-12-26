import { Check, ChevronsUpDown, X } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { normalizeForSearch } from '@/lib/products';
import { cn } from '@/lib/utils';

function filterMember(_value, query, keywords = []) {
  const search = normalizeForSearch(query.trim());
  return keywords.some((keyword) => normalizeForSearch(keyword).includes(search)) ? 1 : 0;
}

export function MemberPicker({ id, members, selected, onSelect, disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerText =
    selected?.name || (members.length ? 'Chọn tên của bạn' : 'Chưa có thành viên');

  function toggle(opening) {
    if (opening) setQuery('');
    setOpen(opening);
  }

  function choose(id) {
    onSelect(id);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-labelledby={id + '-label ' + id + '-value'}
          disabled={disabled || !members.length}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            toggle(true);
          }}
          className={cn(
            'w-full justify-between border-input bg-card px-3 font-normal data-[state=open]:border-ring',
            !selected && 'text-muted-foreground',
          )}
        >
          <span id={id + '-value'} className="min-w-0 truncate">
            {triggerText}
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        aria-label="Chọn thành viên"
        className="w-(--radix-popover-trigger-width) max-w-[calc(100vw-1.5rem)] overflow-hidden p-0"
      >
        <Command label="Thành viên" filter={filterMember} loop>
          <CommandInput
            placeholder="Tìm thành viên…"
            aria-label="Tìm thành viên"
            value={query}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-[min(15rem,calc(var(--radix-popover-content-available-height)_-_3rem))] overscroll-contain [scrollbar-color:var(--input)_transparent] [scrollbar-width:thin]">
            <CommandEmpty>Không tìm thấy thành viên.</CommandEmpty>
            <CommandGroup className="p-1.5">
              {members.map((member) => (
                <CommandItem
                  key={member.id}
                  value={member.id}
                  keywords={[member.name]}
                  onSelect={() => choose(member.id)}
                  className="min-h-11 cursor-pointer justify-between px-2.5"
                >
                  <span
                    className={cn(
                      'min-w-0 wrap-anywhere',
                      member.id === selected?.id && 'font-medium',
                    )}
                  >
                    {member.name}
                  </span>
                  {member.id === selected?.id && (
                    <>
                      <Check className="shrink-0 text-accent-foreground" aria-hidden="true" />
                      <span className="sr-only">Đang chọn</span>
                    </>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
            {selected && (
              <>
                <CommandSeparator />
                <CommandGroup className="p-1.5">
                  <CommandItem
                    value="clear-member"
                    keywords={['Bỏ chọn']}
                    onSelect={() => choose('')}
                    className="min-h-10 cursor-pointer gap-2 px-2.5 text-muted-foreground"
                  >
                    <X aria-hidden="true" /> Bỏ chọn
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
