import React, { useState, useMemo } from 'react';
import {
  HiOutlinePlay,
  HiOutlinePause,
  HiOutlineStop,
  HiOutlineChevronRight,
  HiOutlineExclamation,
  HiOutlineCheck,
  HiOutlineCheckCircle,
  HiOutlineX,
  HiOutlineShare,
  HiOutlineSearch,
  HiOutlineClock,
  HiOutlineUsers,
  HiOutlinePhotograph,
  HiOutlineSparkles,
} from 'react-icons/hi';

const STATUS_META = {
  SENT: {
    label: 'Sent',
    short: 'Sent',
    dot: 'bg-emerald-400',
    text: 'text-emerald-400',
    badge: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/25',
    ring: 'border-emerald-500/50 bg-emerald-500/10',
  },
  PENDING: {
    label: 'Pending',
    short: 'Pending',
    dot: 'bg-luxury-gold',
    text: 'text-luxury-gold',
    badge: 'bg-luxury-gold/12 text-luxury-gold border-luxury-gold/25',
    ring: 'border-luxury-gold/60 bg-luxury-gold/10',
  },
  IN_PROGRESS: {
    label: 'Sending',
    short: 'Sending',
    dot: 'bg-sky-400 animate-pulse',
    text: 'text-sky-400',
    badge: 'bg-sky-500/12 text-sky-400 border-sky-500/25',
    ring: 'border-sky-500/50 bg-sky-500/10',
  },
  CLICKED: {
    label: 'Confirming',
    short: 'Confirming',
    dot: 'bg-amber-400 animate-pulse',
    text: 'text-amber-400',
    badge: 'bg-amber-500/12 text-amber-400 border-amber-500/25',
    ring: 'border-amber-500/50 bg-amber-500/10',
  },
  NOT_ON_WHATSAPP: {
    label: 'Not on WA',
    short: 'No WA',
    dot: 'bg-orange-400',
    text: 'text-orange-400',
    badge: 'bg-orange-500/12 text-orange-400 border-orange-500/25',
    ring: 'border-orange-500/50 bg-orange-500/10',
  },
  FAILED: {
    label: 'Failed',
    short: 'Failed',
    dot: 'bg-red-400',
    text: 'text-red-400',
    badge: 'bg-red-500/12 text-red-400 border-red-500/25',
    ring: 'border-red-500/50 bg-red-500/10',
  },
  NEEDS_REVIEW: {
    label: 'Needs Review',
    short: 'Review',
    dot: 'bg-yellow-400',
    text: 'text-yellow-400',
    badge: 'bg-yellow-500/12 text-yellow-400 border-yellow-500/25',
    ring: 'border-yellow-500/50 bg-yellow-500/10',
  },
  SKIPPED: {
    label: 'Skipped',
    short: 'Skipped',
    dot: 'bg-[var(--text-muted)]',
    text: 'text-[var(--text-muted)]',
    badge: 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-color)]',
    ring: 'border-[var(--border-hover)] bg-[var(--bg-card-hover)]',
  },
};

const CAMPAIGN_STATUS_META = {
  RUNNING: {
    dot: 'bg-emerald-400 animate-pulse',
    classes: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/30',
  },
  HALTED_BY_WHATSAPP: {
    dot: 'bg-red-400',
    classes: 'bg-red-500/12 text-red-400 border-red-500/30',
  },
  COMPLETED: {
    dot: 'bg-sky-400',
    classes: 'bg-sky-500/12 text-sky-400 border-sky-500/30',
  },
  STOPPED: {
    dot: 'bg-red-400',
    classes: 'bg-red-500/10 text-red-300 border-red-500/25',
  },
  PAUSED: {
    dot: 'bg-amber-400',
    classes: 'bg-amber-500/12 text-amber-400 border-amber-500/30',
  },
};

const getInitial = (name) => {
  const cleaned = (name || 'C').trim();
  return cleaned.charAt(0).toUpperCase() || 'C';
};

const formatPhone = (phone) => {
  if (!phone) return '-';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
};

