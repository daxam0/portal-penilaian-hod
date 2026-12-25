import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, X } from 'lucide-react';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${className}`}>
    {children}
  </div>
);

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="mb-6 flex items-start justify-between gap-3 sm:items-center">
    <div className="min-w-0 flex-1">
      <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl text-balance">
        {title}
      </h1>
      {subtitle && (
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-3xl">{subtitle}</p>
      )}
    </div>
    {actions && (
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2 shrink-0 pt-0.5 sm:pt-0">{actions}</div>
    )}
  </div>
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, description, actionLabel, onAction }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-400 dark:text-slate-500">
      {icon}
    </div>
    <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
    <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
      {description}
    </p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 transition-colors cursor-pointer whitespace-nowrap"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
    <div className="h-8 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-10 w-full animate-pulse rounded-lg bg-slate-50 dark:bg-slate-800/60" />
    ))}
  </div>
);

export const SemanticStatusText: React.FC<{
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  label: string;
}> = ({ tone, label }) => {
  const styles =
    tone === 'success'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-red-700 dark:text-red-400'
          : 'text-slate-600 dark:text-slate-400';

  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
        ? Clock
        : tone === 'danger'
          ? AlertTriangle
          : null;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${styles}`}>
      {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
      <span>{label}</span>
    </span>
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  maxHeightClass?: string;
  children: React.ReactNode;
}> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  maxHeightClass = 'max-h-[78dvh] sm:max-h-[88vh]',
  children,
}) => {
  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-4 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidthClass} ${maxHeightClass} flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden`}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 sm:gap-4 border-b border-slate-200 dark:border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmDeleteModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: string;
  itemName?: string;
  description?: string;
}> = ({
  open,
  onClose,
  onConfirm,
  title = 'Konfirmasi Hapus Data',
  itemName,
  description = 'Data yang dihapus tidak langsung hilang permanen, melainkan dipindahkan ke penampung Data Terhapus di menu Riwayat Perubahan dan masih dapat dipulihkan (Restore).',
}) => {
  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 dark:bg-black/70 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] rounded-xl border border-orange-200 dark:border-orange-900/70 bg-white dark:bg-slate-900 shadow-2xl overflow-y-auto">
        <div className="flex items-start gap-3 sm:gap-3.5 border-b border-orange-100 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/40 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-200 dark:border-orange-800/70 bg-white dark:bg-slate-900 text-orange-600 dark:text-orange-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Mohon pastikan kembali sebelum memindahkan ke Data Terhapus.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1 text-slate-400 dark:text-slate-500 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Tutup konfirmasi hapus"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-4 sm:px-6 sm:py-5 space-y-3">
          {itemName && (
            <div className="rounded-lg border border-orange-200 dark:border-orange-900/60 bg-orange-50/40 dark:bg-orange-950/30 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-orange-700 dark:text-orange-300">Item yang akan dihapus:</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100 break-words">{itemName}</p>
            </div>
          )}
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">{description}</p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 px-4 py-3 sm:px-6 sm:py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            Tidak
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
          >
            Ya, Pindahkan ke Sampah
          </button>
        </div>
      </div>
    </div>
  );
};

export const ConfirmPermanentDeleteModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  itemName?: string;
  moduleName?: string;
  relatedSummary?: string;
}> = ({ open, onClose, onConfirm, itemName, moduleName, relatedSummary }) => {
  const [typedConfirm, setTypedConfirm] = React.useState('');

  React.useEffect(() => {
    if (!open) {
      setTypedConfirm('');
    }
  }, [open]);

  if (!open) return null;

  const isMatched = typedConfirm.trim() === 'HAPUS';

  return (
    <div
      className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 dark:bg-black/75 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] rounded-xl border border-red-300 dark:border-red-900/70 bg-white dark:bg-slate-900 shadow-2xl overflow-y-auto">
        <div className="flex items-start gap-3 sm:gap-3.5 border-b border-red-100 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 dark:border-red-800/70 bg-white dark:bg-slate-900 text-red-600 dark:text-red-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-red-950 dark:text-red-200">
              Konfirmasi Hapus Permanen
            </h2>
            <p className="mt-0.5 text-xs text-red-700 dark:text-red-300">
              Tindakan ini tidak dapat dibatalkan atau di-Restore kembali.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1 text-red-400 hover:bg-white dark:hover:bg-slate-800 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
            aria-label="Tutup konfirmasi hapus permanen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-4 sm:px-6 sm:py-5 space-y-4">
          {itemName && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/30 px-3.5 py-2.5 space-y-1">
              {moduleName && (
                <p className="text-[11px] font-semibold text-red-700 dark:text-red-300">{moduleName}</p>
              )}
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">{itemName}</p>
              {relatedSummary && (
                <p className="text-[11px] text-slate-600 dark:text-slate-400 break-words">{relatedSummary}</p>
              )}
            </div>
          )}

          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Data akan dihapus secara permanen dari penampung Data Terhapus serta database
            Supabase. Jika data ini masih ingin disimpan untuk arsip, klik{' '}
            <strong className="font-semibold text-slate-800 dark:text-slate-200">Batal</strong> dan gunakan
            tombol <strong className="font-semibold text-emerald-700 dark:text-emerald-400">Restore</strong>.
          </p>

          <div>
            <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              Ketik <span className="font-mono font-bold text-red-600 dark:text-red-400">HAPUS</span> untuk
              melanjutkan:
            </label>
            <input
              type="text"
              value={typedConfirm}
              onChange={(e) => setTypedConfirm(e.target.value)}
              placeholder="Ketik HAPUS"
              autoFocus
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono uppercase tracking-wider text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200 dark:focus:ring-red-900/50"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 px-4 py-3 sm:px-6 sm:py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!isMatched}
            onClick={() => {
              if (!isMatched) return;
              onConfirm();
              onClose();
            }}
            className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            Hapus Permanen
          </button>
        </div>
      </div>
    </div>
  );
};


