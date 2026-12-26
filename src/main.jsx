import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Moon, Sun } from 'lucide-react';
import { ThemeProvider, useTheme } from 'next-themes';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import { MonthPicker } from '@/components/month-picker';
import { LoadingPage } from '@/components/shared';
import { ShoppingPage } from '@/pages/shopping';
import { SettingsPage } from '@/pages/settings';
import { SummaryPage } from '@/pages/summary';
import { createPeriodApi, getRoute, pathFor } from '@/lib/period';
import { cn } from '@/lib/utils';
import logoDark from '@/assets/brand/snackslist-symbol-dark.svg';
import logoLight from '@/assets/brand/snackslist-symbol-light.svg';
import './styles.css';

const pages = {
  shopping: { label: 'Giỏ hàng', description: 'Dán link LOTTE Mart, kiểm tra ngân sách rồi lưu giỏ của bạn.', page: ShoppingPage },
  summary: { label: 'Mua hàng', description: 'Danh sách gom theo khu vực để đi lấy hàng.', page: SummaryPage },
  settings: { label: 'Cài đặt', description: 'Thành viên, ngân sách và chốt danh sách của tháng.', page: SettingsPage }
};

const route = getRoute();
const api = createPeriodApi(route);
const container = 'mx-auto w-full max-w-[112.5rem] px-4 sm:px-8 xl:px-12';

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return <Button type="button" variant="ghost" size="icon" className="size-11 text-muted-foreground sm:size-9"
    aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'} onClick={() => setTheme(dark ? 'light' : 'dark')}>
    {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
  </Button>;
}

function Header() {
  return <header className="site-header sticky top-0 z-30 border-b border-primary/15">
    <div className={cn(container, 'flex h-16 items-center gap-2 sm:h-21 sm:gap-6')}>
      <a href={pathFor('shopping', route.year, route.month)} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
        <img src={logoLight} alt="" className="h-10 w-auto sm:h-11 dark:hidden" />
        <img src={logoDark} alt="" className="hidden h-10 w-auto sm:h-11 dark:block" />
        <span className="text-base font-bold min-[360px]:text-lg tracking-[-0.045em] whitespace-nowrap sm:text-2xl">snackslist<span className="text-[#72b52d]">.</span>swe1</span>
      </a>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <ThemeToggle />
        <MonthPicker year={route.year} month={route.month} onSelect={(year, month) => window.location.assign(pathFor(route.view, year, month))} />
      </div>
    </div>
  </header>;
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

  useEffect(() => { void load(); }, [load]);

  return <>
    <Header />
    <div className="page-hero border-b border-primary/10">
      <div className={cn(container, 'flex flex-wrap items-end justify-between gap-3 py-6 sm:py-10')}>
        <div>
          <h1 className="text-3xl leading-tight font-bold tracking-[-0.035em] text-accent-foreground sm:text-[2.5rem]">{label}</h1>
          <p className="mt-1.5 text-sm text-foreground/75 sm:text-base">
            {period?.shoppingLocked && route.view === 'shopping' ? 'Đánh dấu từng món khi bạn đã lấy hàng.' : description}
          </p>
        </div>
        {period?.shoppingLocked && <Badge className="px-3 py-1">Danh sách đã chốt</Badge>}
      </div>
    </div>
    <main className={cn(container, 'flex-1 py-6 sm:py-9')}>
      {period ? <Page route={route} api={api} period={period} setPeriod={setPeriod} /> : <LoadingPage error={error} retry={load} />}
    </main>
    <footer className={container}>
      <div className="flex justify-end border-t pt-4.5 pb-8 text-sm font-extrabold tracking-tight">
        <span className="text-muted-foreground">snackslist<span className="mr-0.5 ml-px">.</span></span>
        <a href="https://kahald.com" target="_blank" rel="noopener noreferrer" className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring">
          kahald<span className="text-[#72b52d]">.</span>com
        </a>
      </div>
    </footer>
    <Toaster position="bottom-right" />
  </>;
}

createRoot(document.getElementById('root')).render(
  <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="snacks-theme" disableTransitionOnChange>
    <App />
  </ThemeProvider>
);