const formatCooldown = (secs) => {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

const StatusPill = ({ status }) => {
  const meta = STATUS_META[status] || STATUS_META.SKIPPED;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap ${meta.badge}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot}`} />
      {meta.label}
    </span>
  );
};

const LiveCampaignView = ({
  campaign,
  recipients,
  dailySentToday,
  dailyCap,
  cooldownSeconds,
  isNativeRunning,
  isNativePaused,
  manualCurrent,
  onPauseAuto,
  onResumeAuto,
  onStopAuto,
  onSkipAuto,
  onSendManualCurrent,
  onMarkManualStatus,
  onResolveReview,
  onBackToCreate,
}) => {
  const [queueSearch, setQueueSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const counts = useMemo(
    () =>
      recipients.reduce(
        (acc, r) => {
          acc[r.status] = (acc[r.status] || 0) + 1;
          return acc;
        },
        {
          PENDING: 0,
          IN_PROGRESS: 0,
          CLICKED: 0,
          SENT: 0,
          NOT_ON_WHATSAPP: 0,
          FAILED: 0,
          SKIPPED: 0,
          NEEDS_REVIEW: 0,
        }
      ),
    [recipients]
  );

  const indexedRecipients = useMemo(
    () => recipients.map((r, i) => ({ ...r, queuePosition: i + 1 })),
    [recipients]
  );

  const filteredRecipients = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return indexedRecipients.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (
        q &&
        !(
          (r.customer_name || '').toLowerCase().includes(q) ||
          (r.phone_normalized || '').includes(q) ||
          (r.error_reason || '').toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [indexedRecipients, queueSearch, statusFilter]);

  if (!campaign) {
    return (
      <div className="glassmorphism rounded-2xl p-10 sm:p-14 text-center border border-[var(--border-color)] flex flex-col items-center">
        <div className="w-14 h-14 rounded-2xl bg-luxury-gold/10 border border-luxury-gold/25 flex items-center justify-center text-luxury-gold mb-4">
          <HiOutlineUsers className="w-7 h-7" />
        </div>
        <h2 className="text-base font-medium text-[var(--text-primary)] tracking-wide">
          No Active Offer Queue
        </h2>
        <p className="text-xs text-[var(--text-muted)] mt-1.5 max-w-xs">
          Create a new offer or open one from History to monitor sending progress here.
        </p>
        <button
          onClick={onBackToCreate}
          className="mt-6 px-6 py-2.5 rounded-xl bg-luxury-gold text-black text-xs font-semibold uppercase tracking-widest hover:opacity-90 transition-opacity cursor-pointer"
        >
          Create Offer
        </button>
      </div>
    );
  }

  const needsReviewList = recipients.filter((r) => r.status === 'NEEDS_REVIEW');
  const currentAutoRecipient = recipients.find(
    (r) => r.status === 'IN_PROGRESS' || r.status === 'CLICKED'
  );
  const total = recipients.length;
  const processed =
    counts.SENT +
    counts.NOT_ON_WHATSAPP +
    counts.FAILED +
    counts.SKIPPED +
    counts.NEEDS_REVIEW;
  const progressPct = total > 0 ? Math.round((processed / total) * 100) : 0;
  const dailyPct =
    dailyCap > 0 ? Math.min(100, Math.round((dailySentToday / dailyCap) * 100)) : 0;
  const isManual = campaign.mode === 'MANUAL';
  const campMeta = CAMPAIGN_STATUS_META[campaign.status] || CAMPAIGN_STATUS_META.PAUSED;
  const hasFilters = statusFilter !== 'ALL' || queueSearch.trim().length > 0;

  const statItems = [
    { key: 'SENT', label: 'Sent', value: counts.SENT },
    { key: 'PENDING', label: 'Pending', value: counts.PENDING },
    { key: 'NOT_ON_WHATSAPP', label: 'Not on WA', value: counts.NOT_ON_WHATSAPP },
    { key: 'FAILED', label: 'Failed', value: counts.FAILED },
    { key: 'SKIPPED', label: 'Skipped', value: counts.SKIPPED },
    { key: 'NEEDS_REVIEW', label: 'Needs Review', value: counts.NEEDS_REVIEW },
  ];

  const filterTabs = [
    { key: 'ALL', label: 'All', count: recipients.length },
    { key: 'PENDING', label: 'Pending', count: counts.PENDING },
    { key: 'SENT', label: 'Sent', count: counts.SENT },
    { key: 'NOT_ON_WHATSAPP', label: 'No WA', count: counts.NOT_ON_WHATSAPP },
    { key: 'FAILED', label: 'Failed', count: counts.FAILED },
    { key: 'NEEDS_REVIEW', label: 'Review', count: counts.NEEDS_REVIEW },
    { key: 'SKIPPED', label: 'Skipped', count: counts.SKIPPED },
  ];

  const toggleStatusFilter = (key) => {
    setStatusFilter((prev) => (prev === key ? 'ALL' : key));
  };

  return (
    <div className="space-y-5">
      {/* Campaign Hero Card (Header + Controls + Progress Bars) */}
      <div className="glassmorphism rounded-2xl border border-[var(--border-color)] overflow-hidden">
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-xl font-medium text-[var(--text-primary)] tracking-tight truncate max-w-full">
                {campaign.title}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] uppercase tracking-wider font-semibold border ${campMeta.classes}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${campMeta.dot}`} />
                {campaign.status.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="flex items-center flex-wrap gap-x-3 gap-y-1.5 text-xs text-[var(--text-muted)]">
              <span className="px-2 py-0.5 rounded-md bg-[var(--input-bg)] border border-[var(--border-color)] text-[10px] uppercase tracking-wider text-[var(--text-secondary)] font-medium">
                {campaign.mode}
              </span>
              <span>
                {campaign.whatsapp_package === 'com.whatsapp.w4b'
                  ? 'WhatsApp Business'
                  : 'WhatsApp'}
              </span>
              {campaign.image_uri && (
                <span className="inline-flex items-center gap-1 text-luxury-gold">
                  <HiOutlinePhotograph className="w-3.5 h-3.5" />
                  Photo attached
                </span>
              )}
              <span className="tabular-nums">
                {processed} / {total} processed
              </span>
            </div>
          </div>

          {/* Auto Controls */}
          {!isManual &&
            campaign.status !== 'COMPLETED' &&
            campaign.status !== 'STOPPED' &&
            campaign.status !== 'HALTED_BY_WHATSAPP' && (
              <div className="flex flex-wrap gap-2 shrink-0">
                {isNativeRunning && !isNativePaused ? (
                  <button
                    onClick={onPauseAuto}
                    className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border border-amber-500/30 text-xs uppercase tracking-wider font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <HiOutlinePause className="w-4 h-4" /> Pause
                  </button>
                ) : (
                  <button
                    onClick={onResumeAuto}
                    className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 text-xs uppercase tracking-wider font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <HiOutlinePlay className="w-4 h-4" /> Resume
                  </button>
                )}
                <button
                  onClick={onSkipAuto}
                  className="px-3.5 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-card-hover)] text-[var(--text-secondary)] border border-[var(--border-color)] hover:text-luxury-gold text-xs uppercase tracking-wider font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <HiOutlineChevronRight className="w-4 h-4" /> Skip
                </button>
                <button
                  onClick={onStopAuto}
                  className="px-3.5 py-2 rounded-xl bg-red-500/12 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs uppercase tracking-wider font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <HiOutlineStop className="w-4 h-4" /> Stop
                </button>
              </div>
            )}
        </div>

        {/* Integrated Progress Bars */}
        <div className="px-5 sm:px-6 pb-5 pt-4 border-t border-[var(--border-color)] bg-[var(--input-bg)]/40 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
          <div>
            <div className="flex justify-between items-baseline text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-2">
              <span>Campaign Progress</span>
              <span className="font-semibold text-luxury-gold tabular-nums">
                {progressPct}%
              </span>
            </div>
            <div className="w-full h-2 bg-[var(--bg-card)] rounded-full overflow-hidden border border-[var(--border-color)]">
              <div
                className="h-full bg-luxury-gold rounded-full transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between items-baseline text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-2">
              <span>Today&rsquo;s Daily Limit</span>
              <span
                className={`font-semibold tabular-nums ${
                  dailySentToday >= dailyCap
                    ? 'text-red-400'
                    : dailyPct >= 80
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                {dailySentToday} / {dailyCap}
              </span>
            </div>
            <div className="w-full h-2 bg-[var(--bg-card)] rounded-full overflow-hidden border border-[var(--border-color)]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  dailySentToday >= dailyCap
                    ? 'bg-red-500'
                    : dailyPct >= 80
                      ? 'bg-amber-400'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${dailyPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Halted by WhatsApp Alert */}
      {campaign.status === 'HALTED_BY_WHATSAPP' && (
        <div className="p-4 sm:p-5 rounded-2xl bg-red-500/10 border border-red-500/35 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
            <HiOutlineExclamation className="w-5 h-5 text-red-400" />
          </div>
          <div className="text-xs text-[var(--text-secondary)] space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-red-400">
              Campaign Halted by WhatsApp Warning
            </div>
            <p className="leading-relaxed">
              WhatsApp showed a restriction, verification, or ban warning. Sending stopped
              immediately to protect your shop number. Check WhatsApp directly before
              resuming.
            </p>
          </div>
        </div>
      )}

      {/* Cooldown Banner */}
      {cooldownSeconds > 0 && (
        <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sky-400 text-xs sm:text-sm">
            <HiOutlineClock className="w-5 h-5 shrink-0 animate-pulse" />
            <span>Cooldown break in progress to keep your number safe</span>
          </div>
          <span className="font-mono font-bold text-sm text-sky-300 bg-sky-500/15 border border-sky-500/25 px-3 py-1 rounded-lg tabular-nums shrink-0">
            {formatCooldown(cooldownSeconds)}
          </span>
        </div>
      )}

      {/* Interactive Status Breakdown (Click any card to filter the queue) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
        {statItems.map((item) => {
          const meta = STATUS_META[item.key];
          const isActive = statusFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleStatusFilter(item.key)}
              title={`Filter queue by ${item.label}`}
              className={`rounded-xl p-3 border text-left transition-all cursor-pointer ${
                isActive
                  ? meta.ring
                  : 'glassmorphism border-[var(--border-color)] hover:border-[var(--border-hover)] hover:bg-[var(--bg-card-hover)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                {isActive && (
                  <span className="text-[9px] uppercase tracking-wider font-semibold text-[var(--text-secondary)]">
                    Active
                  </span>
                )}
              </div>
              <div className={`text-xl sm:text-2xl font-light tabular-nums ${meta.text}`}>
                {item.value}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mt-0.5 truncate">
                {item.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* Currently Sending Spotlight (Auto mode) */}
      {!isManual && currentAutoRecipient && (
        <div className="glassmorphism rounded-2xl p-4 sm:p-5 border border-luxury-gold/40 bg-luxury-gold/5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-luxury-gold/15 border border-luxury-gold/40 text-luxury-gold flex items-center justify-center text-sm font-semibold shrink-0">
              {getInitial(currentAutoRecipient.customer_name)}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-widest text-luxury-gold font-semibold">
                Currently Sending
              </div>
              <div className="text-sm sm:text-base font-medium text-[var(--text-primary)] truncate">
                {currentAutoRecipient.customer_name}
              </div>
              <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                {formatPhone(currentAutoRecipient.phone_normalized)}
              </div>
            </div>
          </div>
          <StatusPill status={currentAutoRecipient.status} />
        </div>
      )}

      {/* Manual Tap-to-Send Queue Card */}
      {isManual && campaign.status !== 'COMPLETED' && (
        <div className="glassmorphism rounded-2xl border border-luxury-gold/35 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-color)] bg-luxury-gold/8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <HiOutlineSparkles className="w-4 h-4 text-luxury-gold shrink-0" />
              <h3 className="text-xs font-semibold uppercase tracking-widest text-luxury-gold">
                Next Up to Send
              </h3>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--input-bg)] border border-luxury-gold/25 text-[11px] font-medium text-luxury-gold tabular-nums">
              {counts.PENDING} left
            </span>
          </div>

          <div className="p-5 space-y-4">
            {manualCurrent ? (
              <>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-luxury-gold/15 border border-luxury-gold/30 text-luxury-gold flex items-center justify-center text-base font-semibold shrink-0">
                    {getInitial(manualCurrent.customer_name)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-base font-medium text-[var(--text-primary)] truncate">
                      {manualCurrent.customer_name}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                      {formatPhone(manualCurrent.phone_normalized)}
                    </div>
                  </div>
                </div>

                {/* Styled message bubble */}
                <div className="rounded-xl rounded-tl-sm bg-[var(--input-bg)] border border-[var(--border-color)] border-l-2 border-l-luxury-gold/70 p-4">
                  <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed break-words">
                    {manualCurrent.message}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    onClick={() => onSendManualCurrent(manualCurrent)}
                    className="sm:flex-1 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold uppercase tracking-widest flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <HiOutlineShare className="w-4 h-4" /> Open in WhatsApp
                  </button>
                  <div className="grid grid-cols-3 sm:flex gap-2">
                    <button
                      onClick={() => onMarkManualStatus(manualCurrent.id, 'SENT')}
                      className="px-3.5 py-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[11px] font-semibold uppercase tracking-wider flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <HiOutlineCheck className="w-4 h-4" /> Sent
                    </button>
                    <button
                      onClick={() =>
                        onMarkManualStatus(
                          manualCurrent.id,
                          'NOT_ON_WHATSAPP',
                          'Not on WhatsApp'
                        )
                      }
                      className="px-3.5 py-3 rounded-xl bg-orange-500/12 hover:bg-orange-500/20 text-orange-400 border border-orange-500/30 text-[11px] font-semibold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                    >
                      No WA
                    </button>
                    <button
                      onClick={() =>
                        onMarkManualStatus(manualCurrent.id, 'SKIPPED', 'Skipped manually')
                      }
                      className="px-3.5 py-3 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-card-hover)] text-[var(--text-muted)] border border-[var(--border-color)] hover:text-[var(--text-primary)] text-[11px] font-semibold uppercase tracking-wider flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <HiOutlineX className="w-4 h-4" /> Skip
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-[var(--text-muted)]">
                  Tap <strong className="text-[var(--text-secondary)]">Open in WhatsApp</strong>, send the message, then come back — this queue auto-advances to the next customer.
                </p>
              </>
            ) : (
              <div className="py-4 flex items-center gap-3 text-emerald-400">
                <HiOutlineCheckCircle className="w-6 h-6 shrink-0" />
                <p className="text-sm font-medium">
                  All recipients in this queue have been processed.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* NEEDS_REVIEW Panel */}
      {needsReviewList.length > 0 && (
        <div className="glassmorphism rounded-2xl border border-yellow-500/35 bg-yellow-500/5 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-yellow-500/20 flex items-center gap-2.5">
            <HiOutlineExclamation className="w-5 h-5 text-yellow-400 shrink-0" />
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-yellow-400">
                Needs Review ({needsReviewList.length})
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Interrupted before confirmation — never auto-resent. Check WhatsApp, then mark each one.
              </p>
            </div>
          </div>

          <div className="divide-y divide-[var(--border-color)] max-h-64 overflow-y-auto">
            {needsReviewList.map((r) => (
              <div
                key={r.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-yellow-500/15 border border-yellow-500/30 text-yellow-400 flex items-center justify-center text-xs font-semibold shrink-0">
                    {getInitial(r.customer_name)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm text-[var(--text-primary)] font-medium truncate">
                      {r.customer_name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      <span className="font-mono tabular-nums">
                        {formatPhone(r.phone_normalized)}
                      </span>
                      {r.error_reason ? ` · ${r.error_reason}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0 pl-11 sm:pl-0">
                  <button
                    onClick={() => onResolveReview(r.id, 'SENT')}
                    className="px-3.5 py-1.5 rounded-lg text-[11px] font-semibold uppercase tracking-wider bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 transition-colors cursor-pointer"
                  >
                    Mark Sent
                  </button>
                  <button
                    onClick={() => onResolveReview(r.id, 'SKIPPED')}
                    className="px-3.5 py-1.5 rounded-lg text-[11px] font-semibold uppercase tracking-wider bg-[var(--input-bg)] hover:bg-[var(--bg-card-hover)] text-[var(--text-muted)] border border-[var(--border-color)] transition-colors cursor-pointer"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* REDESIGNED RECIPIENT QUEUE */}
      <div className="glassmorphism rounded-2xl border border-[var(--border-color)] overflow-hidden">
        {/* Queue Toolbar */}
        <div className="p-4 sm:p-5 border-b border-[var(--border-color)] bg-[var(--input-bg)]/40 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-luxury-gold/12 border border-luxury-gold/25 text-luxury-gold flex items-center justify-center shrink-0">
                <HiOutlineUsers className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs uppercase tracking-widest text-[var(--text-primary)] font-semibold">
                  Recipient Queue
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  Showing {filteredRecipients.length} of {recipients.length} customers
                </p>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <HiOutlineSearch className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search name or phone..."
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                className="w-full bg-[var(--input-bg)] border border-[var(--border-color)] rounded-xl pl-9 pr-8 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-luxury-gold focus:outline-none transition-colors"
              />
              {queueSearch && (
                <button
                  type="button"
                  onClick={() => setQueueSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <HiOutlineX className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Filter Pills (scrollable horizontally on mobile) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1">
            {filterTabs.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium border whitespace-nowrap transition-all shrink-0 cursor-pointer ${
                    active
                      ? 'bg-luxury-gold text-black border-luxury-gold'
                      : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 leading-none rounded-full text-[10px] tabular-nums ${
                      active
                        ? 'bg-black/15 text-black font-semibold'
                        : 'bg-[var(--input-bg)] text-[var(--text-muted)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Queue Content */}
        {filteredRecipients.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2.5">
            <p className="text-sm text-[var(--text-secondary)]">
              No recipients match your current filter.
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQueueSearch('');
                  setStatusFilter('ALL');
                }}
                className="px-4 py-1.5 rounded-lg border border-luxury-gold/40 bg-luxury-gold/10 text-luxury-gold text-xs font-medium uppercase tracking-wider hover:bg-luxury-gold/20 transition-colors cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto max-h-[28rem] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[var(--bg-secondary)] border-b border-[var(--border-color)] text-[10px] uppercase tracking-widest text-[var(--text-faint)]">
                  <tr>
                    <th className="pl-5 pr-2 py-3 w-12 font-medium">#</th>
                    <th className="px-3 py-3 font-medium">Customer</th>
                    <th className="px-3 py-3 font-medium">Phone</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="pl-3 pr-5 py-3 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)] text-xs">
                  {filteredRecipients.map((r) => {
                    const isCurrent =
                      (isManual && manualCurrent?.id === r.id) ||
                      (!isManual && currentAutoRecipient?.id === r.id);
                    return (
                      <tr
                        key={r.id}
                        className={`transition-colors ${
                          isCurrent
                            ? 'bg-luxury-gold/8 hover:bg-luxury-gold/12'
                            : 'hover:bg-[var(--bg-card-hover)]'
                        }`}
                      >
                        <td className="pl-5 pr-2 py-3.5 text-[var(--text-faint)] tabular-nums font-mono">
                          {r.queuePosition}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 border ${
                                isCurrent
                                  ? 'bg-luxury-gold/20 border-luxury-gold/40 text-luxury-gold'
                                  : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {getInitial(r.customer_name)}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                                {r.customer_name}
                              </div>
                              {isCurrent && (
                                <div className="text-[10px] uppercase tracking-wider text-luxury-gold font-medium">
                                  {isManual ? 'Next in queue' : 'Active now'}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5 font-mono text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                          {formatPhone(r.phone_normalized)}
                        </td>
                        <td className="px-3 py-3.5">
                          <StatusPill status={r.status} />
                        </td>
                        <td className="pl-3 pr-5 py-3.5 text-[var(--text-muted)] max-w-[220px] truncate" title={r.error_reason || ''}>
                          {r.error_reason || <span className="text-[var(--text-faint)]">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List View */}
            <div className="md:hidden divide-y divide-[var(--border-color)] max-h-[30rem] overflow-y-auto">
              {filteredRecipients.map((r) => {
                const isCurrent =
                  (isManual && manualCurrent?.id === r.id) ||
                  (!isManual && currentAutoRecipient?.id === r.id);
                return (
                  <div
                    key={r.id}
                    className={`p-4 space-y-2 transition-colors ${
                      isCurrent ? 'bg-luxury-gold/8' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 border ${
                            isCurrent
                              ? 'bg-luxury-gold/20 border-luxury-gold/40 text-luxury-gold'
                              : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {getInitial(r.customer_name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[10px] font-mono text-[var(--text-faint)] tabular-nums">
                              #{r.queuePosition}
                            </span>
                            <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                              {r.customer_name}
                            </span>
                          </div>
                          <div className="text-xs font-mono text-[var(--text-muted)] tabular-nums mt-0.5">
                            {formatPhone(r.phone_normalized)}
                          </div>
                        </div>
                      </div>
                      <StatusPill status={r.status} />
                    </div>

                    {(isCurrent || r.error_reason) && (
                      <div className="pl-12 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--text-muted)] truncate">
                          {r.error_reason || ''}
                        </span>
                        {isCurrent && (
                          <span className="text-[10px] uppercase tracking-wider text-luxury-gold font-semibold shrink-0">
                            {isManual ? 'Next up' : 'Sending'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default LiveCampaignView;
