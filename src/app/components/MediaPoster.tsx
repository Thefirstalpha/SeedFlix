import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { useI18n } from '../i18n/LanguageProvider';

interface MediaPosterProps {
  src?: string | null;
  title: string;
  type: 'movie' | 'series';
  className?: string;
  compact?: boolean;
}

export function MediaPoster({
  src,
  title,
  type,
  className = 'w-full h-full object-cover',
  compact = false,
}: Readonly<MediaPosterProps>) {
  const { language } = useI18n();
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const normalizedSrc = typeof src === 'string' ? src.trim() : '';
  const showFallback = !normalizedSrc || hasError;

  if (showFallback) {
    const isSeries = type === 'series';
    const bgClass = isSeries
      ? 'from-cyan-950/80 via-slate-900 to-slate-950'
      : 'from-purple-950/80 via-slate-900 to-slate-950';
    const iconColorClass = isSeries ? 'text-cyan-400/70' : 'text-purple-400/70';
    const noPosterLabel = language === 'fr' ? 'Affiche indisponible' : 'No poster';

    return (
      <div
        className={`w-full h-full bg-gradient-to-br ${bgClass} flex flex-col items-center justify-center p-3 text-center select-none`}
        role="img"
        aria-label={`${title} (${noPosterLabel})`}
        title={noPosterLabel}
      >
        <div className="p-2.5 rounded-2xl bg-white/5 border border-white/10">
          <ImageOff className={`${compact ? 'w-5 h-5' : 'w-7 h-7'} ${iconColorClass}`} />
        </div>
        {!compact && (
          <>
            <span className="mt-2 text-[11px] font-medium text-white/40">{noPosterLabel}</span>
            <span className="mt-1 text-xs font-medium text-white/65 line-clamp-2 leading-snug">
              {title}
            </span>
          </>
        )}
      </div>
    );
  }

  return (
    <img
      src={normalizedSrc}
      alt={title}
      loading="lazy"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
