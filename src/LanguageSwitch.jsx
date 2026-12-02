import { useState } from 'react';

function getInitialLanguage() {
  if (typeof document === 'undefined') return 'pl';
  const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
  if (match && decodeURIComponent(match[1]).endsWith('/en')) {
    return 'en';
  }
  return 'pl';
}

function setTranslateCookie(lang) {
  const host = window.location.hostname;
  if (lang === 'en') {
    document.cookie = 'googtrans=/pl/en; path=/';
    if (host && host !== 'localhost') {
      document.cookie = `googtrans=/pl/en; path=/; domain=.${host}`;
    }
  } else {
    document.cookie = 'googtrans=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    if (host) {
      document.cookie = `googtrans=; path=/; domain=${host}; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
      document.cookie = `googtrans=; path=/; domain=.${host}; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    }
  }
}

function applyGoogleTranslate(targetLang) {
  setTranslateCookie(targetLang);

  if (targetLang === 'pl') {
    const frames = document.querySelectorAll(
      'iframe.goog-te-banner-frame, iframe.skiptranslate, body > .skiptranslate iframe'
    );
    for (const frame of frames) {
      try {
        const doc = frame.contentDocument || frame.contentWindow?.document;
        const restoreBtn =
          doc?.querySelector('[id*=".restore"]') ||
          doc?.querySelector('.goog-close-link');
        if (restoreBtn) {
          restoreBtn.click();
          return;
        }
      } catch {
        // Ignorujemy błąd dostępu do ramki
      }
    }

    const combo = document.querySelector('.goog-te-combo');
    if (combo && Array.from(combo.options).some((opt) => opt.value === 'pl')) {
      combo.value = 'pl';
      combo.dispatchEvent(new Event('change'));
      return;
    }

    // Pozwalamy dokończyć animację suwaka przed przywróceniem polskiego DOM
    setTimeout(() => {
      window.location.reload();
    }, 280);
    return;
  }

  const triggerCombo = () => {
    const combo = document.querySelector('.goog-te-combo');
    if (!combo) return false;
    combo.value = 'en';
    combo.dispatchEvent(new Event('change'));
    return true;
  };

  if (!triggerCombo()) {
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (triggerCombo() || attempts >= 20) {
        clearInterval(timer);
        if (attempts >= 20) {
          window.location.reload();
        }
      }
    }, 100);
  }
}

export default function LanguageSwitch() {
  const [lang, setLang] = useState(getInitialLanguage);

  const handleToggle = () => {
    const nextLang = lang === 'pl' ? 'en' : 'pl';
    setLang(nextLang);
    applyGoogleTranslate(nextLang);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`lang-switch notranslate ${lang === 'en' ? 'is-en' : 'is-pl'}`}
      translate="no"
      role="switch"
      aria-checked={lang === 'en'}
      aria-label="Przełącz język strony PL / ENG"
      title={lang === 'pl' ? 'Translate page to English' : 'Przełącz na język polski'}
    >
      <span className="lang-switch__thumb" aria-hidden="true" />
      <span className={`lang-switch__option ${lang === 'pl' ? 'is-active' : ''}`}>
        PL
      </span>
      <span className={`lang-switch__option ${lang === 'en' ? 'is-active' : ''}`}>
        ENG
      </span>
    </button>
  );
}
