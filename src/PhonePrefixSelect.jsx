import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

const PREFIX_OPTIONS = [
  { value: '+48', code: 'PL' },
  { value: '+49', code: 'DE' },
  { value: '+44', code: 'UK' },
  { value: '+39', code: 'IT' },
  { value: '+380', code: 'UA' },
  { value: '+420', code: 'CZ' },
  { value: '+421', code: 'SK' },
  { value: '+33', code: 'FR' },
  { value: '+34', code: 'ES' },
  { value: '+1', code: 'US' },
];

function FlagIcon({ code }) {
  switch (code) {
    case 'PL':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="8" fill="#ffffff" />
          <rect y="8" width="24" height="8" fill="#dc143c" />
        </svg>
      );
    case 'DE':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="5.34" fill="#000000" />
          <rect y="5.33" width="24" height="5.34" fill="#dd0000" />
          <rect y="10.66" width="24" height="5.34" fill="#ffce00" />
        </svg>
      );
    case 'UK':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="16" fill="#012169" />
          <path d="M0 0 L24 16 M24 0 L0 16" stroke="#ffffff" strokeWidth="3.2" />
          <path d="M0 0 L24 16 M24 0 L0 16" stroke="#c8102e" strokeWidth="1.6" />
          <path d="M12 0 V16 M0 8 H24" stroke="#ffffff" strokeWidth="5.2" />
          <path d="M12 0 V16 M0 8 H24" stroke="#c8102e" strokeWidth="3" />
        </svg>
      );
    case 'IT':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="8" height="16" fill="#009246" />
          <rect x="8" width="8" height="16" fill="#ffffff" />
          <rect x="16" width="8" height="16" fill="#ce2b37" />
        </svg>
      );
    case 'UA':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="8" fill="#0057b7" />
          <rect y="8" width="24" height="8" fill="#ffd700" />
        </svg>
      );
    case 'CZ':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="8" fill="#ffffff" />
          <rect y="8" width="24" height="8" fill="#d7141a" />
          <polygon points="0,0 12,8 0,16" fill="#11457e" />
        </svg>
      );
    case 'SK':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="5.34" fill="#ffffff" />
          <rect y="5.33" width="24" height="5.34" fill="#0b4ea2" />
          <rect y="10.66" width="24" height="5.34" fill="#ee1c25" />
          <path
            d="M5.5 4.2 h4.2 v4.3 c0 1.8 -2.1 2.9 -2.1 2.9 s-2.1 -1.1 -2.1 -2.9 z"
            fill="#ee1c25"
            stroke="#ffffff"
            strokeWidth="0.65"
          />
        </svg>
      );
    case 'FR':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="8" height="16" fill="#002395" />
          <rect x="8" width="8" height="16" fill="#ffffff" />
          <rect x="16" width="8" height="16" fill="#ed2939" />
        </svg>
      );
    case 'ES':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="4" fill="#aa151b" />
          <rect y="4" width="24" height="8" fill="#f1bf00" />
          <rect y="12" width="24" height="4" fill="#aa151b" />
        </svg>
      );
    case 'US':
      return (
        <svg className="flag-svg" viewBox="0 0 24 16" aria-hidden="true">
          <rect width="24" height="16" fill="#b22234" />
          <path
            d="M0 2.46H24 M0 4.92H24 M0 7.38H24 M0 9.85H24 M0 12.31H24 M0 14.77H24"
            stroke="#ffffff"
            strokeWidth="1.23"
          />
          <rect width="10.5" height="8.6" fill="#3c3b6e" />
        </svg>
      );
    default:
      return (
        <svg
          className="flag-svg flag-svg--globe"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18" />
        </svg>
      );
  }
}

export default function PhonePrefixSelect({
  id,
  name,
  value,
  onChange,
  variant = 'underline',
  showCountryCode = false,
}) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const selectedOption = PREFIX_OPTIONS.find((opt) => opt.value === value);

  const handleSelect = (newVal) => {
    onChange(newVal);
    setIsOpen(false);
  };

  return (
    <div
      ref={rootRef}
      className={`prefix-select prefix-select--${variant} ${isOpen ? 'is-open' : ''}`}
    >
      {name && <input type="hidden" name={name} value={value} />}

      <button
        type="button"
        id={id}
        className="prefix-select__trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={t('common.countryCode')}
      >
        {selectedOption ? (
          <span className="prefix-select__item">
            <FlagIcon code={selectedOption.code} />
            <span>
              {selectedOption.value}
              {showCountryCode ? ` (${selectedOption.code})` : ''}
            </span>
          </span>
        ) : (
          <span className="prefix-select__item">
            <FlagIcon code="other" />
            <span>{t('common.other')}</span>
          </span>
        )}
        <span className="prefix-select__chevron" aria-hidden="true">
          ▾
        </span>
      </button>

      {isOpen && (
        <ul className="prefix-select__menu" role="listbox" aria-label={t('common.countryCode')}>
          {PREFIX_OPTIONS.map((opt) => (
            <li key={opt.value} role="option" aria-selected={value === opt.value}>
              <button
                type="button"
                className={`prefix-select__option ${value === opt.value ? 'is-selected' : ''}`}
                onClick={() => handleSelect(opt.value)}
              >
                <FlagIcon code={opt.code} />
                <span>
                  {opt.value}
                  {showCountryCode ? ` (${opt.code})` : ''}
                </span>
              </button>
            </li>
          ))}
          <li role="option" aria-selected={value === 'other'}>
            <button
              type="button"
              className={`prefix-select__option ${value === 'other' ? 'is-selected' : ''}`}
              onClick={() => handleSelect('other')}
            >
              <FlagIcon code="other" />
              <span>{t('common.other')}</span>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
