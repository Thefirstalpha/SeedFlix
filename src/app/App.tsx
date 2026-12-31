import { RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { SearchStateProvider } from './context/SearchStateContext';
import { WishlistProvider } from './context/WishlistContext';
import { LanguageProvider } from './i18n/LanguageProvider';
import { router } from './routes';

function App() {
  return (
    <AuthProvider>
      <LanguageProvider>
        <ErrorBoundary>
          <RealtimeProvider>
            <WishlistProvider>
              <SearchStateProvider>
                <RouterProvider router={router} />
                <Toaster position="top-right" richColors closeButton />
              </SearchStateProvider>
            </WishlistProvider>
          </RealtimeProvider>
        </ErrorBoundary>
      </LanguageProvider>
    </AuthProvider>
  );
}

export default App;
