import { cn } from '@/lib/utils';

function Card({ as: Component = 'div', className, ...props }) {
  return (
    <Component
      data-slot="card"
      className={cn(
        'rounded-xl border bg-card p-5 text-card-foreground shadow-xs sm:p-6',
        className,
      )}
      {...props}
    />
  );
}

export { Card };
