import { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getOpeningHoursForDate } from "./openingHoursUtils";
import PhonePrefixSelect from "./PhonePrefixSelect";
import { downloadReservationPdf } from "./reservationPdf";

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isDateTimeInPast(dateStr, timeStr) {
  const [year, month, day] = String(dateStr).split("-").map(Number);
  const [hours, minutes] = String(timeStr || "00:00")
      .split(":")
      .map(Number);
  const target = new Date(year, month - 1, day, hours || 0, minutes || 0, 0);
  return target < new Date();
}

function timeToMinutes(timeStr) {
  const [hours, minutes] = String(timeStr).split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

export default function Reservation() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const [selectedDate, setSelectedDate] = useState(
      location.state?.suggestedDate || "",
  );
  const [selectedTime, setSelectedTime] = useState(
      location.state?.suggestedTime || "",
  );
  const [phonePrefix, setPhonePrefix] = useState("+48");
  const [customPrefix, setCustomPrefix] = useState("+");
  const [phone, setPhone] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [assignedTable, setAssignedTable] = useState(null);
  const [confirmedEmail, setConfirmedEmail] = useState("");
  const [lastReservation, setLastReservation] = useState(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [openingHoursRows, setOpeningHoursRows] = useState([]);
  const [hoursLoaded, setHoursLoaded] = useState(false);

  useEffect(() => {
    if (location.state?.suggestedDate) {
      setSelectedDate(location.state.suggestedDate);
    }
    if (location.state?.suggestedTime) {
      setSelectedTime(location.state.suggestedTime);
    }
  }, [location.state]);

  useEffect(() => {
    const fetchHours = () => {
      fetch("http://localhost:4000/api/opening-hours")
          .then((res) => (res.ok ? res.json() : []))
          .then((data) => {
            if (Array.isArray(data)) {
              setOpeningHoursRows(data);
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

  const todayStr = getTodayDateString();
  const openingHours = getOpeningHoursForDate(
      selectedDate,
      openingHoursRows,
      hoursLoaded,
  );

  const handleDateChange = (e) => {
    const newDate = e.target.value;
    setSelectedDate(newDate);

    if (newDate && newDate < getTodayDateString()) {
      setError(t("reservation.errPastDate"));
      return;
    }

    const hours = getOpeningHoursForDate(
        newDate,
        openingHoursRows,
        hoursLoaded,
    );
    if (hours.closed) {
      setError(t("reservation.errClosedDayChooseOther"));
    } else {
      setError(null);
    }
  };

  const handleCustomPrefixChange = (e) => {
    const raw = e.target.value;
    const digits = raw.replace(/\D/g, "").slice(0, 3);
    if (digits.length > 0) {
      setCustomPrefix(`+${digits}`);
    } else if (raw.startsWith("+")) {
      setCustomPrefix("+");
    } else {
      setCustomPrefix("");
    }
  };

  const handlePhoneChange = (e) => {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 9);
    const formatted = digits.match(/.{1,3}/g)?.join(" ") || "";
    setPhone(formatted);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setIsSubmitted(false);
    setAssignedTable(null);
    setConfirmedEmail("");
    setLastReservation(null);

    const form = e.currentTarget;
    const formData = new FormData(form);
    const dateVal = formData.get("date");
    const timeVal = formData.get("time");

    if (dateVal < getTodayDateString() || isDateTimeInPast(dateVal, timeVal)) {
      setError(t("reservation.errPastDateTime"));
      return;
    }

    if (hoursLoaded) {
      const hours = getOpeningHoursForDate(
          dateVal,
          openingHoursRows,
          hoursLoaded,
      );
      if (hours.closed) {
        setError(t("reservation.errClosedDay"));
        return;
      }

      const reqMinutes = timeToMinutes(timeVal);
      if (
          reqMinutes < timeToMinutes(hours.open) ||
          reqMinutes > timeToMinutes(hours.close)
      ) {
        setError(
            t("reservation.errOutsideHours", {
              open: hours.open,
              close: hours.close,
            }),
        );
        return;
      }
    }

    setIsSubmitting(true);

    const activePrefix =
        phonePrefix === "other"
            ? customPrefix.trim().startsWith("+")
                ? customPrefix.trim()
                : `+${customPrefix.trim()}`
            : phonePrefix;
    const rawPhone = String(formData.get("phone") || "").trim();
    const fullPhone = rawPhone.startsWith("+")
        ? rawPhone
        : `${activePrefix} ${rawPhone}`;

    const payload = {
      name: formData.get("name"),
      email: formData.get("email"),
      phone: fullPhone,
      reservation_date: dateVal,
      reservation_time: timeVal,
      guests: Number(formData.get("guests")),
    };

    try {
      const response = await fetch("http://localhost:4000/api/reservations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || t("reservation.errSaveFailed"));
      }

      const tableNum = data.reservation?.table_number ?? null;
      const emailConfirmed =
          data.reservation?.email || String(payload.email || "");

      setAssignedTable(tableNum);
      setConfirmedEmail(emailConfirmed);
      setLastReservation({
        id: data.reservation?.id ?? null,
        name: String(payload.name || data.reservation?.name || "").trim(),
        email: String(emailConfirmed).trim(),
        phone: String(payload.phone || data.reservation?.phone || "").trim(),
        date: String(dateVal),
        time: String(timeVal || "").slice(0, 5),
        guests: Number(payload.guests) || 1,
        tableNumber: tableNum,
        createdAt: new Date().toISOString(),
      });
      setIsSubmitted(true);
      form.reset();
      setSelectedDate("");
      setSelectedTime("");
      setPhonePrefix("+48");
      setCustomPrefix("+");
      setPhone("");
    } catch (err) {
      setError(err.message || t("common.serverError"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!lastReservation || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await downloadReservationPdf(
          lastReservation,
          t,
          i18n.language === "en" ? "en" : "pl",
      );
    } catch (err) {
      console.error("Błąd generowania PDF:", err);
      setError(t("reservation.pdfError"));
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
      <main>
        <section className="section reservation" id="rezerwacja">
          <div className="container reservation__grid">
            <div className="reservation__intro">
              <p className="eyebrow">{t("reservation.eyebrow")}</p>
              <h2>{t("reservation.title")}</h2>
              <p>{t("reservation.barNote")}</p>
              <p className="questions">
                {t("reservation.questions")}{" "}
                <a href="tel:+15035550182">(503) 555-0182</a>
              </p>
            </div>

            <form className="form" id="reservation-form" onSubmit={handleSubmit}>
              <div className="field">
                <label htmlFor="name">{t("reservation.nameLabel")}</label>
                <input
                    type="text"
                    id="name"
                    name="name"
                    placeholder={t("reservation.namePlaceholder")}
                    autoComplete="name"
                    minLength={3}
                    required
                />
              </div>

              <div className="field">
                <label htmlFor="email">{t("reservation.emailLabel")}</label>
                <input
                    type="email"
                    id="email"
                    name="email"
                    placeholder={t("reservation.emailPlaceholder")}
                    autoComplete="email"
                    required
                />
              </div>

              <div className="field">
                <label htmlFor="phone">{t("reservation.phoneLabel")}</label>
                <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                          phonePrefix === "other" ? "130px 90px 1fr" : "130px 1fr",
                      gap: "1rem",
                      alignItems: "end",
                    }}
                >
                  <PhonePrefixSelect
                      id="phone-prefix"
                      name="phone_prefix"
                      value={phonePrefix}
                      onChange={setPhonePrefix}
                      variant="underline"
                      showCountryCode
                  />
                  {phonePrefix === "other" && (
                      <input
                          type="text"
                          name="custom_prefix"
                          value={customPrefix}
                          onChange={handleCustomPrefixChange}
                          placeholder="+..."
                          maxLength={4}
                          pattern="\+\d{1,3}"
                          title={t("common.prefixTitle")}
                          aria-label={t("common.customCountryPrefix")}
                          required
                      />
                  )}
                  <input
                      type="tel"
                      id="phone"
                      name="phone"
                      value={phone}
                      onChange={handlePhoneChange}
                      placeholder="600 700 800"
                      autoComplete="tel-national"
                      maxLength={11}
                      pattern="[\d\s()\-]{6,15}"
                      required
                  />
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="date">{t("reservation.dateLabel")}</label>
                  <input
                      type="date"
                      id="date"
                      name="date"
                      min={todayStr}
                      value={selectedDate}
                      onChange={handleDateChange}
                      required
                  />
                </div>
                <div className="field">
                  <label htmlFor="time">
                    {t("reservation.timeLabel")}
                    {selectedDate && !openingHours.closed && openingHours.open
                        ? ` (${openingHours.open}–${openingHours.close})`
                        : ""}
                  </label>
                  <input
                      type="time"
                      id="time"
                      name="time"
                      min={openingHours.open || undefined}
                      max={openingHours.close || undefined}
                      step={60}
                      value={selectedTime}
                      onChange={(e) => setSelectedTime(e.target.value)}
                      disabled={openingHours.closed}
                      required
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="guests">{t("reservation.guestsLabel")}</label>
                <select id="guests" name="guests" required defaultValue="2">
                  <option value="1">{t("reservation.guest1")}</option>
                  <option value="2">{t("reservation.guest2")}</option>
                  <option value="3">{t("reservation.guest3")}</option>
                  <option value="4">{t("reservation.guest4")}</option>
                  <option value="5">{t("reservation.guest5")}</option>
                  <option value="6">{t("reservation.guest6")}</option>
                </select>
              </div>

              <button
                  type="submit"
                  className="btn btn--dark"
                  disabled={isSubmitting || openingHours.closed}
              >
                {isSubmitting
                    ? t("reservation.submitting")
                    : t("reservation.submit")}{" "}
                <span aria-hidden="true">→</span>
              </button>

              <p className="form__note">{t("reservation.largeGroupNote")}</p>

              {error && (
                  <p className="error" role="alert" style={{ marginTop: "1rem" }}>
                    {error}
                  </p>
              )}

              {isSubmitted && (
                  <div
                      className="success reservation-confirmation"
                      id="potwierdzenie"
                      role="status"
                  >
                    <p className="reservation-confirmation__text">
                      {t("reservation.successAccepted")}
                      {assignedTable
                          ? t("reservation.successTable", { table: assignedTable })
                          : "."}
                      {confirmedEmail && (
                          <>
                            {" "}
                            {t("reservation.successEmailSent")}{" "}
                            <strong>{confirmedEmail}</strong>.
                          </>
                      )}
                    </p>

                    {lastReservation && (
                        <button
                            type="button"
                            className="reservation-pdf-btn"
                            onClick={handleDownloadPdf}
                            disabled={isGeneratingPdf}
                        >
                          <svg
                              viewBox="0 0 24 24"
                              width="16"
                              height="16"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                          >
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="7 10 12 15 17 10" />
                            <line x1="12" y1="15" x2="12" y2="3" />
                          </svg>
                          <span>
                      {isGeneratingPdf
                          ? t("reservation.downloadingPdf")
                          : t("reservation.downloadPdfBtn")}
                    </span>
                        </button>
                    )}
                  </div>
              )}
            </form>
          </div>
        </section>
      </main>
  );
}