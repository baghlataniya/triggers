import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/auth';

const SessionLoading: React.FC = () => (
  <div className="min-h-screen bg-[#0A0909] flex items-center justify-center">
    <div className="flex items-center gap-3 text-sm text-[#A49B97]" role="status">
      <span className="w-4 h-4 rounded-full border-2 border-[#EAB7A4] border-t-transparent animate-spin" />
      Verifying your session...
    </div>
  </div>
);

export const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <SessionLoading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <>{children}</>;
};

export const PublicOnly: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <SessionLoading />;
  if (user) {
    const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
    return <Navigate to={from && from.startsWith('/') ? from : '/'} replace />;
  }
  return <>{children}</>;
};
