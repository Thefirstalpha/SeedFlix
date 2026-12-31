import { Download, HardDrive, Heart, LogOut, Settings, User, Bell, Menu, WifiOff } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { Outlet, Link, NavLink, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n/LanguageProvider';
import { Button } from './ui/button';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet';
import { useSearchState } from '../context/SearchStateContext';
import { useRealtime } from '../context/RealtimeContext';

type UnreadNotificationsEvent = CustomEvent<{ count: number }>;

interface NavigationProps {
  canShowNavigationActions: boolean;
  downloadsCount: number;
  wishlistCount: number;
  wishlistTarget: string;
  isWishlistActive: boolean;
  unreadNotificationsCount: number;
  isAuthenticated: boolean;
  user: ReturnType<typeof useAuth>['user'];
  isUserMenuOpen: boolean;
  setIsUserMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  userMenuRef: React.RefObject<HTMLDivElement | null>;
  onOpenSettings: () => void;
  onLogout: () => void;
}

const desktopNavBase =
  'flex items-center gap-2 px-3 py-2 lg:px-4 rounded-lg transition-colors border';
const desktopNavInactive = 'bg-white/5 hover:bg-white/10 border-white/10';
const desktopNavActive = 'bg-white/15 border-white/30 ring-1 ring-white/20';

const mobileNavBase = 'flex items-center justify-between rounded-lg border px-3 py-2 transition-colors';
const mobileNavInactive = 'border-white/10 bg-white/5 hover:bg-white/10';
const mobileNavActive = 'border-white/30 bg-white/15';

function hasStorageConfigured(user: ReturnType<typeof useAuth>['user']): boolean {
  const ftp = user?.settings?.ftp;
  if (!ftp) return false;
  if (ftp.protocol === 'local') {
    return Boolean(ftp.rootFolder?.trim());
  }
  return Boolean(ftp.host?.trim());
}

function DesktopNav({
  downloadsCount,
  wishlistCount,
  wishlistTarget,
  isWishlistActive,
  unreadNotificationsCount,
  isAuthenticated,
  user,
  isUserMenuOpen,
  setIsUserMenuOpen,
  userMenuRef,
  onOpenSettings,
  onLogout,
}: Readonly<NavigationProps>) {
  const { t } = useI18n();

  return (
    <div className="hidden items-center gap-3 md:flex">
      <NavLink
        to="/downloads"
        className={({ isActive }) =>
          `${desktopNavBase} ${isActive ? desktopNavActive : desktopNavInactive}`
        }
      >
        <Download className="w-5 h-5 text-cyan-300" />
        <span className="hidden text-white font-medium lg:inline">{t('root.downloads')}</span>
        {downloadsCount > 0 && (
          <span className="bg-cyan-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
            {downloadsCount}
          </span>
        )}
      </NavLink>

      {hasStorageConfigured(user) && (
        <NavLink
          to="/files"
          className={({ isActive }) =>
            `${desktopNavBase} ${isActive ? desktopNavActive : desktopNavInactive}`
          }
        >
          <HardDrive className="w-5 h-5 text-emerald-400" />
          <span className="hidden text-white font-medium lg:inline">{t('root.files')}</span>
        </NavLink>
      )}

      <Link
        to={wishlistTarget}
        aria-current={isWishlistActive ? 'page' : undefined}
        className={`${desktopNavBase} ${isWishlistActive ? desktopNavActive : desktopNavInactive}`}
      >
        <Heart
          className={`w-5 h-5 ${wishlistCount > 0 ? 'text-purple-400 fill-purple-400' : 'text-white'}`}
        />
        <span className="hidden text-white font-medium lg:inline">{t('root.wishlist')}</span>
        {wishlistCount > 0 && (
          <span className="bg-purple-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
            {wishlistCount}
          </span>
        )}
      </Link>

      <NavLink
        to="/notifications"
        aria-label={t('root.notifications')}
        className={({ isActive }) =>
          `flex items-center gap-2 px-4 py-2 rounded-lg transition-colors border self-stretch ${
            isActive ? desktopNavActive : desktopNavInactive
          }`
        }
      >
        <Bell className="w-5 h-5 text-amber-300" />
        {unreadNotificationsCount > 0 && (
          <span className="bg-amber-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
            {unreadNotificationsCount}
          </span>
        )}
      </NavLink>

      {isAuthenticated ? (
        <div ref={userMenuRef} className="relative self-stretch flex items-stretch">
          <Button
            variant="ghost"
            className="h-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 lg:px-4 text-white hover:bg-white/10 hover:text-white"
            onClick={() => setIsUserMenuOpen((open) => !open)}
            aria-expanded={isUserMenuOpen}
            aria-haspopup="menu"
          >
            <User className="w-4 h-4 lg:mr-2" />
            <span className="hidden lg:inline">{user?.username}</span>
          </Button>

          {isUserMenuOpen && (
            <div
              className="absolute right-0 top-full mt-2 min-w-[12rem] rounded-md border border-white/10 bg-slate-950/95 p-1 text-white shadow-2xl backdrop-blur-md z-[200]"
              role="menu"
            >
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-white transition-colors hover:bg-white/10"
                onClick={onOpenSettings}
                role="menuitem"
              >
                <Settings className="w-4 h-4 text-white/70" />
                {t('root.settings')}
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-white transition-colors hover:bg-white/10"
                onClick={onLogout}
                role="menuitem"
              >
                <LogOut className="w-4 h-4 text-white/70" />
                {t('root.logout')}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function MobileNav({
  canShowNavigationActions,
  downloadsCount,
  wishlistCount,
  wishlistTarget,
  isWishlistActive,
  unreadNotificationsCount,
  user,
  onOpenSettings,
  onLogout,
}: Readonly<Omit<NavigationProps, 'isAuthenticated' | 'isUserMenuOpen' | 'setIsUserMenuOpen' | 'userMenuRef'>>) {
  const { t } = useI18n();

  return (
    <div className="md:hidden">
      <Sheet>
        <SheetTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="rounded-full border-white/20 bg-white/10 text-white hover:bg-white/20"
            aria-label={t('root.openMenu')}
          >
            <Menu className="w-5 h-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="border-white/10 bg-slate-950 text-white">
          <SheetHeader className="pb-2">
            <SheetTitle className="text-white">{t('root.openMenu')}</SheetTitle>
          </SheetHeader>

          <div className="px-4 pb-4 space-y-2">
            {canShowNavigationActions && (
              <>
                <SheetClose asChild>
                  <NavLink
                    to="/downloads"
                    className={({ isActive }) =>
                      `${mobileNavBase} ${isActive ? mobileNavActive : mobileNavInactive}`
                    }
                  >
                    <span className="flex items-center gap-2">
                      <Download className="w-4 h-4 text-cyan-300" />
                      {t('root.downloads')}
                    </span>
                    {downloadsCount > 0 && (
                      <span className="bg-cyan-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                        {downloadsCount}
                      </span>
                    )}
                  </NavLink>
                </SheetClose>

                {hasStorageConfigured(user) && (
                  <SheetClose asChild>
                    <NavLink
                      to="/files"
                      className={({ isActive }) =>
                        `flex items-center gap-2 rounded-lg border px-3 py-2 transition-colors ${
                          isActive ? mobileNavActive : mobileNavInactive
                        }`
                      }
                    >
                      <HardDrive className="w-4 h-4 text-emerald-400" />
                      {t('root.files')}
                    </NavLink>
                  </SheetClose>
                )}

                <SheetClose asChild>
                  <Link
                    to={wishlistTarget}
                    aria-current={isWishlistActive ? 'page' : undefined}
                    className={`${mobileNavBase} ${isWishlistActive ? mobileNavActive : mobileNavInactive}`}
                  >
                    <span className="flex items-center gap-2">
                      <Heart
                        className={`w-4 h-4 ${wishlistCount > 0 ? 'text-purple-400 fill-purple-400' : 'text-white'}`}
                      />
                      {t('root.wishlist')}
                    </span>
                    {wishlistCount > 0 && (
                      <span className="bg-purple-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                        {wishlistCount}
                      </span>
                    )}
                  </Link>
                </SheetClose>

                <SheetClose asChild>
                  <NavLink
                    to="/notifications"
                    className={({ isActive }) =>
                      `${mobileNavBase} ${isActive ? mobileNavActive : mobileNavInactive}`
                    }
                  >
                    <span className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-amber-300" />
                      {t('root.notifications')}
                    </span>
                    {unreadNotificationsCount > 0 && (
                      <span className="bg-amber-600 text-white text-xs font-bold px-2 py-0.5 rounded-full">
                        {unreadNotificationsCount}
                      </span>
                    )}
                  </NavLink>
                </SheetClose>
              </>
            )}
            <SheetClose asChild>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-left"
                onClick={onOpenSettings}
              >
                <Settings className="w-4 h-4 text-white/80" />
                {t('root.settings')}
              </button>
            </SheetClose>
            <SheetClose asChild>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-left text-red-100"
                onClick={onLogout}
              >
                <LogOut className="w-4 h-4" />
                {t('root.logout')}
              </button>
            </SheetClose>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

export function Root() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const currentYear = new Date().getFullYear();
  const { statusBar, isConnected } = useRealtime();
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const previousUnreadCountRef = useRef(0);
  const { resetSearchState } = useSearchState();
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const isWishlistActive = location.pathname === '/wishlist';
  const wishlistTarget = isWishlistActive ? '/' : '/wishlist';
  const {
    user,
    isAuthenticated,
    logout
  } = useAuth();
  const isSetupPage = location.pathname === '/setup';
  const isLoginPage = location.pathname === '/login';
  const shouldShowHeader = !isLoginPage && !isSetupPage;
  const hasPendingSetup = user?.flags?.mustSetup;
  const canShowNavigationActions = isAuthenticated && !isSetupPage && !hasPendingSetup;

  const downloadsCount = canShowNavigationActions ? (statusBar?.downloads ?? 0) : 0;
  const wishlistCount = canShowNavigationActions ? (statusBar?.wishlist ?? 0) : 0;

  useEffect(() => {
    if (statusBar) {
      setUnreadNotificationsCount(statusBar.notifications || 0);
      previousUnreadCountRef.current = statusBar.notifications || 0;
    }
  }, [statusBar]);

  useEffect(() => {
    const handleUnreadUpdate = (event: Event) => {
      const typedEvent = event as UnreadNotificationsEvent;
      const nextCount = Number(typedEvent.detail?.count);
      if (Number.isFinite(nextCount) && nextCount >= 0) {
        previousUnreadCountRef.current = nextCount;
        setUnreadNotificationsCount(nextCount);
      }
    };

    window.addEventListener('seedflix:notifications-updated', handleUnreadUpdate);
    return () => {
      window.removeEventListener('seedflix:notifications-updated', handleUnreadUpdate);
    };
  }, []);

  useEffect(() => {
    if (!isUserMenuOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!userMenuRef.current?.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsUserMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isUserMenuOpen]);

  const handleLogout = async () => {
    setIsUserMenuOpen(false);
    await logout();
    void navigate('/login', { replace: true });
  };

  const handleOpenSettings = () => {
    setIsUserMenuOpen(false);
    void navigate('/settings');
  };

  const navProps: NavigationProps = {
    canShowNavigationActions: !!canShowNavigationActions,
    downloadsCount,
    wishlistCount,
    wishlistTarget,
    isWishlistActive,
    unreadNotificationsCount,
    isAuthenticated,
    user,
    isUserMenuOpen,
    setIsUserMenuOpen,
    userMenuRef,
    onOpenSettings: handleOpenSettings,
    onLogout: handleLogout,
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-purple-900 to-slate-900">
      {shouldShowHeader && (
        <header className="border-b border-white/10 backdrop-blur-sm bg-black/20 sticky top-0 z-50">
          <div className="container mx-auto px-4 py-2.5 sm:py-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Link to="/" className="flex items-center gap-2.5 sm:gap-3 hover:opacity-80 transition-opacity" onClick={() => resetSearchState()}>
                  <img src="/favicon.svg" alt="SeedFlix" className="h-8 w-8 sm:h-10 sm:w-10 rounded-sm" />
                  <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tighter">SeedFlix</h1>
                </Link>

                {canShowNavigationActions && !isConnected && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs font-medium animate-pulse"
                    role="status"
                    aria-live="polite"
                    title={t('root.reconnecting')}
                  >
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">{t('root.reconnecting')}</span>
                  </span>
                )}
              </div>

              <DesktopNav {...navProps} />
              <MobileNav {...navProps} />
            </div>
          </div>
        </header>
      )}
      <main className="container mx-auto px-4 py-3 sm:py-6 lg:py-8">
        <Outlet />
      </main>
      <footer className="border-t border-white/10 mt-16 py-8">
        <div className="container mx-auto px-4 text-center text-white/60">
          <p>
            {t('root.copyright', { year: currentYear, appName: t('common.appName') })} -{' '}
            {t('root.footer')}
          </p>
        </div>
      </footer>
    </div>
  );
}
