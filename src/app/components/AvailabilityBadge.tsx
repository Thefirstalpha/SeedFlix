import { CheckCircle2, FilterX, HelpCircle } from 'lucide-react';
import type { IndexerAvailabilitySummary } from '../../../common/indexer';
import { formatRelativeCheckedTime } from '../services/availabilityService';

const QUALITY_RANK = ['2160p', '1080p', '720p', '480p'];

function pickBestQuality(qualities: string[]): string | null {
  for (const preferred of QUALITY_RANK) {
    if (qualities.includes(preferred)) {
      return preferred === '2160p' ? '4K' : preferred;
    }
  }
  return qualities[0] || null;
}

function buildBadgePresentation(
  availability: IndexerAvailabilitySummary,
  language: string,
) {
  const isFr = language === 'fr';
  const checkedText = formatRelativeCheckedTime(availability.lastCheckedAt, language);
  const bestQuality = pickBestQuality(availability.qualities);
  const langs = availability.languages.slice(0, 3).join(', ');

  if (availability.status === 'available' && availability.matchesUserFilters) {
    const label = bestQuality || (isFr ? 'Dispo' : 'Available');
    const details = [
      `${availability.resultCount} ${isFr ? 'résultat(s)' : 'result(s)'}`,
      langs ? langs : null,
      `${isFr ? 'Vérifié' : 'Checked'} ${checkedText}`,
    ]
      .filter(Boolean)
      .join(' • ');

    return {
      label,
      tooltip: details,
      className: 'bg-emerald-600/90 text-white border-emerald-400/40',
      Icon: CheckCircle2,
    };
  }

  if (availability.status === 'available' && !availability.matchesUserFilters) {
    return {
      label: isFr ? 'Hors filtres' : 'Filtered out',
      tooltip: `${availability.resultCount} ${isFr ? 'résultat(s) hors filtres • Vérifié' : 'filtered result(s) • Checked'} ${checkedText}`,
      className: 'bg-amber-600/85 text-white border-amber-400/40',
      Icon: FilterX,
    };
  }

  return {
    label: isFr ? '0 résultat' : 'Unavailable',
    tooltip: `${isFr ? 'Aucun résultat • Vérifié' : 'No results • Checked'} ${checkedText}`,
    className: 'bg-slate-800/85 text-white/75 border-white/15',
    Icon: HelpCircle,
  };
}

export function AvailabilityPosterBadge({
  availability,
  language,
}: Readonly<{ availability: IndexerAvailabilitySummary; language: string }>) {
  const { label, tooltip, className, Icon } = buildBadgePresentation(availability, language);

  return (
    <span
      title={tooltip}
      className={`absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium backdrop-blur-md shadow-md z-10 ${className}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

export function AvailabilityInlineBadge({
  availability,
  language,
}: Readonly<{ availability: IndexerAvailabilitySummary; language: string }>) {
  const { label, tooltip, className, Icon } = buildBadgePresentation(availability, language);

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${className}`}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
