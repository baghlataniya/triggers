import React, { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { AuthPageShell } from '../components/auth/AuthPageShell';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/auth';

export const SignupPage: React.FC = () => {
  const { signup, authError, clearAuthError } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);
    clearAuthError();
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      await signup({ fullName: fullName.trim(), email: email.trim(), password, confirmPassword });
      navigate('/', { replace: true });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to create your account. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthPageShell
      title="Create your account"
      description="Build a focused workspace for the routines and automations that move your work forward."
      footer={<>Already have an account? <Link to="/login" className="font-semibold text-[#EAB7A4] hover:text-[#F4C9B8]">Sign in</Link></>}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {(error || authError) && (
          <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm text-red-200">
            {error || `Session check failed: ${authError}`}
          </div>
        )}
        <div>
          <label htmlFor="signup-name" className="mb-2.5 block text-[13px] font-semibold tracking-[0.01em] text-[#F5F0ED]">Full name</label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            required
            minLength={2}
            maxLength={80}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            className="w-full rounded-xl border border-[#302A28] bg-[#0A0909] px-4 py-3.5 text-sm text-[#F5F0ED] placeholder:text-[#6A625E] outline-none transition focus:border-[#EAB7A4]/70 focus:ring-2 focus:ring-[#EAB7A4]/10"
            placeholder="Your name"
          />
        </div>
        <div>
          <label htmlFor="signup-email" className="mb-2.5 block text-[13px] font-semibold tracking-[0.01em] text-[#F5F0ED]">Email address</label>
          <input
            id="signup-email"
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
          <label htmlFor="signup-password" className="mb-2.5 block text-[13px] font-semibold tracking-[0.01em] text-[#F5F0ED]">Password</label>
          <div className="relative">
            <input
              id="signup-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={72}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-xl border border-[#302A28] bg-[#0A0909] px-4 py-3.5 pr-12 text-sm text-[#F5F0ED] placeholder:text-[#6A625E] outline-none transition focus:border-[#EAB7A4]/70 focus:ring-2 focus:ring-[#EAB7A4]/10"
              placeholder="At least 12 characters"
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
          <p className="mt-2 text-[11px] leading-6 tracking-[0.01em] text-[#827975]">Use uppercase and lowercase letters, a number, and a symbol. Maximum 72 UTF-8 bytes.</p>
        </div>
        <div>
          <label htmlFor="signup-confirm-password" className="mb-2.5 block text-[13px] font-semibold tracking-[0.01em] text-[#F5F0ED]">Confirm password</label>
          <div className="relative">
            <input
              id="signup-confirm-password"
              type={showConfirmPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={72}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="w-full rounded-xl border border-[#302A28] bg-[#0A0909] px-4 py-3.5 pr-12 text-sm text-[#F5F0ED] placeholder:text-[#6A625E] outline-none transition focus:border-[#EAB7A4]/70 focus:ring-2 focus:ring-[#EAB7A4]/10"
              placeholder="Enter your password again"
            />
            <button
              type="button"
              onClick={() => setShowConfirmPassword((visible) => !visible)}
              aria-label={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'}
              aria-pressed={showConfirmPassword}
              className="absolute inset-y-0 right-0 flex items-center px-3.5 text-[#827975] transition hover:text-[#EAB7A4] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#EAB7A4]/60"
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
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
          {isSubmitting ? 'Creating account...' : 'Create account'}
        </Button>
      </form>
    </AuthPageShell>
  );
};
