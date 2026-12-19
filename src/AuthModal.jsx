import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import PasswordInput from './PasswordInput';

const PASSWORD_RULES = [
    { id: 'len', labelKey: 'auth.ruleLen', test: (pwd) => pwd.length >= 8 },
    { id: 'upper', labelKey: 'auth.ruleUpper', test: (pwd) => /[A-ZĄĆĘŁŃÓŚŹŻ]/.test(pwd) },
    { id: 'lower', labelKey: 'auth.ruleLower', test: (pwd) => /[a-ząćęłńóśźż]/.test(pwd) },
    { id: 'digit', labelKey: 'auth.ruleDigit', test: (pwd) => /\d/.test(pwd) },
    { id: 'special', labelKey: 'auth.ruleSpecial', test: (pwd) => /[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż\s]/.test(pwd) },
];

export default function AuthModal() {
    const { t } = useTranslation();
    const { isAuthModalOpen, setIsAuthModalOpen, login, register } = useAuth();
    const [mode, setMode] = useState('login'); // 'login' | 'register' | 'reset'
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [phonePrefix, setPhonePrefix] = useState('+48');
    const [customPrefix, setCustomPrefix] = useState('+');
    const [phone, setPhone] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [captchaId, setCaptchaId] = useState('');
    const [captchaImage, setCaptchaImage] = useState('');
    const [captchaCode, setCaptchaCode] = useState('');
    const [captchaLoading, setCaptchaLoading] = useState(false);
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(null);
    const [loading, setLoading] = useState(false);

    const fetchCaptcha = useCallback(async () => {
        setCaptchaLoading(true);
        setCaptchaCode('');
        try {
            const res = await fetch('http://localhost:4000/api/auth/captcha', {
                cache: 'no-store',
            });
            if (!res.ok) {
                throw new Error(t('auth.captchaLoadError'));
            }
            const data = await res.json();
            setCaptchaId(data.captchaId || '');
            setCaptchaImage(data.image || '');
        } catch {
            setCaptchaId('');
            setCaptchaImage('');
            setError(t('auth.captchaLoadError'));
        } finally {
            setCaptchaLoading(false);
        }
    }, [t]);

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
        setCaptchaCode('');
        if (nextMode === 'register') {
            fetchCaptcha();
        }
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
        setCaptchaId('');
        setCaptchaImage('');
        setCaptchaCode('');
        setError(null);
        setSuccess(null);
        setIsAuthModalOpen(false);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError(null);
        setSuccess(null);

        if (mode === 'register' || mode === 'reset') {
            const failedRule = PASSWORD_RULES.find((rule) => !rule.test(password));
            if (failedRule) {
                setError(t('auth.errPasswordRule', { rule: t(failedRule.labelKey).toLowerCase() }));
                return;
            }
        }

        if (mode === 'reset' && password !== confirmPassword) {
            setError(t('auth.errPasswordsMismatch'));
            return;
        }

        let fullPhone = '';
        if (mode === 'register' && phone.trim().length > 0) {
            const digitsOnly = phone.replace(/\D/g, '');
            if (digitsOnly.length !== 9) {
                setError(t('auth.errPhoneDigits'));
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

        const cleanCaptcha = captchaCode.trim().toUpperCase();
        if (mode === 'register') {
            if (!captchaId || cleanCaptcha.length !== 6) {
                setError(t('auth.errCaptchaLength'));
                return;
            }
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
                await register(name, email, fullPhone, password, captchaId, cleanCaptcha);
                setName('');
                setEmail('');
                setPhonePrefix('+48');
                setCustomPrefix('+');
                setPhone('');
                setPassword('');
                setCaptchaId('');
                setCaptchaImage('');
                setCaptchaCode('');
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
                    throw new Error(data.error || t('auth.errResetFailed'));
                }

                setMode('login');
                setPassword('');
                setConfirmPassword('');
                setSuccess(t('auth.successReset'));
            }
        } catch (err) {
            setError(err.message);
            if (mode === 'register') {
                fetchCaptcha();
            }
        } finally {
            setLoading(false);
        }
    };

    const headingText =
        mode === 'login'
            ? t('auth.headingLogin')
            : mode === 'register'
                ? t('auth.headingRegister')
                : t('auth.headingReset');

    const submitButtonText = loading
        ? t('common.processing')
        : mode === 'login'
            ? t('auth.submitLogin')
            : mode === 'register'
                ? t('auth.submitRegister')
                : t('auth.submitReset');

    return (
        <div className="cart-overlay" onClick={handleClose}>
            <div
                className="auth-modal"
                onClick={(e) => e.stopPropagation()}
                style={{
                    background: 'var(--cream)',
                    width: '100%',
                    maxWidth: '440px',
                    maxHeight: '92vh',
                    overflowY: 'auto',
                    margin: 'auto',
                    padding: '2rem',
                    borderRadius: '8px',
                    border: '1px solid var(--line)',
                    boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
                    position: 'relative',
                }}
            >
                <button
                    type="button"
                    onClick={handleClose}
                    aria-label={t('common.close')}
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
                            {t('auth.tabLogin')}
                        </button>
                        <button
                            type="button"
                            className={`toggle-btn ${mode === 'register' ? 'active' : ''}`}
                            onClick={() => switchMode('register')}
                        >
                            {t('auth.tabRegister')}
                        </button>
                    </div>
                )}

                <form onSubmit={handleSubmit}>
                    {mode === 'register' && (
                        <div className="cart-planning__group">
                            <label>{t('auth.nameLabel')}</label>
                            <input
                                type="text"
                                placeholder={t('auth.namePlaceholder')}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                required
                            />
                        </div>
                    )}

                    <div className="cart-planning__group">
                        <label>{t('auth.emailLabel')}</label>
                        <input
                            type="email"
                            placeholder={t('auth.emailPlaceholder')}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>

                    {mode === 'register' && (
                        <div className="cart-planning__group">
                            <label htmlFor="auth-phone">{t('auth.phoneLabel')}</label>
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
                                    aria-label={t('common.countryCode')}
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
                                    <option value="other">{t('common.other')}</option>
                                </select>
                                {phonePrefix === 'other' && (
                                    <input
                                        type="text"
                                        value={customPrefix}
                                        onChange={handleCustomPrefixChange}
                                        placeholder="+..."
                                        maxLength={4}
                                        pattern="\+\d{1,3}"
                                        title={t('common.prefixTitle')}
                                        aria-label={t('common.customCountryPrefix')}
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
                        <label>{mode === 'reset' ? t('auth.newPasswordLabel') : t('auth.passwordLabel')}</label>
                        <PasswordInput
                            key={`pwd-${mode}`}
                            placeholder={mode === 'login' ? t('auth.passwordPlaceholderLogin') : t('auth.passwordPlaceholderNew')}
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
                                                color: passed ? 'var(--success-text)' : 'var(--muted)',
                                                fontWeight: passed ? 600 : 400,
                                            }}
                                        >
                                            {passed ? '✓' : '○'} {t(rule.labelKey)}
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
                                    {t('auth.forgotPassword')}
                                </button>
                            </div>
                        )}
                    </div>

                    {mode === 'register' && (
                        <div className="cart-planning__group auth-captcha">
                            <label htmlFor="auth-captcha-input">{t('auth.captchaLabel')}</label>
                            <div className="auth-captcha__preview-row">
                                <div className="auth-captcha__image-box">
                                    {captchaLoading ? (
                                        <span className="auth-captcha__loading">
                                            {t('auth.captchaLoading')}
                                        </span>
                                    ) : captchaImage ? (
                                        <img
                                            src={captchaImage}
                                            alt={t('auth.captchaAlt')}
                                            className="auth-captcha__img"
                                        />
                                    ) : (
                                        <span className="auth-captcha__loading">
                                            —
                                        </span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    className="auth-captcha__refresh-btn"
                                    onClick={fetchCaptcha}
                                    disabled={captchaLoading}
                                    title={t('auth.captchaRefresh')}
                                    aria-label={t('auth.captchaRefresh')}
                                >
                                    <svg
                                        viewBox="0 0 24 24"
                                        width="18"
                                        height="18"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                    >
                                        <polyline points="23 4 23 10 17 10" />
                                        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                                    </svg>
                                </button>
                            </div>
                            <input
                                id="auth-captcha-input"
                                type="text"
                                className="auth-captcha__input"
                                placeholder={t('auth.captchaPlaceholder')}
                                value={captchaCode}
                                onChange={(e) =>
                                    setCaptchaCode(
                                        e.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase()
                                    )
                                }
                                maxLength={6}
                                autoComplete="off"
                                spellCheck={false}
                                required
                            />
                        </div>
                    )}

                    {mode === 'reset' && (
                        <div className="cart-planning__group">
                            <label>{t('auth.confirmPasswordLabel')}</label>
                            <PasswordInput
                                placeholder={t('auth.confirmPasswordPlaceholder')}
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
                                {t('auth.backToLogin')}
                            </button>
                        </div>
                    )}
                </form>
            </div>
        </div>
    );
}
