import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Badge } from '@/components/ui/badge';
import { Toaster } from '@/components/ui/sonner';
import { MonthPicker } from '@/components/month-picker';
import { LoadingPage } from '@/components/shared';
import { ShoppingPage } from '@/pages/shopping';
import { SettingsPage } from '@/pages/settings';
import { SummaryPage } from '@/pages/summary';
import { createPeriodApi, getRoute, pathFor } from '@/lib/period';
import { cn } from '@/lib/utils';
import '@fontsource-variable/inter';
import './styles.css';

const pages = {
  shopping: { label: 'Giỏ hàng', page: ShoppingPage },
  summary: { label: 'Mua hàng', page: SummaryPage },
  settings: { label: 'Cài đặt', page: SettingsPage }
};

const route = getRoute();
const api = createPeriodApi(route);

function Header() {
  const showNavigation = route.view !== 'shopping';
  return <header className="border-b bg-background">
    <div className={cn('mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-x-5 px-4 sm:gap-x-9 sm:px-8', showNavigation ? 'pt-2 sm:pt-0' : 'py-2')}>
      <a href={pathFor('shopping', route.year, route.month)} className="flex min-h-11 shrink-0 items-center gap-2 rounded-sm text-base font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-ring">
        Snacks List <span className="border-l pl-2 text-xs font-medium tracking-normal text-muted-foreground">SWE1</span>
      </a>
      {showNavigation && <nav className="order-last flex w-full items-stretch gap-5 sm:order-none sm:w-auto sm:gap-6" aria-label="Trang chính">
        {Object.entries(pages).map(([view, { label }]) => <a
          key={view}
          href={pathFor(view, route.year, route.month)}
          aria-current={route.view === view ? 'page' : undefined}
          className={cn('flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-0.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring sm:min-h-16', route.view === view ? 'border-b-primary font-semibold' : 'font-medium text-muted-foreground hover:text-foreground')}
        >
          {label}
        </a>)}
      </nav>}
      <MonthPicker year={route.year} month={route.month} onSelect={(year, month) => window.location.assign(pathFor(route.view, year, month))} />
    </div>
  </header>;
}

function App() {
  const [period, setPeriod] = useState(null);
  const [error, setError] = useState('');
  const { label, page: Page } = pages[route.view];

  const load = useCallback(async () => {
    setError('');
    try {
      setPeriod(await api.period());
    } catch (failure) {
      setError(failure.message);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return <>
    <Header />
    <main className="mx-auto max-w-6xl px-4 pb-12 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pt-6 pb-4 sm:pt-9 sm:pb-5">
        <h1 className="text-[1.65rem] leading-tight font-semibold tracking-tight sm:text-[2rem]">{label}</h1>
        {period?.shoppingLocked && <Badge variant="secondary" className="rounded-md px-2.5 py-1 text-xs">
          Danh sách đã chốt
        </Badge>}
      </div>
      <div className="mt-6 sm:mt-8">
        {period ? <Page route={route} api={api} period={period} setPeriod={setPeriod} /> : <LoadingPage error={error} retry={load} />}
      </div>
    </main>
    <Toaster theme="light" position="bottom-right" />
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
