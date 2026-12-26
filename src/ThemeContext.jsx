import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'sapore_theme';
const OVERRIDE_DATE_KEY = 'sapore_theme_override_date';
const TOAST_SHOWN_DATE_KEY = 'sapore_auto_dark_toast_date';
const DARK_START_HOUR = 19;
const DARK_END_HOUR = 6;

function getTodayKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function getCurrentHour() {
    if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const mock = params.get('mockHour');
        if (mock !== null) {
            const parsed = Number(mock);
            if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 23) {
                return parsed;
            }
        }
    }
    return new Date().getHours();
}

function isEveningHours(hour = getCurrentHour()) {
    return hour >= DARK_START_HOUR || hour < DARK_END_HOUR;
}

function getInitialTheme() {
    if (typeof window === 'undefined') return 'light';
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const overrideDate = window.localStorage.getItem(OVERRIDE_DATE_KEY);
    const today = getTodayKey();

    let initial = saved === 'dark' ? 'dark' : 'light';
    if (isEveningHours() && overrideDate !== today) {
        initial = 'dark';
    }

    document.documentElement.setAttribute('data-theme', initial);
    return initial;
}

export function ThemeProvider({ children }) {
    const [theme, setTheme] = useState(getInitialTheme);
    const [autoDarkToast, setAutoDarkToast] = useState(false);
    const transitionTimerRef = useRef(null);

    const triggerThemeTransition = useCallback(() => {
        if (typeof document === 'undefined') return;
        document.documentElement.classList.add('theme-transitioning');
        if (transitionTimerRef.current) {
            clearTimeout(transitionTimerRef.current);
        }
        transitionTimerRef.current = setTimeout(() => {
            document.documentElement.classList.remove('theme-transitioning');
        }, 650);
    }, []);

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', theme);
        window.localStorage.setItem(STORAGE_KEY, theme);
    }, [theme]);

    useEffect(() => {
        const checkAutoDark = () => {
            if (typeof window === 'undefined') return;
            const today = getTodayKey();
            const overrideDate = window.localStorage.getItem(OVERRIDE_DATE_KEY);
            const toastShownDate = window.localStorage.getItem(TOAST_SHOWN_DATE_KEY);

            if (isEveningHours() && overrideDate !== today) {
                setTheme((prev) => {
                    if (prev !== 'dark') {
                        triggerThemeTransition();
                        return 'dark';
                    }
                    return prev;
                });

                if (toastShownDate !== today) {
                    setAutoDarkToast(true);
                    window.localStorage.setItem(TOAST_SHOWN_DATE_KEY, today);
                }
            }
        };

        checkAutoDark();
        const intervalId = setInterval(checkAutoDark, 30000);
        return () => clearInterval(intervalId);
    }, [triggerThemeTransition]);

    useEffect(() => {
        return () => {
            if (transitionTimerRef.current) {
                clearTimeout(transitionTimerRef.current);
            }
        };
    }, []);

    const toggleTheme = useCallback(() => {
        triggerThemeTransition();
        setTheme((prev) => {
            const next = prev === 'dark' ? 'light' : 'dark';
            if (typeof window !== 'undefined' && isEveningHours()) {
                if (next === 'light') {
                    window.localStorage.setItem(OVERRIDE_DATE_KEY, getTodayKey());
                    setAutoDarkToast(false);
                } else {
                    window.localStorage.removeItem(OVERRIDE_DATE_KEY);
                }
            }
            return next;
        });
    }, [triggerThemeTransition]);

    const revertToLight = useCallback(() => {
        triggerThemeTransition();
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(OVERRIDE_DATE_KEY, getTodayKey());
        }
        setTheme('light');
        setAutoDarkToast(false);
    }, [triggerThemeTransition]);

    const dismissAutoDarkToast = useCallback(() => {
        setAutoDarkToast(false);
    }, []);

    return (
        <ThemeContext.Provider
            value={{
                theme,
                isDark: theme === 'dark',
                toggleTheme,
                setTheme,
                autoDarkToast,
                dismissAutoDarkToast,
                revertToLight,
            }}
        >
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const ctx = useContext(ThemeContext);
    if (!ctx) {
        throw new Error('useTheme musi być używane wewnątrz ThemeProvider');
    }
    return ctx;
}