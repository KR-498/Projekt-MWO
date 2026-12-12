import { useTranslation } from 'react-i18next';
import { useTheme } from './ThemeContext';

const SUN_RAY_ANGLES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

export default function ThemeSwitch() {
    const { t } = useTranslation();
    const { isDark, toggleTheme } = useTheme();

    return (
        <label
            className={`theme-toggle ${isDark ? 'is-dark' : 'is-light'}`}
            title={isDark ? t('switches.switchToLight') : t('switches.switchToDark')}
        >
            <input
                type="checkbox"
                className="theme-toggle__input"
                checked={!isDark}
                onChange={toggleTheme}
                aria-label={isDark ? t('switches.enableLight') : t('switches.enableDark')}
            />
            <span className="theme-toggle__track" aria-hidden="true">
        <span className="theme-toggle__stars">
          <span className="theme-toggle__star theme-toggle__star--1" />
          <span className="theme-toggle__star theme-toggle__star--2" />
          <span className="theme-toggle__star theme-toggle__star--3" />
        </span>

        <span className="theme-toggle__orb">
          {/* Księżyc z kraterami (tryb ciemny) */}
            <span className="theme-toggle__moon">
            <span className="theme-toggle__crater theme-toggle__crater--1" />
            <span className="theme-toggle__crater theme-toggle__crater--2" />
            <span className="theme-toggle__crater theme-toggle__crater--3" />
          </span>

            {/* Pełne słońce z promieniami (tryb jasny) */}
            <svg
                className="theme-toggle__sun"
                viewBox="0 0 36 36"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
            >
            <defs>
              <radialGradient id="saporeSunCore" cx="38%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#FFF59D" />
                <stop offset="55%" stopColor="#FFD54F" />
                <stop offset="100%" stopColor="#F59E0B" />
              </radialGradient>
              <linearGradient id="saporeSunRay" x1="18" y1="1" x2="18" y2="7" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFE082" />
                <stop offset="100%" stopColor="#F59E0B" />
              </linearGradient>
            </defs>

            <g>
              {SUN_RAY_ANGLES.map((angle) => (
                  <polygon
                      key={angle}
                      points="18,1.2 16.15,6.8 19.85,6.8"
                      fill="url(#saporeSunRay)"
                      stroke="#D97706"
                      strokeWidth="0.45"
                      strokeLinejoin="round"
                      transform={`rotate(${angle} 18 18)`}
                  />
              ))}
            </g>

            <circle
                cx="18"
                cy="18"
                r="11"
                fill="url(#saporeSunCore)"
                stroke="#E08E16"
                strokeWidth="0.7"
            />
          </svg>
        </span>
      </span>
        </label>
    );
}