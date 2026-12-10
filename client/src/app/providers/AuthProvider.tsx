import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { CurrentUser, RoleCode } from '@/shared/types/auth';
import { authApi } from '@/features/auth/api/authApi';
import { tokenStorage } from '@/shared/api/client';
import { queryClient } from './QueryClientProvider';

interface AuthContextValue {
  user: CurrentUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (credentials: { username: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  refreshCurrentUser: () => Promise<CurrentUser | null>;
  hasRole: (role: RoleCode) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function clearClientAuthCaches() {
  void queryClient.cancelQueries();
  queryClient.clear();
  try {
    sessionStorage.clear();
  } catch {
    // Ignore storage restriction errors
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = tokenStorage.subscribeSessionCleared(() => {
      setUser(null);
      clearClientAuthCaches();
    });

    const logoutEpoch = tokenStorage.getLogoutEpoch();
    authApi
      .getCurrentUser()
      .then((u) => {
        if (tokenStorage.getLogoutEpoch() === logoutEpoch) {
          setUser(u);
        }
      })
      .catch(() => {
        if (tokenStorage.getLogoutEpoch() === logoutEpoch) {
          setUser(null);
          clearClientAuthCaches();
        }
      })
      .finally(() => setIsLoading(false));

    return unsubscribe;
  }, []);

  const login = async (credentials: { username: string; password: string }) => {
    clearClientAuthCaches();
    const res = await authApi.login(credentials);
    clearClientAuthCaches();
    setUser(res.user);
  };

  const logout = async () => {
    clearClientAuthCaches();
    try {
      await authApi.logout();
    } finally {
      tokenStorage.setToken(null);
      setUser(null);
      clearClientAuthCaches();
    }
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    await authApi.changePassword(currentPassword, newPassword);
    setUser(null);
    clearClientAuthCaches();
  };

  const refreshCurrentUser = useCallback(async (): Promise<CurrentUser | null> => {
    const logoutEpoch = tokenStorage.getLogoutEpoch();
    try {
      const freshUser = await authApi.getCurrentUser();
      if (tokenStorage.getLogoutEpoch() !== logoutEpoch) return null;
      setUser((prev) => {
        if (prev && (prev.id !== freshUser.id || prev.roles.join(',') !== freshUser.roles.join(','))) {
          clearClientAuthCaches();
        }
        return freshUser;
      });
      return freshUser;
    } catch (err: any) {
      if (tokenStorage.getLogoutEpoch() === logoutEpoch && (err?.status === 401 || err?.status === 403)) {
        setUser(null);
        clearClientAuthCaches();
      }
      return null;
    }
  }, []);

  const hasRole = (role: RoleCode) => {
    return !!user?.roles?.includes(role);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        logout,
        changePassword,
        refreshCurrentUser,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
