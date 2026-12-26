import './styles.css';

import { LockKeyhole, Moon, ShoppingBag, Sun } from 'lucide-react';
import { ThemeProvider, useTheme } from 'next-themes';
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { MonthPicker } from '@/components/month-picker';
import { LoadingPage } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import { createPeriodApi, getRoute, pathFor } from '@/lib/period';
import { cn } from '@/lib/utils';
import { SettingsPage } from '@/pages/settings';
import { ShoppingPage } from '@/pages/shopping';
import { SummaryPage } from '@/pages/summary';

const pages = {
  shopping: {
    label: 'Giỏ hàng',
    description: 'Dán link LOTTE Mart, kiểm tra ngân sách rồi lưu giỏ của bạn.',
    page: ShoppingPage,
  },
  summary: {
    label: 'Mua hàng',
    description: 'Danh sách gom theo khu vực để đi lấy hàng.',
    page: SummaryPage,
  },
  settings: {
    label: 'Cài đặt',
    description: 'Thành viên, ngân sách và chốt danh sách của tháng.',
    page: SettingsPage,
  },
};

const route = getRoute();
const api = createPeriodApi(route);
const container = 'mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8';

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="text-muted-foreground"
      aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className={cn(container, 'flex h-16 items-center gap-2')}>
        <a
          href={pathFor('shopping', route.year, route.month)}
          className="control min-h-11 shrink-0 gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ShoppingBag className="size-5 text-muted-foreground" aria-hidden="true" />
          <span className="text-sm font-semibold tracking-tight sm:text-base">Snack Time</span>
        </a>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <ThemeToggle />
          <MonthPicker
            year={route.year}
            month={route.month}
            onSelect={(year, month) => window.location.assign(pathFor(route.view, year, month))}
          />
        </div>
      </div>
    </header>
  );
}

function App() {
  const [period, setPeriod] = useState(null);
  const [error, setError] = useState('');
  const { label, description, page: Page } = pages[route.view];

  const load = useCallback(async () => {
    setError('');
    try {
      setPeriod(await api.period());
    } catch (failure) {
      setError(failure.message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <Header />
      <main className={cn(container, 'flex-1 py-6 sm:py-10')}>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 sm:mb-8">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{label}</h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
              {period?.shoppingLocked && route.view === 'shopping'
                ? 'Đánh dấu từng món khi bạn đã lấy hàng.'
                : description}
            </p>
          </div>
          {period?.shoppingLocked && (
            <Badge variant="secondary">
              <LockKeyhole aria-hidden="true" />
              Danh sách đã chốt
            </Badge>
          )}
        </div>
        {period ? (
          <Page route={route} api={api} period={period} setPeriod={setPeriod} />
        ) : (
          <LoadingPage error={error} retry={load} />
        )}
      </main>
      <footer className={container}>
        <div className="flex items-center justify-between border-t py-5 text-xs text-muted-foreground">
          <span>Snack Time · SWE1</span>
          <a
            href="https://kahald.com"
            target="_blank"
            rel="noopener noreferrer"
            className="control min-h-11 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            kahald.com
          </a>
        </div>
      </footer>
      <Toaster position="bottom-right" />
    </>
  );
}

createRoot(document.getElementById('root')).render(
  <ThemeProvider
    attribute="class"
    defaultTheme="light"
    enableSystem={false}
    storageKey="snacks-theme"
    disableTransitionOnChange
  >
    <App />
  </ThemeProvider>,
);
