import React, { useState, useMemo, useEffect } from 'react';
import {
  HiOutlineX,
  HiOutlineClock,
  HiOutlinePhotograph,
  HiOutlineSearch,
  HiOutlineTrash,
  HiOutlineExternalLink,
  HiOutlineChatAlt2,
  HiOutlineUsers,
} from 'react-icons/hi';

const STATUS_META = {
  SENT: {
    label: 'Sent',
    dot: 'bg-emerald-400',
    text: 'text-emerald-400',
    badge: 'bg-emerald-500/12 text-emerald-400 border-emerald-500/25',
    ring: 'border-emerald-500/50 bg-emerald-500/10',
  },
  PENDING: {
    label: 'Pending',
    dot: 'bg-luxury-gold',
    text: 'text-luxury-gold',
    badge: 'bg-luxury-gold/12 text-luxury-gold border-luxury-gold/25',
    ring: 'border-luxury-gold/60 bg-luxury-gold/10',
  },
  IN_PROGRESS: {
    label: 'Sending',
    dot: 'bg-sky-400',
    text: 'text-sky-400',
    badge: 'bg-sky-500/12 text-sky-400 border-sky-500/25',
    ring: 'border-sky-500/50 bg-sky-500/10',
  },
  CLICKED: {
    label: 'Confirming',
    dot: 'bg-amber-400',
    text: 'text-amber-400',
    badge: 'bg-amber-500/12 text-amber-400 border-amber-500/25',
    ring: 'border-amber-500/50 bg-amber-500/10',
  },
  NOT_ON_WHATSAPP: {
    label: 'Not on WA',
    dot: 'bg-orange-400',
    text: 'text-orange-400',
    badge: 'bg-orange-500/12 text-orange-400 border-orange-500/25',
    ring: 'border-orange-500/50 bg-orange-500/10',
  },
  FAILED: {
    label: 'Failed',
    dot: 'bg-red-400',
    text: 'text-red-400',
    badge: 'bg-red-500/12 text-red-400 border-red-500/25',
    ring: 'border-red-500/50 bg-red-500/10',
  },
  NEEDS_REVIEW: {
    label: 'Needs Review',
    dot: 'bg-yellow-400',
    text: 'text-yellow-400',
    badge: 'bg-yellow-500/12 text-yellow-400 border-yellow-500/25',
    ring: 'border-yellow-500/50 bg-yellow-500/10',
  },
  SKIPPED: {
    label: 'Skipped',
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

const getInitial = (name) => (name || 'C').trim().charAt(0).toUpperCase() || 'C';

const formatPhone = (phone) => {
  if (!phone) return '-';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
};

const OfferHistoryModal = ({
  campaign,
  recipients,
  isLoadingRecipients,
  onClose,
  onOpenInQueue,
  onDelete,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  useEffect(() => {
    if (!campaign) return;
    setSearch('');
    setStatusFilter('ALL');
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [campaign, onClose]);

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

  const filteredRecipients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipients.filter((r) => {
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
  }, [recipients, search, statusFilter]);

  if (!campaign) return null;

  const total = recipients.length;
  const sentPct = total > 0 ? Math.round((counts.SENT / total) * 100) : 0;
  const processed =
    counts.SENT +
    counts.NOT_ON_WHATSAPP +
    counts.FAILED +
    counts.SKIPPED +
    counts.NEEDS_REVIEW;
  const campMeta = CAMPAIGN_STATUS_META[campaign.status] || CAMPAIGN_STATUS_META.PAUSED;

  const statItems = [
    { key: 'SENT', label: 'Sent', value: counts.SENT },
    { key: 'PENDING', label: 'Pending', value: counts.PENDING },
    { key: 'NOT_ON_WHATSAPP', label: 'No WA', value: counts.NOT_ON_WHATSAPP },
    { key: 'FAILED', label: 'Failed', value: counts.FAILED },
    { key: 'SKIPPED', label: 'Skipped', value: counts.SKIPPED },
    { key: 'NEEDS_REVIEW', label: 'Review', value: counts.NEEDS_REVIEW },
  ];

  const createdLabel = new Date(campaign.created_at).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[90vh] bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-color)] bg-[var(--bg-card)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-medium text-[var(--text-primary)] truncate">
                {campaign.title}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] uppercase tracking-wider font-semibold border ${campMeta.classes}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${campMeta.dot}`} />
                {campaign.status.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <HiOutlineClock className="w-3.5 h-3.5" />
                {createdLabel}
              </span>
              <span className="uppercase">{campaign.mode}</span>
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
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close offer details"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition-colors shrink-0 cursor-pointer"
          >
            <HiOutlineX className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Progress & Stats */}
          <div className="space-y-3">
            <div>
              <div className="flex justify-between items-baseline text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                <span>Delivery Summary</span>
                <span className="tabular-nums text-[var(--text-primary)] font-medium">
                  {counts.SENT} sent / {total} total ({sentPct}%)
                </span>
              </div>
              <div className="w-full h-2 bg-[var(--bg-card)] rounded-full overflow-hidden border border-[var(--border-color)]">
                <div
                  className="h-full bg-luxury-gold rounded-full transition-all duration-300"
                  style={{ width: `${sentPct}%` }}
                />
              </div>
              {processed < total && (
                <p className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
                  {total - processed} customer(s) still pending in queue.
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {statItems.map((item) => {
                const meta = STATUS_META[item.key];
                const active = statusFilter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      setStatusFilter((prev) => (prev === item.key ? 'ALL' : item.key))
                    }
                    className={`rounded-xl p-2.5 border text-left transition-all cursor-pointer ${
                      active
                        ? meta.ring
                        : 'bg-[var(--bg-card)] border-[var(--border-color)] hover:border-[var(--border-hover)]'
                    }`}
                  >
                    <div className={`text-lg font-light tabular-nums ${meta.text}`}>
                      {item.value}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] truncate">
                      {item.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Message Used */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium">
              <HiOutlineChatAlt2 className="w-3.5 h-3.5 text-luxury-gold" />
              Message Sent
            </div>
            <div className="rounded-xl rounded-tl-sm bg-[var(--input-bg)] border border-[var(--border-color)] border-l-2 border-l-luxury-gold/70 p-3.5">
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed break-words">
                {campaign.message_template || 'No message saved.'}
              </p>
            </div>
          </div>

          {/* Recipients */}
          <div className="rounded-xl border border-[var(--border-color)] overflow-hidden">
            <div className="p-3.5 bg-[var(--input-bg)]/50 border-b border-[var(--border-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <HiOutlineUsers className="w-4 h-4 text-luxury-gold shrink-0" />
                <span className="text-xs uppercase tracking-wider text-[var(--text-primary)] font-semibold">
                  Recipients ({filteredRecipients.length} / {total})
                </span>
                {statusFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('ALL')}
                    className="text-[10px] uppercase tracking-wider text-luxury-gold underline cursor-pointer"
                  >
                    Show all
                  </button>
                )}
              </div>

              <div className="relative w-full sm:w-56">
                <HiOutlineSearch className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or phone..."
                  className="w-full bg-[var(--input-bg)] border border-[var(--border-color)] rounded-lg pl-8 pr-7 py-1.5 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-luxury-gold focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <HiOutlineX className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {isLoadingRecipients ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                Loading recipients...
              </div>
            ) : filteredRecipients.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                {total === 0 ? 'No recipients recorded.' : 'No matching recipients.'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-color)] max-h-64 overflow-y-auto">
                {filteredRecipients.map((r) => {
                  const meta = STATUS_META[r.status] || STATUS_META.SKIPPED;
                  return (
                    <div
                      key={r.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-card-hover)]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-secondary)] flex items-center justify-center text-xs font-semibold shrink-0">
                          {getInitial(r.customer_name)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-medium text-[var(--text-primary)] truncate">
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
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap shrink-0 ${meta.badge}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                        {meta.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-color)] bg-[var(--bg-card)] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onDelete(campaign.id)}
            className="px-3.5 py-2 rounded-xl border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <HiOutlineTrash className="w-4 h-4" />
            Delete
          </button>

          <button
            type="button"
            onClick={() => onOpenInQueue(campaign)}
            className="px-5 py-2.5 rounded-xl bg-luxury-gold text-black text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity inline-flex items-center gap-1.5 cursor-pointer"
          >
            <HiOutlineExternalLink className="w-4 h-4" />
            Open in Queue
          </button>
        </div>
      </div>
    </div>
  );
};

export default OfferHistoryModal;
