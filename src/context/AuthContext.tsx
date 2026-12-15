import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, AuthUser, clearStoredAuthToken, hydrateRuntimeServerUrl, hydrateStoredAuthToken } from '../lib/api';
import { disconnectRealtimeSocket } from '../lib/realtime';
import { getDesktopPushSubscription, supportsDesktopPush } from '../lib/desktopPush';
import { AuthContext } from './auth';

function isUnauthorized(error: unknown) {
  return error instanceof Error && (error as Error & { status?: number }).status === 401;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isBackendOffline, setIsBackendOffline] = useState(false);
  const authEpochRef = useRef(0);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setIsBackendOffline(false);
  }, []);

  const verifyCurrentSession = useCallback(async (showSpinner = false) => {
    const epoch = authEpochRef.current;
    if (showSpinner) setIsLoading(true);
    try {
      await hydrateRuntimeServerUrl();
      const token = await hydrateStoredAuthToken();
      if (authEpochRef.current !== epoch) return;
      if (!token) {
        // Still try cookie session once if running in browser cookie mode
      }
      const currentUser = await api.getCurrentUser();
      if (authEpochRef.current !== epoch) return;
      setUser(currentUser);
      setAuthError(null);
      setIsBackendOffline(false);
    } catch (error: unknown) {
      if (authEpochRef.current !== epoch) return;
      if (isUnauthorized(error)) {
        void clearStoredAuthToken();
        setIsBackendOffline(false);
        return;
      }
      setIsBackendOffline(true);
      setAuthError(error instanceof Error ? error.message : 'Unable to reach TriggerX backend.');
    } finally {
      if (authEpochRef.current === epoch) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void verifyCurrentSession(true);
  }, [verifyCurrentSession]);

  useEffect(() => {
    if (!isBackendOffline || user) return;
    const timer = window.setInterval(() => {
      void verifyCurrentSession(false);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [isBackendOffline, user, verifyCurrentSession]);

  useEffect(() => {
    const handleExpiredSession = () => {
      authEpochRef.current += 1;
      clearStoredAuthToken();
      disconnectRealtimeSocket();
      setUser(null);
      setIsLoading(false);
      setAuthError('Your session expired. Please sign in again.');
    };

    window.addEventListener('triggerx:session-expired', handleExpiredSession);
    return () => window.removeEventListener('triggerx:session-expired', handleExpiredSession);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    authEpochRef.current += 1;
    setAuthError(null);
    disconnectRealtimeSocket();
    const authenticatedUser = await api.login({ email, password });
    setUser(authenticatedUser);
    setAuthError(null);
    setIsBackendOffline(false);
    setIsLoading(false);
  }, []);

  const signup = useCallback(async (input: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) => {
    authEpochRef.current += 1;
    setAuthError(null);
    disconnectRealtimeSocket();
    const authenticatedUser = await api.signup(input);
    setUser(authenticatedUser);
    setAuthError(null);
    setIsBackendOffline(false);
    setIsLoading(false);
  }, []);

  const logout = useCallback(async () => {
    authEpochRef.current += 1;
    if (supportsDesktopPush()) {
      try {
        const subscription = await getDesktopPushSubscription();
        if (subscription) {
          try {
            await api.deletePushSubscription(subscription.endpoint);
          } catch (error) {
            console.error('[Push] Could not remove the account subscription during sign-out.', error);
          }
          try {
            await subscription.unsubscribe();
          } catch (error) {
            console.error('[Push] Could not unsubscribe this browser during sign-out.', error);
          }
        }
      } catch (error) {
        console.error('[Push] Could not inspect the browser subscription during sign-out.', error);
      }
    }

    try {
      await api.logout();
    } finally {
      clearStoredAuthToken();
      disconnectRealtimeSocket();
      setUser(null);
      setAuthError(null);
    }
  }, []);

  const retrySessionCheck = useCallback(async () => {
    await verifyCurrentSession(true);
  }, [verifyCurrentSession]);

  const value = useMemo(
    () => ({
      user,
      isLoading,
      authError,
      isBackendOffline,
      clearAuthError,
      retrySessionCheck,
      login,
      signup,
      logout
    }),
    [user, isLoading, authError, isBackendOffline, clearAuthError, retrySessionCheck, login, signup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
