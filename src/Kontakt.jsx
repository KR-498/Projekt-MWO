import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { translateDaysLabel } from "./i18n";

export default function Kontakt() {
  const { t } = useTranslation();
  const [openingHours, setOpeningHours] = useState([]);
  const [hoursLoaded, setHoursLoaded] = useState(false);

  useEffect(() => {
    const fetchHours = () => {
      fetch("http://localhost:4000/api/opening-hours")
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => {
          if (Array.isArray(data)) {
            setOpeningHours(data);
          }
        })
        .catch((err) => {
          console.error("Błąd pobierania godzin otwarcia:", err);
        })
        .finally(() => {
          setHoursLoaded(true);
        });
    };

    fetchHours();
    window.addEventListener("opening-hours-updated", fetchHours);
    return () =>
      window.removeEventListener("opening-hours-updated", fetchHours);
  }, []);

  return (
    <main className="main-content">
      <section className="hero-section">
        <div className="hero-content">
          <h1 className="page-title">{t("contact.heroTitle")}</h1>
          <p className="hero-description">{t("contact.heroDesc")}</p>
        </div>
      </section>

      <div className="contact-grid">
        <div className="contact-details">
          <div className="detail-block">
            <h2>{t("contact.locationHeading")}</h2>
            <p>ul. Smakowita 12</p>
            <p>{t("contact.cityCountry")}</p>
          </div>

          <div className="detail-block">
            <h2>{t("contact.hoursHeading")}</h2>
            {!hoursLoaded ? (
              <p>{t("common.loadingOpeningHours")}</p>
            ) : openingHours.length > 0 ? (
              openingHours.map((row) => (
                <p key={row.id}>
                  {translateDaysLabel(row.days_label, t)}:{" "}
                  {row.open_time && row.close_time
                    ? `${String(row.open_time).slice(0, 5)} — ${String(row.close_time).slice(0, 5)}`
                    : t("common.closed")}
                </p>
              ))
            ) : (
              <p>{t("common.noOpeningHours")}</p>
            )}
          </div>

          <div className="detail-block">
            <h2>{t("contact.directHeading")}</h2>
            <p>
              {t("contact.phoneLabel")} <a href="tel:+48123456789">+48 123 456 789</a>
            </p>
            <p>
              {t("contact.emailLabel")}{" "}
              <a href="mailto:kontakt@osteriadelsole.pl">
                kontakt@osteriadelsole.pl
              </a>
            </p>
          </div>
        </div>

        <div className="form-section">
          <h2>{t("contact.formHeading")}</h2>
          <form className="contact-form">
            <div className="form-row">
              <div className="form-group">
                <label>{t("contact.nameLabel")}</label>
                <input type="text" required />
              </div>
              <div className="form-group">
                <label>{t("contact.emailInputLabel")}</label>
                <input type="email" required />
              </div>
            </div>

            <div className="form-row">
              <div className="form-group">
                <label>{t("contact.phoneInputLabel")}</label>
                <input type="tel" />
              </div>
              <div className="form-group">
                <label>{t("contact.topicLabel")}</label>
                <select required defaultValue="">
                  <option value="" disabled>
                    {t("contact.topicPlaceholder")}
                  </option>
                  <option value="rezerwacja">{t("contact.topicReservation")}</option>
                  <option value="wydarzenie">{t("contact.topicEvent")}</option>
                  <option value="opinia">{t("contact.topicFeedback")}</option>
                  <option value="ogolne">{t("contact.topicGeneral")}</option>
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>{t("contact.messageLabel")}</label>
              <textarea rows={5} required />
            </div>

            <button type="submit" className="submit-button">
              {t("contact.submit")}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
