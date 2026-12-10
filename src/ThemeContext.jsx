import { createContext, useContext, useState, useEffect, useRef } from 'react';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'sapore_theme';

function getInitialTheme() {
    if (typeof window === 'undefined') return 'light';
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const initial = saved === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', initial);
    return initial;
}

export function ThemeProvider({ children }) {
    const [theme, setTheme] = useState(getInitialTheme);
    const transitionTimerRef = useRef(null);

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', theme);
        window.localStorage.setItem(STORAGE_KEY, theme);
    }, [theme]);

    useEffect(() => {
        return () => {
            if (transitionTimerRef.current) {
                clearTimeout(transitionTimerRef.current);
            }
        };
    }, []);

    const toggleTheme = () => {
        if (typeof document !== 'undefined') {
            document.documentElement.classList.add('theme-transitioning');
            if (transitionTimerRef.current) {
                clearTimeout(transitionTimerRef.current);
            }
            transitionTimerRef.current = setTimeout(() => {
                document.documentElement.classList.remove('theme-transitioning');
            }, 650);
        }

        setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
    };

    return (
        <ThemeContext.Provider
            value={{
                theme,
                isDark: theme === 'dark',
                toggleTheme,
                setTheme,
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