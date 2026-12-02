import { useState } from 'react';
import { useAuth } from './AuthContext';

export default function AuthModal() {
    const { isAuthModalOpen, setIsAuthModalOpen, login, register } = useAuth();
    const [mode, setMode] = useState('login'); // 'login' | 'register' | 'reset'
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [phone, setPhone] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(null);
    const [loading, setLoading] = useState(false);

    if (!isAuthModalOpen) return null;

    const switchMode = (nextMode) => {
        setMode(nextMode);
        setError(null);
        setSuccess(null);
        setPassword('');
        setConfirmPassword('');
    };

    const handleClose = () => {
        setMode('login');
        setName('');
        setEmail('');
        setPhone('');
        setPassword('');
        setConfirmPassword('');
        setError(null);
        setSuccess(null);
        setIsAuthModalOpen(false);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError(null);
        setSuccess(null);

        if (mode === 'reset' && password !== confirmPassword) {
            setError('Wpisane hasła nie są identyczne.');
            return;
        }

        setLoading(true);

        try {
            if (mode === 'login') {
                await login(email, password);
                setName('');
                setEmail('');
                setPhone('');
                setPassword('');
            } else if (mode === 'register') {
                await register(name, email, phone, password);
                setName('');
                setEmail('');
                setPhone('');
                setPassword('');
            } else if (mode === 'reset') {
                const res = await fetch('http://localhost:4000/api/auth/reset-password', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: email.trim(),
                        newPassword: password,
                    }),
                });

                const data = await res.json();
                if (!res.ok) {
                    throw new Error(data.error || 'Nie udało się zmienić hasła.');
                }

                setMode('login');
                setPassword('');
                setConfirmPassword('');
                setSuccess(data.message || 'Hasło zostało zmienione. Możesz się teraz zalogować.');
            }
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const headingText =
        mode === 'login'
            ? 'Witaj ponownie'
            : mode === 'register'
                ? 'Załóż konto'
                : 'Zmiana hasła';

    const submitButtonText = loading
        ? 'Przetwarzanie...'
        : mode === 'login'
            ? 'Zaloguj się'
            : mode === 'register'
                ? 'Zarejestruj się'
                : 'Zmień hasło';

    return (
        <div className="cart-overlay" onClick={handleClose}>
            <div
                className="auth-modal"
                onClick={(e) => e.stopPropagation()}
                style={{
                    background: 'var(--cream)',
                    width: '100%',
                    maxWidth: '420px',
                    margin: 'auto',
                    padding: '2rem',
                    borderRadius: '8px',
                    boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
                    position: 'relative',
                }}
            >
                <button
                    type="button"
                    onClick={handleClose}
                    style={{
                        position: 'absolute',
                        top: '1rem',
                        right: '1.2rem',
                        background: 'none',
                        border: 'none',
                        fontSize: '1.6rem',
                        cursor: 'pointer',
                        color: 'var(--muted)',
                    }}
                >
                    ×
                </button>

                <h2 style={{ fontFamily: 'var(--serif)', marginBottom: '1.2rem', textAlign: 'center' }}>
                    {headingText}
                </h2>

                {mode !== 'reset' && (
                    <div className="cart-planning__toggle" style={{ marginBottom: '1.5rem' }}>
                        <button
                            type="button"
                            className={`toggle-btn ${mode === 'login' ? 'active' : ''}`}
                            onClick={() => switchMode('login')}
                        >
                            Logowanie
                        </button>
                        <button
                            type="button"
                            className={`toggle-btn ${mode === 'register' ? 'active' : ''}`}
                            onClick={() => switchMode('register')}
                        >
                            Rejestracja
                        </button>
                    </div>
                )}

                <form onSubmit={handleSubmit}>
                    {mode === 'register' && (
                        <div className="cart-planning__group">
                            <label>Imię i nazwisko *</label>
                            <input
                                type="text"
                                placeholder="Jan Kowalski"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                required
                            />
                        </div>
                    )}

                    <div className="cart-planning__group">
                        <label>Adres e-mail *</label>
                        <input
                            type="email"
                            placeholder="jan@domena.pl"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>

                    {mode === 'register' && (
                        <div className="cart-planning__group">
                            <label>Telefon (opcjonalnie)</label>
                            <input
                                type="tel"
                                placeholder="+48 600 700 800"
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                            />
                        </div>
                    )}

                    <div className="cart-planning__group">
                        <label>{mode === 'reset' ? 'Nowe hasło *' : 'Hasło *'}</label>
                        <input
                            type="password"
                            placeholder="Minimum 6 znaków"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            minLength={6}
                            required
                        />

                        {mode === 'login' && (
                            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
                                <button
                                    type="button"
                                    onClick={() => switchMode('reset')}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        padding: 0,
                                        fontFamily: 'var(--sans)',
                                        fontSize: '0.78rem',
                                        color: 'var(--muted)',
                                        cursor: 'pointer',
                                        textDecoration: 'underline',
                                    }}
                                >
                                    Nie pamiętasz hasła?
                                </button>
                            </div>
                        )}
                    </div>

                    {mode === 'reset' && (
                        <div className="cart-planning__group">
                            <label>Powtórz nowe hasło *</label>
                            <input
                                type="password"
                                placeholder="Wpisz ponownie nowe hasło"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                minLength={6}
                                required
                            />
                        </div>
                    )}

                    {error && <p className="cart-planning__error">{error}</p>}
                    {success && <p className="admin-settings-modal__success">{success}</p>}

                    <button
                        type="submit"
                        className="cart-sidebar__submit-btn"
                        style={{ width: '100%', marginTop: '1rem' }}
                        disabled={loading}
                    >
                        {submitButtonText}
                    </button>

                    {mode === 'reset' && (
                        <div style={{ textAlign: 'center', marginTop: '0.9rem' }}>
                            <button
                                type="button"
                                onClick={() => switchMode('login')}
                                style={{
                                    background: 'none',
                                    border: 'none',
                                    padding: 0,
                                    fontFamily: 'var(--sans)',
                                    fontSize: '0.8rem',
                                    color: 'var(--muted)',
                                    cursor: 'pointer',
                                }}
                            >
                                ← Wróć do logowania
                            </button>
                        </div>
                    )}
                </form>
            </div>
        </div>
    );
}