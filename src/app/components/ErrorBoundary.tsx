import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { useRouteError } from 'react-router';
import { useI18n } from '../i18n/LanguageProvider';
import { Button } from './ui/button';

interface ErrorFallbackViewProps {
  message?: string;
  onRetry?: () => void;
}

function ErrorFallbackView({ message, onRetry }: Readonly<ErrorFallbackViewProps>) {
  const { t } = useI18n();

  return (
    <div className="min-h-[50vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full rounded-xl border border-red-500/30 bg-slate-950/80 p-6 text-center space-y-4 shadow-2xl backdrop-blur-md">
        <div className="mx-auto w-12 h-12 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center">
          <AlertTriangle className="w-6 h-6 text-red-400" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold text-white">{t('common.errorTitle')}</h2>
          <p className="text-sm text-white/70">{t('common.errorDescription')}</p>
          {message && (
            <p className="text-xs font-mono text-red-300/80 bg-red-950/40 rounded-md px-3 py-2 mt-2 break-words">
              {message}
            </p>
          )}
        </div>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onRetry ?? (() => window.location.reload())}
            className="border-white/20 bg-white/5 text-white hover:bg-white/10"
          >
            <RotateCcw className="w-4 h-4 mr-2" />
            {t('common.retry')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              window.location.href = '/';
            }}
            className="bg-purple-600 hover:bg-purple-700 text-white"
          >
            <Home className="w-4 h-4 mr-2" />
            {t('common.backHome')}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage?: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : undefined,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught render error:', error, info);
  }

  private readonly handleRetry = () => {
    this.setState({ hasError: false, errorMessage: undefined });
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorFallbackView message={this.state.errorMessage} onRetry={this.handleRetry} />
      );
    }
    return this.props.children;
  }
}

export function RouteErrorFallback() {
  const error = useRouteError();
  const message = error instanceof Error ? error.message : undefined;
  return <ErrorFallbackView message={message} />;
}
