import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter } from 'react-router';
import { Loader2 } from 'lucide-react';
import { RequireAuth } from './components/RequireAuth';
import { Root } from './components/Root';

const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const MovieDetails = lazy(() => import('./pages/MovieDetails').then((m) => ({ default: m.MovieDetails })));
const SeriesDetails = lazy(() => import('./pages/SeriesDetails').then((m) => ({ default: m.SeriesDetails })));
const WishList = lazy(() => import('./pages/WishList').then((m) => ({ default: m.WishList })));
const Downloads = lazy(() => import('./pages/Downloads').then((m) => ({ default: m.Downloads })));
const FtpExplorer = lazy(() => import('./pages/FtpExplorer').then((m) => ({ default: m.FtpExplorer })));
const Notifications = lazy(() => import('./pages/Notifications'));
const InitialSetup = lazy(() => import('./pages/InitialSetup').then((m) => ({ default: m.InitialSetup })));
const Settings = lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })));
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));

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
