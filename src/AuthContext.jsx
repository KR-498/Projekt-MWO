import { createContext, useContext, useState, useEffect, useRef } from 'react';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('restauracja_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState(() => localStorage.getItem('restauracja_token') || null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isAdminSettingsOpen, setIsAdminSettingsOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = (message, type = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (token && user) {
      localStorage.setItem('restauracja_token', token);
      localStorage.setItem('restauracja_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('restauracja_token');
      localStorage.removeItem('restauracja_user');
    }
  }, [token, user]);

  const login = async (email, password) => {
    const res = await fetch('http://localhost:4000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd logowania.');

    setToken(data.token);
    setUser(data.user);
    setIsAuthModalOpen(false);

    const firstName = data.user?.name ? data.user.name.trim().split(' ')[0] : '';
    showToast(
        firstName ? `Zalogowano pomyślnie. Witaj, ${firstName}!` : 'Zalogowano pomyślnie!',
        'success'
    );
  };

  const register = async (name, email, phone, password) => {
    const res = await fetch('http://localhost:4000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, phone, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd rejestracji.');

    setToken(data.token);
    setUser(data.user);
    setIsAuthModalOpen(false);

    const firstName = data.user?.name ? data.user.name.trim().split(' ')[0] : '';
    showToast(
        firstName ? `Konto utworzone. Witaj, ${firstName}!` : 'Rejestracja zakończona pomyślnie!',
        'success'
    );
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setIsAdminSettingsOpen(false);
    showToast('Wylogowano z konta. Do zobaczenia!', 'info');
  };

  const isAdmin =
      user?.role === 'admin' &&
      String(user?.email || '').toLowerCase() === 'admin@admin.com';

  return (
      <AuthContext.Provider
          value={{
            user,
            token,
            isAuthenticated: Boolean(user && token),
            isAdmin,
            isAuthModalOpen,
            setIsAuthModalOpen,
            isAdminSettingsOpen,
            setIsAdminSettingsOpen,
            login,
            register,
            logout,
          }}
      >
        {children}

        {toast && (
            <div
                className={`auth-toast auth-toast--${toast.type}`}
                role="status"
                aria-live="polite"
            >
          <span className="auth-toast__icon" aria-hidden="true">
            {toast.type === 'success' ? '✓' : '•'}
          </span>
              <span className="auth-toast__text">{toast.message}</span>
              <button
                  type="button"
                  className="auth-toast__close"
                  onClick={() => setToast(null)}
                  aria-label="Zamknij powiadomienie"
              >
                ×
              </button>
            </div>
        )}
      </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}