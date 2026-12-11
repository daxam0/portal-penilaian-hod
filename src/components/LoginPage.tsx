import React, { useState } from 'react';
import { Database, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PWAInstallButton } from './PWAInstallButton';

export const LoginPage: React.FC = () => {
  const { login, connectionMode } = useApp();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    const res = await login(identifier, password);
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Gagal masuk. Periksa kembali NIP/Email dan Password Anda.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="border-b border-slate-200 bg-white px-6 py-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Portal Penilaian"
              className="h-9 w-9 object-contain shrink-0"
            />
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Portal Penilaian
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs font-medium text-slate-500">
              {connectionMode === 'supabase'
                ? 'Terhubung Supabase'
                : 'Supabase Belum Terkonfigurasi'}
            </span>
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-10">
        <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-12 items-stretch">
          {/* Login Form Card */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 sm:p-8 flex flex-col justify-center">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
                Masuk ke Portal Penilaian
              </h1>
              <p className="mt-2 text-sm text-slate-500">
                Gunakan NIP atau Email perusahaan Anda (atau Email Akun Master) beserta password untuk mengakses jadwal, kuesioner, dan rapor kinerja.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  NIP atau Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-identifier"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Contoh: NIP karyawan atau email@perusahaan.co.id"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                    required
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password akun Anda"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Password bawaan karyawan adalah Tanggal Lahir format{' '}
                  <span className="font-mono font-medium text-slate-700">yyyymmdd</span> (misal{' '}
                  <span className="font-mono">19980517</span>).
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? 'Memverifikasi Akun...' : 'Masuk Sekarang'}
              </button>
            </form>
          </div>

          {/* Info Card (No Dummy Accounts) */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 sm:p-8 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-orange-600">
                <ShieldCheck className="h-5 w-5" />
                <span className="text-xs font-semibold tracking-wide">
                  AUTENTIKASI TERPUSAT SUPABASE
                </span>
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Panduan Masuk Portal
              </h2>
              <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <p className="font-semibold text-slate-900">1. Karyawan / Penilai / Store Manager</p>
                  <p className="mt-1">
                    Masuk dengan <strong>NIP</strong> atau <strong>Email</strong> yang terdaftar di tabel karyawan Supabase beserta password akun Anda.
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <p className="font-semibold text-slate-900">2. Akun Master (Non-Karyawan)</p>
                  <p className="mt-1">
                    Masuk dengan Email & Password akun <strong>SuperAdmin</strong> yang telah dikonfigurasi metadata <code className="font-mono text-[11px]">{`{"role":"SuperAdmin","is_master":true}`}</code> di Supabase Authentication.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
              <div className="flex items-start gap-2.5">
                <Database className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
                <span>
                  {connectionMode === 'supabase'
                    ? 'Seluruh data organisasi, jadwal, jawaban, dan rapor tersimpan langsung di database Supabase.'
                    : 'Variabel lingkungan Supabase belum terdeteksi.'}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <KeyRound className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  Verifikasi NIP dan autentikasi berjalan langsung melalui layanan Supabase Auth.
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white px-6 py-4 text-center text-xs text-slate-500">
        Portal Penilaian · Sistem Evaluasi Kinerja & Pembinaan Terpadu
      </footer>
    </div>
  );
};
