import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { translateDaysLabel } from './i18n';
import './assets/fontello/css/fontello.css';
import './About.css';

export default function About() {
  const { t } = useTranslation();
  const [openingHours, setOpeningHours] = useState([]);
  const [hoursLoaded, setHoursLoaded] = useState(false);

  useEffect(() => {
    const fetchHours = () => {
      fetch('http://localhost:4000/api/opening-hours')
          .then((res) => (res.ok ? res.json() : []))
          .then((data) => {
            if (Array.isArray(data)) {
              setOpeningHours(data);
            }
          })
          .catch((err) => {
            console.error('Błąd pobierania godzin otwarcia:', err);
          })
          .finally(() => {
            setHoursLoaded(true);
          });
    };

    fetchHours();
    window.addEventListener('opening-hours-updated', fetchHours);
    return () => window.removeEventListener('opening-hours-updated', fetchHours);
  }, []);

  return (
      <>
        <main className="section">
          <div className="container container--narrow">
            <header className="center about-header">
              <p className="eyebrow">{t('about.headerEyebrow')}</p>
              <h2>{t('about.headerTitle')}</h2>
              <p className="about-lead">{t('about.headerLead')}</p>
            </header>

            <section className="about-section">
              <p className="eyebrow">{t('about.historyEyebrow')}</p>
              <h2>{t('about.historyTitle')}</h2>
              <article className="about-article">
                <p>
                  <strong>{t('about.historyP1Strong')}</strong>
                  {t('about.historyP1Rest')}
                </p>
                <p>{t('about.historyP2')}</p>
              </article>
            </section>

            <section className="about-section">
              <p className="eyebrow">{t('about.philosophyEyebrow')}</p>
              <h2>{t('about.philosophyTitle')}</h2>

              <blockquote className="about-quote">
                <p>{t('about.quoteText')}</p>
                <footer>
                  <cite>{t('about.quoteAuthor')}</cite>
                </footer>
              </blockquote>

              <h3 className="about-subheading">{t('about.valuesHeading')}</h3>
              <ul className="about-values">
                <li>
                  <strong>{t('about.val1Title')}</strong>
                  <span>{t('about.val1Desc')}</span>
                </li>
                <li>
                  <strong>{t('about.val2Title')}</strong>
                  <span>{t('about.val2Desc')}</span>
                </li>
                <li>
                  <strong>{t('about.val3Title')}</strong>
                  <span>{t('about.val3Desc')}</span>
                </li>
              </ul>
            </section>

            <section className="about-section--compact">
              <p className="eyebrow">{t('about.teamEyebrow')}</p>
              <h2>{t('about.teamTitle')}</h2>
              <article className="about-article">
                <p>
                  {t('about.teamP1Before')}
                  <strong>{t('about.teamP1Chef')}</strong>
                  {t('about.teamP1After')}
                </p>
                <p>{t('about.teamP2')}</p>
              </article>
            </section>
          </div>
        </main>

        <footer className="find">
          <div className="find__img" role="img" style={{ backgroundImage: "url('res/about-footer.avif')" }}></div>
          <div className="find__text">
            <p className="eyebrow eyebrow--gold">{t('about.findEyebrow')}</p>
            <h2>{t('about.findTitle')}</h2>
            <div className="find__info">
              <div>
                <h3>{t('about.addressHeading')}</h3>
                <address className="about-address">
                  418 SE Division Street<br />
                  Portland, Oregon 97202
                </address>
              </div>
              <div>
                <h3>{t('about.hoursHeading')}</h3>
                {!hoursLoaded ? (
                    <p>{t('common.loadingOpeningHours')}</p>
                ) : openingHours.length > 0 ? (
                    <p>
                      {openingHours.map((row, index) => (
                          <span key={row.id ?? index}>
                      {index > 0 && <br />}
                            {translateDaysLabel(row.days_label, t)}{' '}
                            {row.open_time && row.close_time
                                ? `${String(row.open_time).slice(0, 5)}–${String(row.close_time).slice(0, 5)}`
                                : t('common.closed')}
                    </span>
                      ))}
                    </p>
                ) : (
                    <p>{t('common.noOpeningHours')}</p>
                )}
              </div>
              <div>
                <h3>{t('about.contactHeading')}</h3>
                <p>
                  {t('about.phoneLabel')} <a href="tel:+15035550182">(503) 555-0182</a><br />
                  {t('about.emailLabel')} <a href="mailto:ciao@osteria.example">ciao@osteria.example</a>
                </p>
              </div>
              <div>
                <h3>{t('about.socialHeading')}</h3>
                <ul className="social about-social">
                  <li>
                    <a href="#" aria-label="Instagram">
                      <i className="icon-instagram"></i>
                    </a>
                  </li>
                  <li>
                    <a href="#" aria-label="Facebook">
                      <i className="icon-facebook"></i>
                    </a>
                  </li>
                </ul>
              </div>
            </div>
            <p className="copy">{t('about.copyright')}</p>
          </div>
        </footer>
      </>
  );
}
