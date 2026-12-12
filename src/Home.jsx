import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Navbar from "./Navbar";

export default function Home() {
  const { t } = useTranslation();

  return (
    <header className="hero">
      <div className="shell hero-content">
        <Navbar />

        <p className="eyebrow eyebrow--light" style={{ marginTop: "40px" }}>
          {t("home.eyebrow")}
        </p>
        <h1>
          {t("home.titlePart1")} <em>{t("home.titleEmphasis")}</em>
        </h1>
        <p className="hero-copy">{t("home.copy")}</p>

        {/* KAFLE NAWIGACYJNE */}
        <div className="hero-actions">
          <Link to="/menu" className="hero-action menu-action">
            <span>
              <small>{t("home.specialsSmall")}</small>
              {t("home.openMenu")}
            </span>
            <svg viewBox="0 0 24 24">
              <path
                d="M5 12h14M12 5l7 7-7 7"
                stroke="currentColor"
                strokeWidth="1.3"
                fill="none"
              />
            </svg>
          </Link>

          <Link to="/reservation" className="hero-action reserve-action">
            <span>
              <small>{t("home.dineInSmall")}</small>
              {t("home.bookTable")}
            </span>
            <svg viewBox="0 0 24 24">
              <path
                d="M5 12h14M12 5l7 7-7 7"
                stroke="currentColor"
                strokeWidth="1.3"
                fill="none"
              />
            </svg>
          </Link>
        </div>
      </div>

      <div className="shell hero-foot">
        <span></span>
      </div>
    </header>
  );
}
