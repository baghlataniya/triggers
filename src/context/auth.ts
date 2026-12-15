import { createContext, useContext } from 'react';
import { AuthUser } from '../lib/api';

export interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  authError: string | null;
  isBackendOffline: boolean;
  clearAuthError: () => void;
  retrySessionCheck: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  signup: (input: { fullName: string; email: string; password: string; confirmPassword: string }) => Promise<void>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
