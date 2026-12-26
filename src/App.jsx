import { BrowserRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { CartProvider } from './CartContext';
import { AuthProvider } from './AuthContext';
import { ThemeProvider, useTheme } from './ThemeContext';
import AuthModal from './AuthModal';
import AdminSettingsModal from './AdminSettingsModal';
import LanguageSwitch from './LanguageSwitch';
import ThemeSwitch from './ThemeSwitch';

import Navbar from './Navbar';
import Home from './Home';
import Menu from './Menu';
import About from './About';
import Reservation from './Reservation';
import Kontakt from './Kontakt';
import Ranking from './Ranking';

function AutoDarkToast() {
    const navigate = useNavigate();
    const { autoDarkToast, dismissAutoDarkToast, revertToLight } = useTheme();

    if (!autoDarkToast) return null;

    const handleGoToReservation = () => {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        const todayDate = `${y}-${m}-${d}`;

        dismissAutoDarkToast();
        navigate('/reservation', {
            state: {
                suggestedDate: todayDate,
                suggestedTime: '19:30',
            },
        });
    };

    return (
        <div
            className="auth-toast auth-toast--info auto-dark-toast"
            role="status"
            aria-live="polite"
        >
            <span className="auth-toast__icon" aria-hidden="true">
                ☾
            </span>
            <div className="auto-dark-toast__body">
                <p className="auth-toast__text">
                    Po godzinie 19:00 automatycznie włączyliśmy tryb ciemny, aby
                    wygodniej przeglądało się stronę wieczorem. W każdej chwili możesz
                    wrócić do jasnego motywu — może też zarezerwujesz stolik na wieczór?
                </p>
                <div className="auto-dark-toast__actions">
                    <button
                        type="button"
                        className="auto-dark-toast__btn auto-dark-toast__btn--primary"
                        onClick={handleGoToReservation}
                    >
                        Zarezerwuj stolik
                    </button>
                    <button
                        type="button"
                        className="auto-dark-toast__btn auto-dark-toast__btn--ghost"
                        onClick={revertToLight}
                    >
                        Wróć do jasnego
                    </button>
                </div>
            </div>
            <button
                type="button"
                className="auth-toast__close"
                onClick={dismissAutoDarkToast}
                aria-label="Zamknij powiadomienie"
            >
                ×
            </button>
        </div>
    );
}

function AppContent() {
    const location = useLocation();

    useEffect(() => {
        if (location.pathname !== '/') {
            document.body.classList.add('subpage');
        } else {
            document.body.classList.remove('subpage');
        }
    }, [location]);

    return (
        <>
            <div className="floating-switches">
                <ThemeSwitch />
                <LanguageSwitch />
            </div>

            {location.pathname !== '/' && (
                <div className="shell" style={{ marginTop: '20px' }}>
                    <Navbar />
                </div>
            )}

            <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/menu" element={<Menu />} />
                <Route path="/about" element={<About />} />
                <Route path="/reservation" element={<Reservation />} />
                <Route path="/kontakt" element={<Kontakt />} />
                <Route path="/ranking" element={<Ranking />} />
            </Routes>

            <AuthModal />
            <AdminSettingsModal />
            <AutoDarkToast />
        </>
    );
}

export default function App() {
    return (
        <ThemeProvider>
            <AuthProvider>
                <CartProvider>
                    <BrowserRouter>
                        <AppContent />
                    </BrowserRouter>
                </CartProvider>
            </AuthProvider>
        </ThemeProvider>
    );
}