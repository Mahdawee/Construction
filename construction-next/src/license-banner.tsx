import { AlertTriangle, Clock, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LicenseStatus } from '../shared/licensing';
import { useI18n } from './i18n';

// A slim, dismissible strip above the workspace: nothing is shown while a lease is healthy, so the
// chrome stays calm. It appears for a trial and whenever the current lease is close to ending.

const DAY = 86_400;

/** Which message the banner shows, or null for "stay quiet". */
export function bannerFor(status: LicenseStatus, dismissed: string) {
  const trial = status.trial;
  if (status.mode === 'demo') return null;
  if (trial?.active && status.reason === 'trial') {
    const days = Math.ceil((trial.remainingSeconds ?? 0) / DAY);
    const key = `trial-${days}`;
    return {
      key,
      tone: days <= 1 ? 'warn' : 'info',
      icon: 'trial' as const,
      text: days <= 1 ? 'alert.trialToday' : 'alert.trialBody',
      days,
      hidden: dismissed === key,
    };
  }
  if (!status.active && status.reason === 'expired' && status.desktop) {
    return {
      key: 'expired',
      tone: 'warn',
      icon: 'clock' as const,
      text: 'alert.licenseWarn',
      days: 0,
      hidden: dismissed === 'expired',
    };
  }
  const remaining = status.remainingSeconds;
  if (status.active && remaining != null && remaining <= DAY) {
    const key = `lease-${Math.ceil(remaining / 3600)}`;
    return {
      key,
      tone: remaining <= 3 * 3600 ? 'warn' : 'info',
      icon: 'clock' as const,
      text: 'alert.licenseSoon',
      days: 0,
      hidden: dismissed === key,
    };
  }
  return null;
}

export function LicenseBanner({ status }: { status: LicenseStatus | null }) {
  const i18n = useI18n();
  const { t, n, dateTime } = i18n;
  const [dismissed, setDismissed] = useState('');
  const banner = status ? bannerFor(status, dismissed) : null;
  if (!banner || banner.hidden) return null;
  const Icon = banner.icon === 'trial' ? Sparkles : banner.tone === 'warn' ? AlertTriangle : Clock;
  const detail =
    banner.key === 'expired'
      ? t('alert.licenseWarn')
      : banner.icon === 'trial'
        ? t(banner.text as 'alert.trialBody', { days: n(banner.days) })
        : `${t('alert.licenseSoon')} ${t('alert.licenseRemaining')}: ${
            status?.remainingSeconds
              ? (() => {
                  const minutes = Math.max(1, Math.floor(status.remainingSeconds / 60));
                  return minutes >= 60
                    ? `${n(Math.floor(minutes / 60))} ${t('common.hours')}`
                    : `${n(minutes)} ${t('common.minutes')}`;
                })()
              : '—'
          } · ${status?.expiresAt ? dateTime(status.expiresAt) : ''}`;
  return (
    // A licence reminder belongs to the screen, not to the report: a printed financial sheet that
    // carries «trial over — buy» across its head is not a document the office can hand over.
    <div className={`license-banner ${banner.tone} no-print`} role="status" aria-live="polite">
      <Icon size={17} />
      <p>{detail}</p>
      <Link className="banner-action" to="/license">
        {banner.icon === 'trial' ? t('alert.buy') : t('alert.activate')}
      </Link>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('alert.dismiss')}
        onClick={() => setDismissed(banner.key)}
      >
        <X size={15} />
      </button>
    </div>
  );
}
