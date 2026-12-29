import React, { useState } from 'react';
import type { AppRoute, UserProfile } from '../ports/appPorts';
import { BrandMark } from './Icons';

interface AuthPageProps {
  mode: 'login' | 'register';
  onNavigate: (route: AppRoute) => void;
  onSubmitLogin: (email: string, password: string) => UserProfile;
  onSubmitRegister: (fullName: string, email: string, password: string) => UserProfile;
  onContinueGuest: () => void;
}

export function AuthPage({
  mode,
  onNavigate,
  onSubmitLogin,
  onSubmitRegister,
  onContinueGuest,
}: AuthPageProps) {
  const isRegister = mode === 'register';
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegister) {
      onSubmitRegister(fullName, email, password);
    } else {
      onSubmitLogin(email, password);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sb-header">
        <button
          type="button"
          className="mr-auto flex cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0"
          onClick={() => onNavigate('home')}
        >
          <BrandMark size={28} />
          <b className="text-[21px] font-bold tracking-tight">SyncBoard</b>
        </button>
        <button type="button" className="sb-btn" onClick={() => onNavigate('home')}>
          Back
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-[420px] flex-1 items-start px-5 pt-[10vh]">
        <form className="sb-card flex w-full flex-col gap-3 p-6" onSubmit={handleSubmit}>
          <h2 className="m-0 text-[24px] font-bold tracking-tight">
            {isRegister ? 'Create an account' : 'Welcome back'}
          </h2>
          <p className="m-0 text-[13.5px]" style={{ color: 'var(--sb-mute)' }}>
            {isRegister
              ? 'Save rooms locally now — cloud sync arrives in Phase 3.'
              : 'Sign in to access your recent SyncBoard rooms.'}
          </p>

          {isRegister && (
            <label className="flex flex-col gap-1 text-[13.5px] font-medium">
              Full name
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aman Sharma"
                className="sb-input"
              />
            </label>
          )}

          <label className="flex flex-col gap-1 text-[13.5px] font-medium">
            Email
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="sb-input"
            />
          </label>

          <label className="flex flex-col gap-1 text-[13.5px] font-medium">
            Password
            <input
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="sb-input"
            />
          </label>

          <div className="mt-1 flex flex-wrap items-center gap-2">
            <button type="submit" className="sb-btn sb-btn-primary flex-1 py-2.5 font-semibold">
              {isRegister ? 'Create account' : 'Sign in'}
            </button>
            <button
              type="button"
              className="sb-btn py-2.5"
              onClick={() => onNavigate(isRegister ? 'login' : 'register')}
            >
              {isRegister ? 'I have an account' : 'I need an account'}
            </button>
          </div>

          <button
            type="button"
            className="sb-btn sb-btn-ghost mt-1 w-full text-[13px]"
            style={{ color: 'var(--sb-mute)' }}
            onClick={onContinueGuest}
          >
            Continue as guest without signing up →
          </button>
        </form>
      </main>
    </div>
  );
}
