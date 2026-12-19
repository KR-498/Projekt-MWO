import { useState, useEffect } from "react";
import { useAuth } from "./AuthContext";

const API_URL = "http://localhost:4000";

const ALL_DAYS = [
  "Poniedziałek",
  "Wtorek",
  "Środa",
  "Czwartek",
  "Piątek",
  "Sobota",
  "Niedziela",
];

function mapAllDishes(mainList, childList) {
  const mainMapped = (Array.isArray(mainList) ? mainList : []).map((d) => ({
    ...d,
    uid: Number(d.id),
    is_kids_dish: false,
  }));
  const childMapped = (Array.isArray(childList) ? childList : []).map((d) => ({
    ...d,
    uid: -Math.abs(Number(d.id)),
    is_kids_dish: true,
  }));
  return [...mainMapped, ...childMapped];
}

export default function AdminSettingsModal() {
  const { isAdmin, isAdminSettingsOpen, setIsAdminSettingsOpen, token } = useAuth();
  const [activeTab, setActiveTab] = useState("hours"); // 'hours' | 'discounts'

  // Stany godzin otwarcia dla pełnych 7 dni tygodnia
  const [schedule, setSchedule] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // Stany masowego zarządzania zniżkami
  const [dishes, setDishes] = useState([]);
  const [selectedDishIds, setSelectedDishIds] = useState([]);
  const [discountType, setDiscountType] = useState("percent"); // 'percent' | 'fixed'
  const [discountValue, setDiscountValue] = useState("15");
  const [expiresAt, setExpiresAt] = useState("");
  const [savingDiscount, setSavingDiscount] = useState(false);

  const loadDishes = async () => {
    try {
      const [mainRes, childRes] = await Promise.all([
        fetch(`${API_URL}/api/dishes`),
        fetch(`${API_URL}/api/child-dishes`),
      ]);
      const mainData = mainRes.ok ? await mainRes.json() : [];
      const childData = childRes.ok ? await childRes.json() : [];
      setDishes(mapAllDishes(mainData, childData));
    } catch {
      // Ignorujemy błąd sieci w tle
    }
  };

  useEffect(() => {
    if (!isAdminSettingsOpen || !isAdmin) return;

    setError(null);
    setSuccess(null);
    setLoading(true);

    Promise.all([
      fetch(`${API_URL}/api/opening-hours`).then((res) => res.json()),
      fetch(`${API_URL}/api/dishes`).then((res) => res.json()),
      fetch(`${API_URL}/api/child-dishes`).then((res) => res.json()).catch(() => []),
    ])
      .then(([hoursData, mainData, childData]) => {
        const rows = Array.isArray(hoursData) ? hoursData : [];
        const mergedSchedule = ALL_DAYS.map((dayName, idx) => {
          const matched = rows.find(
            (r) =>
              String(r.days_label || "").trim().toLowerCase() ===
              dayName.toLowerCase()
          );
          const closed = !matched || !matched.open_time || !matched.close_time;
          return {
            id: matched ? matched.id : `virtual-${idx + 1}`,
            days_label: matched ? matched.days_label : dayName,
            display_order: matched?.display_order ?? idx + 1,
            is_closed: closed,
            open_time: matched?.open_time ? String(matched.open_time).slice(0, 5) : "17:00",
            close_time: matched?.close_time ? String(matched.close_time).slice(0, 5) : "22:00",
          };
        });
        setSchedule(mergedSchedule);
        setDishes(mapAllDishes(mainData, childData));
      })
      .catch(() => {
        setError("Nie udało się pobrać danych z serwera.");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [isAdminSettingsOpen, isAdmin]);

  if (!isAdminSettingsOpen || !isAdmin) return null;

  const handleClose = () => {
    if (saving || savingDiscount) return;
    setError(null);
    setSuccess(null);
    setIsAdminSettingsOpen(false);
  };

  const updateRow = (rowId, patch) => {
    setError(null);
    setSuccess(null);
    setSchedule((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row))
    );
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    for (const row of schedule) {
      if (!row.is_closed) {
        if (!row.open_time || !row.close_time) {
          setError(`Uzupełnij godziny otwarcia i zamknięcia dla: ${row.days_label}.`);
          return;
        }
        if (row.open_time >= row.close_time) {
          setError(`Godzina otwarcia musi być wcześniejsza niż zamknięcia (${row.days_label}).`);
          return;
        }
      }
    }

    const payloadRows = schedule.map((row) => ({
      id: typeof row.id === "number" ? row.id : null,
      days_label: row.days_label,
      display_order: row.display_order,
      open_time: row.is_closed ? null : row.open_time,
      close_time: row.is_closed ? null : row.close_time,
    }));

    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/opening-hours`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ rows: payloadRows }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Nie udało się zapisać godzin otwarcia.");
      }

      setSuccess("Godziny otwarcia zostały zaktualizowane.");
      window.dispatchEvent(new Event("opening-hours-updated"));
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleDishSelection = (dishUid) => {
    setError(null);
    setSuccess(null);
    setSelectedDishIds((prev) =>
      prev.includes(dishUid) ? prev.filter((id) => id !== dishUid) : [...prev, dishUid]
    );
  };

  const handleSelectAllDishes = () => {
    if (selectedDishIds.length === dishes.length) {
      setSelectedDishIds([]);
    } else {
      setSelectedDishIds(dishes.map((d) => d.uid));
    }
  };

  const handleApplyBulkDiscount = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (selectedDishIds.length === 0) {
      setError("Zaznacz przynajmniej jedną potrawę z listy.");
      return;
    }

    const val = Number(String(discountValue).replace(",", "."));
    if (Number.isNaN(val) || val <= 0) {
      setError("Podaj poprawną wartość zniżki większą od 0.");
      return;
    }
    if (discountType === "percent" && val >= 100) {
      setError("Rabat procentowy musi być mniejszy niż 100%.");
      return;
    }

    setSavingDiscount(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/dishes/bulk-discount`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          dishIds: selectedDishIds,
          discountType,
          discountValue: val,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Nie udało się zapisać zniżki.");

      setSuccess(data.message);
      setSelectedDishIds([]);
      setExpiresAt("");
      await loadDishes();
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingDiscount(false);
    }
  };

  const handleRemoveDiscount = async (dishUid) => {
    setError(null);
    setSuccess(null);
    setSavingDiscount(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/dishes/${dishUid}/discount`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Nie udało się usunąć zniżki.");

      setSuccess(data.message);
      await loadDishes();
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingDiscount(false);
    }
  };

  const discountedDishes = dishes.filter(
    (d) => d.promo_price !== null && Number(d.promo_price) > 0 && Number(d.promo_price) < Number(d.price)
  );
  return (
    <div className="cart-overlay admin-modal-overlay" onClick={handleClose}>
      <div
        className="admin-settings-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-settings-title"
      >
        <button
          type="button"
          className="admin-settings-modal__close"
          onClick={handleClose}
          aria-label="Zamknij"
        >
          ×
        </button>

        <h2 id="admin-settings-title" className="admin-settings-modal__title">
          {activeTab === "hours" ? "Godziny otwarcia" : "Zniżki na potrawy"}
        </h2>
        <p className="admin-settings-modal__subtitle">
          {activeTab === "hours"
            ? "Zaznacz dni, w których restauracja jest otwarta, i ustaw godziny przyjmowania gości oraz zamówień."
            : "Zaznacz jedną lub kilka potraw, wybierz rodzaj rabatu i opcjonalną datę automatycznego wygaśnięcia."}
        </p>

        <div className="cart-planning__toggle" style={{ marginBottom: "1.25rem" }}>
          <button
            type="button"
            className={`toggle-btn ${activeTab === "hours" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("hours");
              setError(null);
              setSuccess(null);
            }}
          >
            Godziny otwarcia
          </button>
          <button
            type="button"
            className={`toggle-btn ${activeTab === "discounts" ? "active" : ""}`}
            onClick={() => {
              setActiveTab("discounts");
              setError(null);
              setSuccess(null);
            }}
          >
            Zniżki ({discountedDishes.length})
          </button>
        </div>

        {loading ? (
          <p className="admin-settings-modal__loading">Wczytywanie danych...</p>
        ) : activeTab === "hours" ? (
          <form onSubmit={handleSave}>
            <div className="admin-hours-list">
              {schedule.map((row) => (
                <div
                  key={row.id}
                  className={`admin-hours-row ${row.is_closed ? "is-closed" : ""}`}
                >
                  <label className="admin-hours-toggle">
                    <input
                      type="checkbox"
                      checked={!row.is_closed}
                      onChange={(e) =>
                        updateRow(row.id, { is_closed: !e.target.checked })
                      }
                    />
                    <span className="admin-hours-row__name">{row.days_label}</span>
                  </label>

                  {row.is_closed ? (
                    <span className="admin-hours-row__closed-label">Zamknięte</span>
                  ) : (
                    <div className="admin-hours-row__inputs">
                      <input
                        type="time"
                        value={row.open_time}
                        onChange={(e) =>
                          updateRow(row.id, { open_time: e.target.value })
                        }
                        aria-label={`Godzina otwarcia (${row.days_label})`}
                      />
                      <span className="admin-hours-row__sep">–</span>
                      <input
                        type="time"
                        value={row.close_time}
                        onChange={(e) =>
                          updateRow(row.id, { close_time: e.target.value })
                        }
                        aria-label={`Godzina zamknięcia (${row.days_label})`}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>

            {error && <p className="cart-planning__error">{error}</p>}
            {success && <p className="admin-settings-modal__success">{success}</p>}

            <div className="admin-settings-modal__actions">
              <button
                type="button"
                className="admin-settings-modal__cancel"
                onClick={handleClose}
                disabled={saving}
              >
                Anuluj
              </button>
              <button
                type="submit"
                className="cart-sidebar__submit-btn admin-settings-modal__save"
                disabled={saving}
              >
                {saving ? "Zapisywanie..." : "Zapisz zmiany"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleApplyBulkDiscount}>
            <div className="admin-hours-list" style={{ gap: "0.85rem" }}>
              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
                  <label style={{ margin: 0 }}>
                    Wybierz potrawy ({selectedDishIds.length} zaznaczonych) *
                  </label>
                  <button
                    type="button"
                    onClick={handleSelectAllDishes}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      fontSize: "0.76rem",
                      color: "var(--burgundy)",
                      textDecoration: "underline",
                      cursor: "pointer",
                    }}
                  >
                    {selectedDishIds.length === dishes.length ? "Odznacz wszystkie" : "Zaznacz wszystkie"}
                  </button>
                </div>

                <div className="admin-discount-list">
                  {dishes.some((d) => !d.is_kids_dish) && (
                    <>
                      <div className="admin-discount-group-header">
                        Menu Główne
                      </div>
                      {dishes
                        .filter((d) => !d.is_kids_dish)
                        .map((dish) => {
                          const checked = selectedDishIds.includes(dish.uid);
                          return (
                            <label
                              key={dish.uid}
                              className={`admin-discount-item ${checked ? "is-checked" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDishSelection(dish.uid)}
                              />
                              <span className="admin-discount-item__name">{dish.name}</span>
                              <span className="admin-discount-item__price">
                                {Number(dish.price).toFixed(2)} zł
                              </span>
                            </label>
                          );
                        })}
                    </>
                  )}

                  {dishes.some((d) => d.is_kids_dish) && (
                    <>
                      <div className="admin-discount-group-header">
                        Menu Dziecięce
                      </div>
                      {dishes
                        .filter((d) => d.is_kids_dish)
                        .map((dish) => {
                          const checked = selectedDishIds.includes(dish.uid);
                          return (
                            <label
                              key={dish.uid}
                              className={`admin-discount-item ${checked ? "is-checked" : ""}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDishSelection(dish.uid)}
                              />
                              <span className="admin-discount-item__name">{dish.name}</span>
                              <span className="admin-discount-item__price">
                                {Number(dish.price).toFixed(2)} zł
                              </span>
                            </label>
                          );
                        })}
                    </>
                  )}
                </div>
              </div>

              <div className="cart-planning__row">
                <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                  <label htmlFor="discount-type">Rodzaj rabatu</label>
                  <select
                    id="discount-type"
                    value={discountType}
                    onChange={(e) => {
                      setDiscountType(e.target.value);
                      setDiscountValue(e.target.value === "percent" ? "15" : "");
                    }}
                  >
                    <option value="percent">Procentowy (%)</option>
                    <option value="fixed">Nowa cena (zł)</option>
                  </select>
                </div>

                <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                  <label htmlFor="discount-value">
                    {discountType === "percent" ? "Rabat (%)" : "Nowa cena (zł)"}
                  </label>
                  <input
                    id="discount-value"
                    type="number"
                    step={discountType === "percent" ? "1" : "0.01"}
                    min="1"
                    max={discountType === "percent" ? "99" : undefined}
                    placeholder={discountType === "percent" ? "np. 20" : "np. 32.00"}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <label htmlFor="discount-expires">
                  Automatyczne wygaśnięcie promocji (opcjonalnie)
                </label>
                <input
                  id="discount-expires"
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>

              {discountedDishes.length > 0 && (
                <div style={{ marginTop: "0.25rem" }}>
                  <label style={{ display: "block", fontSize: "0.78rem", color: "var(--muted)", marginBottom: "0.4rem" }}>
                    Aktywne promocje ({discountedDishes.length}):
                  </label>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", maxHeight: "145px", overflowY: "auto" }}>
                    {discountedDishes.map((dish) => (
                      <div key={dish.uid} className="admin-hours-row" style={{ padding: "0.45rem 0.75rem" }}>
                        <div>
                          <span className="admin-hours-row__name" style={{ fontSize: "0.84rem", display: "block" }}>
                            {dish.name}
                          </span>
                          {dish.promo_expires_at && (
                            <small style={{ fontSize: "0.72rem", color: "var(--muted)" }}>
                              Wygasa:{" "}
                              {new Date(dish.promo_expires_at).toLocaleString("pl-PL", {
                                day: "2-digit",
                                month: "2-digit",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </small>
                          )}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                          <span style={{ fontSize: "0.82rem" }}>
                            <del style={{ color: "var(--muted)" }}>{Number(dish.price).toFixed(2)} zł</del>{" "}
                            <strong style={{ color: "var(--burgundy)" }}>{Number(dish.promo_price).toFixed(2)} zł</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveDiscount(dish.uid)}
                            disabled={savingDiscount}
                            className="admin-settings-modal__cancel"
                            style={{ padding: "0.25rem 0.6rem", fontSize: "0.74rem" }}
                          >
                            Usuń
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {error && <p className="cart-planning__error">{error}</p>}
            {success && <p className="admin-settings-modal__success">{success}</p>}

            <div className="admin-settings-modal__actions">
              <button
                type="button"
                className="admin-settings-modal__cancel"
                onClick={handleClose}
                disabled={savingDiscount}
              >
                Anuluj
              </button>
              <button
                type="submit"
                className="cart-sidebar__submit-btn admin-settings-modal__save"
                disabled={savingDiscount}
              >
                {savingDiscount ? "Zapisywanie..." : "Aktywuj zniżkę"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
