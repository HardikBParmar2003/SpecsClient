import React, { useState, useMemo, useEffect } from 'react';
import {
  HiOutlineSearch,
  HiOutlineX,
  HiCheck,
  HiOutlineUserGroup,
  HiOutlineShieldCheck,
} from 'react-icons/hi';

const getInitial = (name) => (name || 'C').trim().charAt(0).toUpperCase() || 'C';

const formatPhone = (phone) => {
  if (!phone) return '-';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
};

const CustomerPickerModal = ({
  isOpen,
  onClose,
  customers,
  selectedIds,
  onChangeSelectedIds,
  isAutoMode,
}) => {
  const [search, setSearch] = useState('');
  const [onlyWarm, setOnlyWarm] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setSearch('');
      setOnlyWarm(false);
    }
  }, [isOpen]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const visibleCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (!isAutoMode && onlyWarm && !c.isWarm) return false;
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.phone_normalized || '').includes(q) ||
        String(c.mobile || '').includes(q)
      );
    });
  }, [customers, search, onlyWarm, isAutoMode]);

  const allVisibleSelected =
    visibleCustomers.length > 0 && visibleCustomers.every((c) => selectedSet.has(c.id));

  const toggleOne = (id) => {
    if (selectedSet.has(id)) {
      onChangeSelectedIds(selectedIds.filter((x) => x !== id));
    } else {
      onChangeSelectedIds([...selectedIds, id]);
    }
  };

  const handleToggleVisible = () => {
    if (visibleCustomers.length === 0) return;
    if (allVisibleSelected) {
      const visibleIds = new Set(visibleCustomers.map((c) => c.id));
      onChangeSelectedIds(selectedIds.filter((id) => !visibleIds.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const c of visibleCustomers) next.add(c.id);
      onChangeSelectedIds(Array.from(next));
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-color)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-luxury-gold/12 border border-luxury-gold/25 text-luxury-gold flex items-center justify-center shrink-0">
              <HiOutlineUserGroup className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-primary)] truncate">
                Select Customers
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {selectedIds.length} selected · {customers.length} available
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer picker"
            className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)] transition-colors cursor-pointer"
          >
            <HiOutlineX className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Quick Controls */}
        <div className="px-5 py-3.5 border-b border-[var(--border-color)] bg-[var(--input-bg)]/40 space-y-2.5 shrink-0">
          <div className="relative">
            <HiOutlineSearch className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or phone number..."
              className="w-full bg-[var(--input-bg)] border border-[var(--border-color)] rounded-xl pl-9 pr-8 py-2.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:border-luxury-gold focus:outline-none transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <HiOutlineX className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {isAutoMode ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400">
                <HiOutlineShieldCheck className="w-4 h-4 shrink-0" />
                Warm customers only (safe for Auto Send)
              </span>
            ) : (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOnlyWarm(false)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                    !onlyWarm
                      ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold'
                      : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyWarm(true)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                    onlyWarm
                      ? 'bg-luxury-gold/15 border-luxury-gold text-luxury-gold'
                      : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                  }`}
                >
                  Warm only
                </button>
              </div>
            )}

            <div className="flex items-center gap-3 text-[11px] font-medium">
              {visibleCustomers.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleVisible}
                  className="text-luxury-gold hover:underline cursor-pointer"
                >
                  {allVisibleSelected ? 'Unselect shown' : `Select all (${visibleCustomers.length})`}
                </button>
              )}
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeSelectedIds([])}
                  className="text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Customer List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-color)]">
          {visibleCustomers.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2">
              <p className="text-sm text-[var(--text-secondary)]">
                {customers.length === 0
                  ? isAutoMode
                    ? 'No warm customers yet — send a bill on WhatsApp first or switch to Manual.'
                    : 'No valid customers found.'
                  : 'No customers match your search.'}
              </p>
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="text-xs text-luxury-gold underline cursor-pointer"
                >
                  Clear search
                </button>
              )}
            </div>
          ) : (
            visibleCustomers.map((c) => {
              const checked = selectedSet.has(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleOne(c.id)}
                  className={`w-full px-5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    checked
                      ? 'bg-luxury-gold/8 hover:bg-luxury-gold/12'
                      : 'hover:bg-[var(--bg-card-hover)]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                        checked
                          ? 'bg-luxury-gold border-luxury-gold text-black'
                          : 'bg-[var(--input-bg)] border-[var(--input-border)]'
                      }`}
                    >
                      {checked && <HiCheck className="w-3.5 h-3.5 stroke-[2.5]" />}
                    </span>
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 border ${
                        checked
                          ? 'bg-luxury-gold/15 border-luxury-gold/40 text-luxury-gold'
                          : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {getInitial(c.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {c.name || 'Customer'}
                      </div>
                      <div className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
                        {formatPhone(c.phone_normalized)}
                      </div>
                    </div>
                  </div>

                  {c.isWarm && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-400 text-[10px] uppercase tracking-wider font-semibold shrink-0">
                      Warm
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-color)] bg-[var(--bg-secondary)] flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[var(--text-secondary)] tabular-nums">
            <strong className="text-[var(--text-primary)]">{selectedIds.length}</strong>{' '}
            {selectedIds.length === 1 ? 'customer' : 'customers'} selected
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 rounded-xl bg-luxury-gold text-black text-xs font-bold uppercase tracking-widest hover:opacity-90 transition-opacity cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default CustomerPickerModal;
