import { useState } from 'react';
import { ImageOff, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function Panel({ as: Tag = 'section', className, ...props }) {
  return <Tag className={cn('rounded-xl border bg-card p-4 shadow-sm sm:p-6', className)} {...props} />;
}

export function SectionHeading({ title, description, action }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
    <div className="min-w-0">
      <h2 className="text-lg font-bold tracking-tight">{title}</h2>
      {description && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>}
    </div>
    {action}
  </div>;
}

export function EmptyState({ title, description }) {
  return <div className="rounded-lg border border-dashed px-4 py-10 text-center">
    <p className="text-sm font-semibold">{title}</p>
    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
  </div>;
}

export function ProductImage({ item, className }) {
  const [broken, setBroken] = useState('');
  return <span className={cn('grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground', className)}>
    {item.image && broken !== item.image
      ? <img className="h-full w-full bg-white object-contain" src={item.image} loading="lazy" alt="" onError={() => setBroken(item.image)} />
      : <ImageOff className="size-4 opacity-65" aria-hidden="true" />}
  </span>;
}

export function LoadingPage({ error, retry }) {
  return <div className="grid justify-items-start gap-3 py-8">
    {error ? <>
      <p className="font-semibold">Không tải được dữ liệu</p>
      <p className="text-sm text-muted-foreground">{error}</p>
      <Button type="button" variant="outline" onClick={retry}>Thử lại</Button>
    </> : <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Đang tải dữ liệu…
    </p>}
  </div>;
}
