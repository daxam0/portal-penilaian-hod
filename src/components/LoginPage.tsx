import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useApp } from '../context/AppContext';

const REMEMBERED_IDENTIFIER_KEY = 'portal_penilaian_remembered_id';

export const LoginPage: React.FC = () => {
  const { login } = useApp();
  const [identifier, setIdentifier] = useState<string>(() => {
    try {
      return window.localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBERED_IDENTIFIER_KEY));
    } catch {
      return false;
    }
  });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    const res = await login(identifier, password);
    setSubmitting(false);
    if (res.ok) {
      try {
        if (rememberMe && identifier.trim()) {
          window.localStorage.setItem(REMEMBERED_IDENTIFIER_KEY, identifier.trim());
        } else {
          window.localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY);
        }
      } catch {
        // ignore storage errors
      }
      return;
    }
    setErrorMsg(
      res.error || 'Gagal masuk. Periksa kembali Email/NIP dan Password Anda.'
    );
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-12 bg-gradient-to-b from-[#fffcee] via-[#fbfbf7] to-[#f9fafb] dark:from-[#21180b] dark:via-slate-950 dark:to-slate-950 transition-colors">
      <div className="flex w-full max-w-[440px] flex-col items-center">
        {/* Centered Brand Mark Card */}
        <div className="flex h-[76px] w-[76px] items-center justify-center rounded-[20px] bg-[#fcfaf2] dark:bg-slate-900 shadow-[0_12px_28px_-4px_rgba(240,185,40,0.42),0_4px_12px_rgba(245,200,70,0.28)] dark:shadow-[0_12px_30px_rgba(240,158,15,0.22),0_4px_12px_rgba(0,0,0,0.5)] overflow-hidden">
          <img
            src="/logo.png"
            alt="Portal Penilaian"
            className="h-[74px] w-[74px] object-contain"
          />
        </div>

        {/* Heading & Subtitle */}
        <h1 className="mt-5 text-[26px] font-bold tracking-tight text-[#121827] dark:text-slate-100 text-center">
          Portal Penilaian
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 text-center">
          Masuk dengan Email atau NIP
        </p>

        {/* Login Form Card */}
        <div className="mt-8 w-full rounded-[22px] border border-slate-100/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 sm:p-8 shadow-[0_8px_32px_rgba(15,23,42,0.04)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-2"
              >
                Email / NIP
              </label>
              <input
                id="login-identifier"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="nama@email.com"
                autoComplete="username"
                className="w-full rounded-xl border border-slate-200/90 dark:border-slate-700 bg-[#f9fafb] dark:bg-slate-800/80 px-4 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-orange-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/20 transition-colors"
                required
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[13px] font-semibold text-slate-700 dark:text-slate-300 mb-2"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-slate-200/90 dark:border-slate-700 bg-[#f9fafb] dark:bg-slate-800/80 pl-4 pr-11 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-orange-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/20 transition-colors"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-[18px] w-[18px]" />
                  ) : (
                    <Eye className="h-[18px] w-[18px]" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center">
              <label
                htmlFor="login-remember"
                className="inline-flex items-center gap-2.5 text-[13px] font-medium text-slate-600 dark:text-slate-400 select-none cursor-pointer"
              >
                <input
                  id="login-remember"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border border-slate-300 dark:border-slate-600 accent-orange-600 cursor-pointer"
                />
                <span>Ingat saya</span>
              </label>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? 'Memverifikasi...' : 'Masuk'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
