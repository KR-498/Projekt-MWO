import { useState } from 'react';
import { useAuth } from './AuthContext';
import PasswordInput from './PasswordInput';

const PASSWORD_RULES = [
    { id: 'len', label: 'Minimum 8 znaków', test: (pwd) => pwd.length >= 8 },
    { id: 'upper', label: 'Przynajmniej jedna wielka litera', test: (pwd) => /[A-ZĄĆĘŁŃÓŚŹŻ]/.test(pwd) },
    { id: 'lower', label: 'Przynajmniej jedna mała litera', test: (pwd) => /[a-ząćęłńóśźż]/.test(pwd) },
    { id: 'digit', label: 'Przynajmniej jedna cyfra', test: (pwd) => /\d/.test(pwd) },
    { id: 'special', label: 'Przynajmniej jeden znak specjalny (!@#$...)', test: (pwd) => /[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż\s]/.test(pwd) },
];

export default function AuthModal() {
    const { isAuthModalOpen, setIsAuthModalOpen, login, register } = useAuth();
    const [mode, setMode] = useState('login'); // 'login' | 'register' | 'reset'
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [phonePrefix, setPhonePrefix] = useState('+48');
    const [customPrefix, setCustomPrefix] = useState('+');
    const [phone, setPhone] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(null);
    const [loading, setLoading] = useState(false);

    if (!isAuthModalOpen) return null;

    const handleCustomPrefixChange = (e) => {
        const raw = e.target.value;
        const digits = raw.replace(/\D/g, '').slice(0, 3);
        if (digits.length > 0) {
            setCustomPrefix(`+${digits}`);
        } else if (raw.startsWith('+')) {
            setCustomPrefix('+');
        } else {
            setCustomPrefix('');
        }
    };

    const handlePhoneChange = (e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 9);
        const formatted = digits.match(/.{1,3}/g)?.join(' ') || '';
        setPhone(formatted);
    };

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
        setPhonePrefix('+48');
        setCustomPrefix('+');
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

        // Walidacja siły hasła przy rejestracji oraz zmianie hasła
        if (mode === 'register' || mode === 'reset') {
            const failedRule = PASSWORD_RULES.find((rule) => !rule.test(password));
            if (failedRule) {
                setError(`Hasło nie spełnia wymagań: ${failedRule.label.toLowerCase()}.`);
                return;
            }
        }

        if (mode === 'reset' && password !== confirmPassword) {
            setError('Wpisane hasła nie są identyczne.');
            return;
        }

        // Składanie numeru telefonu z prefiksem (jeśli użytkownik go podał)
        let fullPhone = '';
        if (mode === 'register' && phone.trim().length > 0) {
            const digitsOnly = phone.replace(/\D/g, '');
            if (digitsOnly.length !== 9) {
                setError('Numer telefonu musi składać się z dokładnie 9 cyfr.');
                return;
            }
            const activePrefix =
                phonePrefix === 'other'
                    ? customPrefix.trim().startsWith('+')
                        ? customPrefix.trim()
                        : `+${customPrefix.trim()}`
                    : phonePrefix;
            fullPhone = `${activePrefix} ${phone.trim()}`;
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
                await register(name, email, fullPhone, password);
                setName('');
                setEmail('');
                setPhonePrefix('+48');
                setCustomPrefix('+');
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
                    maxWidth: '440px',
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
                            <label htmlFor="auth-phone">Telefon (opcjonalnie)</label>
                            <div
                                style={{
                                    display: 'grid',
                                    gridTemplateColumns: phonePrefix === 'other' ? '115px 75px 1fr' : '115px 1fr',
                                    gap: '0.5rem',
                                }}
                            >
                                <select
                                    id="auth-phone-prefix"
                                    value={phonePrefix}
                                    onChange={(e) => setPhonePrefix(e.target.value)}
                                    aria-label="Kierunkowy kraju"
                                >
                                    <option value="+48">🇵🇱 +48</option>
                                    <option value="+49">🇩🇪 +49</option>
                                    <option value="+44">🇬🇧 +44</option>
                                    <option value="+39">🇮🇹 +39</option>
                                    <option value="+380">🇺🇦 +380</option>
                                    <option value="+420">🇨🇿 +420</option>
                                    <option value="+421">🇸🇰 +421</option>
                                    <option value="+33">🇫🇷 +33</option>
                                    <option value="+34">🇪🇸 +34</option>
                                    <option value="+1">🇺🇸 +1</option>
                                    <option value="other">Inny</option>
                                </select>
                                {phonePrefix === 'other' && (
                                    <input
                                        type="text"
                                        value={customPrefix}
                                        onChange={handleCustomPrefixChange}
                                        placeholder="+..."
                                        maxLength={4}
                                        pattern="\+\d{1,3}"
                                        title="Znak + oraz od 1 do 3 cyfr (np. +351)"
                                        aria-label="Własny prefiks kraju"
                                        required
                                    />
                                )}
                                <input
                                    id="auth-phone"
                                    type="tel"
                                    value={phone}
                                    onChange={handlePhoneChange}
                                    placeholder="600 700 800"
                                    autoComplete="tel-national"
                                    maxLength={11}
                                />
                            </div>
                        </div>
                    )}

                    <div className="cart-planning__group">
                        <label>{mode === 'reset' ? 'Nowe hasło *' : 'Hasło *'}</label>
                        <PasswordInput
                            key={`pwd-${mode}`}
                            placeholder={mode === 'login' ? 'Wpisz hasło' : 'Minimum 8 znaków'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                            required
                        />

                        {(mode === 'register' || mode === 'reset') && (
                            <ul
                                style={{
                                    listStyle: 'none',
                                    padding: '0.5rem 0.65rem',
                                    margin: '0.4rem 0 0',
                                    background: 'var(--sand)',
                                    borderRadius: '4px',
                                    fontSize: '0.74rem',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.2rem',
                                }}
                            >
                                {PASSWORD_RULES.map((rule) => {
                                    const passed = rule.test(password);
                                    return (
                                        <li
                                            key={rule.id}
                                            style={{
                                                color: passed ? '#2e7d32' : 'var(--muted)',
                                                fontWeight: passed ? 600 : 400,
                                            }}
                                        >
                                            {passed ? '✓' : '○'} {rule.label}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}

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
                            <PasswordInput
                                placeholder="Wpisz ponownie nowe hasło"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                autoComplete="new-password"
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