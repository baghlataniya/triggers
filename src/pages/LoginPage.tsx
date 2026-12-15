import React, { FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { AuthPageShell } from '../components/auth/AuthPageShell';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/auth';

export const LoginPage: React.FC = () => {
  const { login, authError, isBackendOffline, clearAuthError, retrySessionCheck } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);
    clearAuthError();
    setIsSubmitting(true);
    try {
      await login(email.trim(), password);
      const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
      navigate(from && from.startsWith('/') ? from : '/', { replace: true });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to sign in. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthPageShell
      title="Welcome back"
      description="Sign in to pick up where you left off in your automation workspace."
      spaciousText
      footer={<>New to TriggerX? <Link to="/signup" className="font-semibold text-[#EAB7A4] hover:text-[#F4C9B8]">Create an account</Link></>}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {(error || authError) && (
          <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm text-red-200 flex items-center justify-between gap-3">
            <span>{error || (isBackendOffline ? authError : `Session check failed: ${authError}`)}</span>
            {isBackendOffline && !error && (
              <button
                type="button"
                onClick={() => void retrySessionCheck()}
                className="shrink-0 rounded-lg border border-red-400/40 px-2.5 py-1 text-xs font-semibold text-red-100 hover:bg-red-500/20"
              >
                Retry
              </button>
            )}
          </div>
        )}
        <div>
          <label htmlFor="login-email" className="mb-2.5 block text-[13px] font-semibold tracking-[0.015em] [word-spacing:0.02em] text-[#F5F0ED]">Email address</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="w-full rounded-xl border border-[#302A28] bg-[#0A0909] px-4 py-3.5 text-sm text-[#F5F0ED] placeholder:text-[#6A625E] outline-none transition focus:border-[#EAB7A4]/70 focus:ring-2 focus:ring-[#EAB7A4]/10"
            placeholder="you@example.com"
          />
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <label htmlFor="login-password" className="block text-[13px] font-semibold tracking-[0.015em] [word-spacing:0.02em] text-[#F5F0ED]">Password</label>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              maxLength={1024}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-xl border border-[#302A28] bg-[#0A0909] px-4 py-3.5 pr-12 text-sm text-[#F5F0ED] placeholder:text-[#6A625E] outline-none transition focus:border-[#EAB7A4]/70 focus:ring-2 focus:ring-[#EAB7A4]/10"
              placeholder="Enter your password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex items-center px-3.5 text-[#827975] transition hover:text-[#EAB7A4] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#EAB7A4]/60"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="w-full whitespace-nowrap"
          icon={isSubmitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          iconPosition={isSubmitting ? 'left' : 'right'}
        >
          {isSubmitting ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
    </AuthPageShell>
  );
};
