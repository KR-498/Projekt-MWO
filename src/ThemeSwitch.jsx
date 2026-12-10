import { useTheme } from './ThemeContext';

export default function ThemeSwitch() {
    const { isDark, toggleTheme } = useTheme();

    return (
        <label
            className={`theme-toggle notranslate ${isDark ? 'is-dark' : 'is-light'}`}
            translate="no"
            title={isDark ? 'Przełącz na tryb jasny' : 'Przełącz na tryb ciemny'}
        >
            <input
                type="checkbox"
                className="theme-toggle__input"
                checked={!isDark}
                onChange={toggleTheme}
                aria-label={isDark ? 'Włącz tryb jasny' : 'Włącz tryb ciemny'}
            />
            <span className="theme-toggle__track" aria-hidden="true">
        <span className="theme-toggle__stars">
          <span className="theme-toggle__star theme-toggle__star--1" />
          <span className="theme-toggle__star theme-toggle__star--2" />
          <span className="theme-toggle__star theme-toggle__star--3" />
        </span>
        <span className="theme-toggle__orb">
          <span className="theme-toggle__crater theme-toggle__crater--1" />
          <span className="theme-toggle__crater theme-toggle__crater--2" />
          <span className="theme-toggle__crater theme-toggle__crater--3" />
        </span>
      </span>
        </label>
    );
}