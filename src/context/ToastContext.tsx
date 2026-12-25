import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: string;
  title: string;
  message?: string;
  type: ToastType;
}

interface ToastContextValue {
  showToast: (title: string, message?: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (title: string, message?: string, type: ToastType = 'success') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, title, message, type }]);
      setTimeout(() => {
        removeToast(id);
      }, 4200);
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="no-print fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[100] flex w-[calc(100%-2rem)] max-w-[310px] flex-col items-center gap-2 pointer-events-none sm:top-4 sm:left-auto sm:right-4 sm:translate-x-0 sm:w-full sm:max-w-sm sm:items-end overflow-visible"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const borderClass =
              toast.type === 'error'
                ? 'border-red-200 dark:border-red-800/70'
                : toast.type === 'warning'
                  ? 'border-amber-200 dark:border-amber-800/70'
                  : toast.type === 'info'
                    ? 'border-slate-200/90 dark:border-slate-700/80'
                    : 'border-orange-200 dark:border-orange-800/70';
            const icon =
              toast.type === 'error' ? (
                <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 mt-0.5 text-red-600 dark:text-red-400 shrink-0" />
              ) : toast.type === 'warning' ? (
                <AlertCircle className="h-4 w-4 sm:h-5 sm:w-5 mt-0.5 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : toast.type === 'info' ? (
                <Info className="h-4 w-4 sm:h-5 sm:w-5 mt-0.5 text-slate-600 dark:text-slate-400 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 mt-0.5 text-orange-600 dark:text-orange-400 shrink-0" />
              );

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: -12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.96 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={{ left: 0.6, right: 0.6 }}
                whileDrag={{ scale: 0.98 }}
                onDragEnd={(_event, info) => {
                  if (Math.abs(info.offset.x) > 65 || Math.abs(info.velocity.x) > 300) {
                    removeToast(toast.id);
                  }
                }}
                className={`pointer-events-auto flex w-fit max-w-full sm:w-full items-start gap-2.5 sm:gap-3 rounded-xl border ${borderClass} bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3 py-2.5 sm:p-3.5 shadow-lg shadow-slate-900/8 dark:shadow-black/40 cursor-grab active:cursor-grabbing touch-pan-y select-none`}
              >
                {icon}
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] sm:text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                    {toast.title}
                  </p>
                  {toast.message && (
                    <p className="mt-0.5 text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 leading-snug sm:leading-relaxed">
                      {toast.message}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => removeToast(toast.id)}
                  className="-mr-0.5 rounded-lg p-0.5 sm:p-1 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
                  aria-label="Tutup notifikasi"
                >
                  <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
