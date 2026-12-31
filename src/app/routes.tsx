import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';
import { Loader2 } from 'lucide-react';
import { RouteErrorFallback } from './components/ErrorBoundary';
import { RequireAuth } from './components/RequireAuth';
import { Root } from './components/Root';

const CHUNK_RELOAD_KEY = 'seedflix:chunk-reload';

function lazyWithRetry<T extends ComponentType<Record<string, never>>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      const mod = await importer();
      window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      return mod;
    } catch (error) {
      const hasReloaded = window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1';
      if (!hasReloaded) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
        window.location.reload();
        return new Promise<never>(() => {});
      }
      window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      throw error;
    }
  });
}

const Home = lazyWithRetry(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const MovieDetails = lazyWithRetry(() =>
  import('./pages/MovieDetails').then((m) => ({ default: m.MovieDetails })),
);
const SeriesDetails = lazyWithRetry(() =>
  import('./pages/SeriesDetails').then((m) => ({ default: m.SeriesDetails })),
);
const WishList = lazyWithRetry(() =>
  import('./pages/WishList').then((m) => ({ default: m.WishList })),
);
const Downloads = lazyWithRetry(() =>
  import('./pages/Downloads').then((m) => ({ default: m.Downloads })),
);
const FtpExplorer = lazyWithRetry(() =>
  import('./pages/FtpExplorer').then((m) => ({ default: m.FtpExplorer })),
);
const Notifications = lazyWithRetry(() => import('./pages/Notifications'));
const InitialSetup = lazyWithRetry(() =>
  import('./pages/InitialSetup').then((m) => ({ default: m.InitialSetup })),
);
const Settings = lazyWithRetry(() =>
  import('./pages/Settings').then((m) => ({ default: m.Settings })),
);
const Login = lazyWithRetry(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const NotFound = lazyWithRetry(() =>
  import('./pages/NotFound').then((m) => ({ default: m.NotFound })),
);

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[40vh]" role="status" aria-live="polite">
      <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
    </div>
  );
}

function withSuspense(Component: ComponentType) {
  return function LazyRoute() {
    return (
      <Suspense fallback={<PageLoader />}>
        <Component />
      </Suspense>
    );
  };
}

export const router = createBrowserRouter([
  {
    path: '/',
    Component: Root,
    ErrorBoundary: RouteErrorFallback,
    children: [
      { path: 'login', Component: withSuspense(Login) },
      {
        Component: RequireAuth,
        children: [
          { index: true, Component: withSuspense(Home) },
          { path: 'movie/:id', Component: withSuspense(MovieDetails) },
          { path: 'series/:id', Component: withSuspense(SeriesDetails) },
          { path: 'wishlist', Component: withSuspense(WishList) },
          { path: 'downloads', Component: withSuspense(Downloads) },
          { path: 'files', Component: withSuspense(FtpExplorer) },
          { path: 'notifications', Component: withSuspense(Notifications) },
          { path: 'setup', Component: withSuspense(InitialSetup) },
          { path: 'settings', Component: withSuspense(Settings) },
        ],
      },
      { path: '*', Component: withSuspense(NotFound) },
    ],
  },
]);
