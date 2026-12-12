import { useTranslation } from 'react-i18next';

export default function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'pl';

  const handleToggle = () => {
    const nextLang = lang === 'pl' ? 'en' : 'pl';
    i18n.changeLanguage(nextLang);
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`lang-switch ${lang === 'en' ? 'is-en' : 'is-pl'}`}
      role="switch"
      aria-checked={lang === 'en'}
      aria-label={t('switches.langAria')}
      title={lang === 'pl' ? t('switches.langToEn') : t('switches.langToPl')}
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
