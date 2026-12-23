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
        className="no-print fixed top-4 right-4 z-[100] flex w-full max-w-sm flex-col gap-2 pointer-events-none px-4 sm:px-0 overflow-visible"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const borderClass =
              toast.type === 'error'
                ? 'border-red-200 dark:border-red-800/70'
                : toast.type === 'warning'
                  ? 'border-amber-200 dark:border-amber-800/70'
                  : 'border-orange-200 dark:border-orange-800/70';
            const icon =
              toast.type === 'error' ? (
                <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0" />
              ) : toast.type === 'warning' ? (
                <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : toast.type === 'info' ? (
                <Info className="h-5 w-5 text-slate-600 dark:text-slate-400 shrink-0" />
              ) : (
                <CheckCircle2 className="h-5 w-5 text-orange-600 dark:text-orange-400 shrink-0" />
              );

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 360 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={{ left: 0.05, right: 0.9 }}
                whileDrag={{ scale: 0.99 }}
                onDragEnd={(_event, info) => {
                  if (info.offset.x > 75 || info.velocity.x > 300) {
                    removeToast(toast.id);
                  }
                }}
                className={`pointer-events-auto flex items-start gap-3 rounded-xl border ${borderClass} bg-white dark:bg-slate-900 p-3.5 shadow-lg shadow-slate-900/5 dark:shadow-black/40 cursor-grab active:cursor-grabbing touch-pan-y select-none`}
              >
                {icon}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{toast.title}</p>
                  {toast.message && (
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {toast.message}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => removeToast(toast.id)}
                  className="rounded-lg p-1 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Tutup notifikasi"
                >
                  <X className="h-4 w-4" />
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
