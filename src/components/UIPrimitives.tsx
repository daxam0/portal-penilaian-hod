import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, X } from 'lucide-react';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div className={`rounded-xl border border-slate-200 bg-white ${className}`}>
    {children}
  </div>
);

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl text-balance">
        {title}
      </h1>
      {subtitle && (
        <p className="mt-1 text-sm text-slate-500 max-w-3xl">{subtitle}</p>
      )}
    </div>
    {actions && (
      <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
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
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-50 text-slate-400">
      {icon}
    </div>
    <h3 className="mt-4 text-sm font-semibold text-slate-900">{title}</h3>
    <p className="mt-1 max-w-sm text-xs text-slate-500 leading-relaxed">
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
  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
    <div className="h-8 w-full animate-pulse rounded-lg bg-slate-100" />
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-10 w-full animate-pulse rounded-lg bg-slate-50" />
    ))}
  </div>
);

export const SemanticStatusText: React.FC<{
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  label: string;
}> = ({ tone, label }) => {
  const styles =
    tone === 'success'
      ? 'text-emerald-700'
      : tone === 'warning'
        ? 'text-amber-700'
        : tone === 'danger'
          ? 'text-red-700'
          : 'text-slate-600';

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
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidthClass = 'max-w-2xl', children }) => {
  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[90vh] flex flex-col rounded-xl border border-slate-200 bg-white shadow-xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Tutup modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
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
      className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl border border-orange-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-start gap-3.5 border-b border-orange-100 bg-orange-50/70 px-6 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-orange-200 bg-white text-orange-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Mohon pastikan kembali sebelum memindahkan ke Data Terhapus.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700 cursor-pointer"
            aria-label="Tutup konfirmasi hapus"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-3">
          {itemName && (
            <div className="rounded-lg border border-orange-200 bg-orange-50/40 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-orange-700">Item yang akan dihapus:</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 break-words">{itemName}</p>
            </div>
          )}
          <p className="text-xs leading-relaxed text-slate-600">{description}</p>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/60 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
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
      className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl border border-red-300 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-start gap-3.5 border-b border-red-100 bg-red-50 px-6 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-white text-red-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-red-950">
              Konfirmasi Hapus Permanen
            </h2>
            <p className="mt-0.5 text-xs text-red-700">
              Tindakan ini tidak dapat dibatalkan atau di-Restore kembali.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-red-400 hover:bg-white hover:text-red-700 cursor-pointer"
            aria-label="Tutup konfirmasi hapus permanen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {itemName && (
            <div className="rounded-lg border border-red-200 bg-red-50/40 px-3.5 py-2.5 space-y-1">
              {moduleName && (
                <p className="text-[11px] font-semibold text-red-700">{moduleName}</p>
              )}
              <p className="text-sm font-bold text-slate-900 break-words">{itemName}</p>
              {relatedSummary && (
                <p className="text-[11px] text-slate-600 break-words">{relatedSummary}</p>
              )}
            </div>
          )}

          <p className="text-xs leading-relaxed text-slate-600">
            Data akan dihapus secara permanen dari penampung Data Terhapus serta database
            Supabase. Jika data ini masih ingin disimpan untuk arsip, klik{' '}
            <strong className="font-semibold text-slate-800">Batal</strong> dan gunakan
            tombol <strong className="font-semibold text-emerald-700">Restore</strong>.
          </p>

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1.5">
              Ketik <span className="font-mono font-bold text-red-600">HAPUS</span> untuk
              melanjutkan:
            </label>
            <input
              type="text"
              value={typedConfirm}
              onChange={(e) => setTypedConfirm(e.target.value)}
              placeholder="Ketik HAPUS"
              autoFocus
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase tracking-wider text-slate-900 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-200"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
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


