import { useState, useEffect, useRef } from "react";
import { useAuth } from "./AuthContext";
import { ISO_DAYS, expandRowsToWeekSchedule } from "./openingHoursUtils";

const API_URL = "http://localhost:4000";

async function parseJsonResponse(res) {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error(
      `Serwer zwrócił nieoczekiwaną odpowiedź (${res.status}) — zatrzymaj (Ctrl+C) i uruchom ponownie serwer backendu (node server.js / npm run dev:all).`,
    );
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Operacja nie powiodła się.");
  }
  return data;
}

function OpeningHoursTab({ token, onClose }) {
  const [schedule, setSchedule] = useState(() =>
    ISO_DAYS.map(({ iso, label }) => ({
      isoDay: iso,
      label,
      isOpen: false,
      openTime: "17:00",
      closeTime: "22:00",
    })),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_URL}/api/opening-hours`)
      .then((res) => {
        if (!res.ok) throw new Error("Nie udało się pobrać godzin otwarcia.");
        return res.json();
      })
      .then((data) => {
        if (!cancelled && Array.isArray(data)) {
          setSchedule(expandRowsToWeekSchedule(data));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || "Błąd połączenia z serwerem.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const updateDayField = (isoDay, field, value) => {
    setSuccessMsg(null);
    setError(null);
    setSchedule((prev) =>
      prev.map((day) =>
        day.isoDay === isoDay ? { ...day, [field]: value } : day,
      ),
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSaving(true);

    try {
      const res = await fetch(`${API_URL}/api/opening-hours`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ schedule }),
      });

      const data = await parseJsonResponse(res);
      if (Array.isArray(data.rows)) {
        setSchedule(expandRowsToWeekSchedule(data.rows));
      }
      setSuccessMsg("Godziny otwarcia zostały zaktualizowane w bazie danych.");
      window.dispatchEvent(new Event("opening-hours-updated"));
    } catch (err) {
      setError(err.message || "Błąd podczas zapisywania godzin otwarcia.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <p className="admin-settings-modal__loading">
        Pobieranie aktualnych godzin z bazy...
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="admin-settings-form">
      <div className="admin-hours-list">
        {schedule.map((day) => (
          <div
            key={day.isoDay}
            className={`admin-hours-row ${day.isOpen ? "" : "is-closed"}`}
          >
            <div className="admin-hours-row__day">
              <label className="admin-hours-toggle">
                <input
                  type="checkbox"
                  checked={day.isOpen}
                  onChange={(e) =>
                    updateDayField(day.isoDay, "isOpen", e.target.checked)
                  }
                />
                <span className="admin-hours-row__name">{day.label}</span>
              </label>
            </div>

            {day.isOpen ? (
              <div className="admin-hours-row__inputs">
                <input
                  type="time"
                  step={60}
                  value={day.openTime}
                  onChange={(e) =>
                    updateDayField(day.isoDay, "openTime", e.target.value)
                  }
                  aria-label={`Godzina otwarcia – ${day.label}`}
                  required
                />
                <span className="admin-hours-row__sep">—</span>
                <input
                  type="time"
                  step={60}
                  value={day.closeTime}
                  onChange={(e) =>
                    updateDayField(day.isoDay, "closeTime", e.target.value)
                  }
                  aria-label={`Godzina zamknięcia – ${day.label}`}
                  required
                />
              </div>
            ) : (
              <span className="admin-hours-row__closed-label">Zamknięte</span>
            )}
          </div>
        ))}
      </div>

      {error && <p className="cart-planning__error">{error}</p>}
      {successMsg && (
        <p className="admin-settings-modal__success">{successMsg}</p>
      )}

      <div className="admin-settings-modal__actions">
        <button
          type="button"
          className="admin-settings-modal__cancel"
          onClick={onClose}
          disabled={saving}
        >
          Zamknij
        </button>
        <button
          type="submit"
          className="cart-sidebar__submit-btn admin-settings-modal__save"
          disabled={saving}
        >
          {saving ? "Zapisywanie..." : "Zapisz w bazie"}
        </button>
      </div>
    </form>
  );
}

function DishesManagerTab({ token, onClose }) {
  const [dishes, setDishes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [priceDrafts, setPriceDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [newName, setNewName] = useState("");
  const [newCategoryId, setNewCategoryId] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newTag, setNewTag] = useState("");
  const [newImageData, setNewImageData] = useState(null);
  const [newImageName, setNewImageName] = useState("");
  const [addingDish, setAddingDish] = useState(false);
  const fileInputRef = useRef(null);

  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  useEffect(() => {
    let cancelled = false;

    Promise.all([
      fetch(`${API_URL}/api/dishes`).then((r) => {
        if (!r.ok) throw new Error("Nie udało się pobrać listy posiłków.");
        return r.json();
      }),
      fetch(`${API_URL}/api/categories`).then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([dishesData, categoriesData]) => {
        if (cancelled) return;
        const safeDishes = Array.isArray(dishesData) ? dishesData : [];
        const safeCategories = Array.isArray(categoriesData)
          ? categoriesData
          : [];

        setDishes(safeDishes);
        setCategories(safeCategories);
        if (safeCategories.length > 0) {
          setNewCategoryId(String(safeCategories[0].id));
        }

        const initialPrices = {};
        for (const d of safeDishes) {
          initialPrices[d.id] = Number(d.price).toFixed(2);
        }
        setPriceDrafts(initialPrices);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || "Błąd połączenia z serwerem.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handlePriceSave = async (dish) => {
    const rawDraft = priceDrafts[dish.id];
    const parsed = Number(String(rawDraft ?? "").replace(",", "."));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError(`Podaj poprawną cenę większą od 0 dla „${dish.name}”.`);
      return;
    }

    setError(null);
    setSuccessMsg(null);
    setSavingId(dish.id);

    try {
      const res = await fetch(`${API_URL}/api/dishes/${dish.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ price: parsed }),
      });

      const data = await parseJsonResponse(res);
      const updatedPrice = Number(data.dish?.price ?? parsed).toFixed(2);

      setDishes((prev) =>
        prev.map((d) => (d.id === dish.id ? { ...d, price: updatedPrice } : d)),
      );
      setPriceDrafts((prev) => ({ ...prev, [dish.id]: updatedPrice }));
      setSuccessMsg(data.message || `Zapisano nową cenę dla „${dish.name}”.`);
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || "Nie udało się zapisać ceny.");
    } finally {
      setSavingId(null);
    }
  };

  const handleFileChange = (e) => {
    setError(null);
    setSuccessMsg(null);
    const file = e.target.files?.[0];
    if (!file) {
      setNewImageData(null);
      setNewImageName("");
      return;
    }

    const allowedTypes = [
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "image/avif",
    ];
    if (!allowedTypes.includes(file.type)) {
      setError("Wybierz plik graficzny w formacie JPG, PNG, WEBP lub AVIF.");
      e.target.value = "";
      return;
    }

    if (file.size > 6 * 1024 * 1024) {
      setError("Maksymalny rozmiar zdjęcia to 6 MB.");
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setNewImageData(reader.result);
        setNewImageName(file.name);
      }
    };
    reader.onerror = () => {
      setError("Nie udało się odczytać wybranego pliku.");
    };
    reader.readAsDataURL(file);
  };

  const clearSelectedImage = () => {
    setNewImageData(null);
    setNewImageName("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleNewPriceChange = (e) => {
    const raw = e.target.value.replace(/[^\d.,]/g, "");
    const sepMatch = raw.match(/[.,]/);
    if (!sepMatch) {
      setNewPrice(raw);
      return;
    }
    const sepIndex = sepMatch.index;
    const sepChar = sepMatch[0];
    const intPart = raw.slice(0, sepIndex).replace(/[.,]/g, "");
    const decPart = raw
      .slice(sepIndex + 1)
      .replace(/[.,]/g, "")
      .slice(0, 2);
    setNewPrice(`${intPart}${sepChar}${decPart}`);
  };

  const handleAddDish = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const priceTrimmed = String(newPrice || "").trim();
    if (!/^\d+[.,]\d{2}$/.test(priceTrimmed)) {
      setError(
        "Cena musi mieć dokładnie 2 cyfry po przecinku (np. 39,00 lub 39.00).",
      );
      return;
    }

    if (!String(newDescription || "").trim()) {
      setError("Podaj opis posiłku.");
      return;
    }

    if (!newImageData) {
      setError("Wybierz zdjęcie posiłku z komputera.");
      return;
    }

    setAddingDish(true);

    try {
      const res = await fetch(`${API_URL}/api/dishes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: newName,
          category_id: Number(newCategoryId),
          price: newPrice,
          description: newDescription,
          tag: newTag,
          image_data: newImageData,
        }),
      });

      const data = await parseJsonResponse(res);
      if (data.dish) {
        setDishes((prev) => [...prev, data.dish]);
        setPriceDrafts((prev) => ({
          ...prev,
          [data.dish.id]: Number(data.dish.price).toFixed(2),
        }));
      }

      setNewName("");
      setNewPrice("");
      setNewDescription("");
      setNewTag("");
      clearSelectedImage();
      setSuccessMsg(data.message || "Dodano nowy posiłek do bazy danych.");
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || "Nie udało się dodać posiłku.");
    } finally {
      setAddingDish(false);
    }
  };

  const handleDeleteDish = async (dishId) => {
    setError(null);
    setSuccessMsg(null);
    setDeletingId(dishId);

    try {
      const res = await fetch(`${API_URL}/api/dishes/${dishId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await parseJsonResponse(res);
      setDishes((prev) => prev.filter((d) => d.id !== dishId));
      setConfirmDeleteId(null);
      setSuccessMsg(data.message || "Posiłek został usunięty z bazy.");
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || "Nie udało się usunąć posiłku.");
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <p className="admin-settings-modal__loading">
        Pobieranie posiłków i kategorii z bazy...
      </p>
    );
  }

  return (
    <div className="admin-dishes">
      {/* FORMULARZ DODAWANIA NOWEGO POSIŁKU */}
      <form onSubmit={handleAddDish} className="admin-dishes__add-box">
        <h3 className="admin-dishes__section-title">Dodaj nowy posiłek</h3>

        <div className="admin-dishes__grid-2">
          <div className="cart-planning__group">
            <label htmlFor="admin-dish-name">Nazwa posiłku *</label>
            <input
              id="admin-dish-name"
              type="text"
              placeholder=""
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={100}
              required
            />
          </div>

          <div className="cart-planning__group">
            <label htmlFor="admin-dish-cat">Kategoria *</label>
            <select
              id="admin-dish-cat"
              value={newCategoryId}
              onChange={(e) => setNewCategoryId(e.target.value)}
              required
            >
              {categories.length === 0 && (
                <option value="">Brak kategorii (zrestartuj serwer)</option>
              )}
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="admin-dishes__grid-2">
          <div className="cart-planning__group">
            <label htmlFor="admin-dish-price">Cena (zł) *</label>
            <input
              id="admin-dish-price"
              type="text"
              inputMode="decimal"
              pattern="^\d+[.,]\d{2}$"
              placeholder=""
              value={newPrice}
              onChange={handleNewPriceChange}
              required
            />
          </div>

          <div className="cart-planning__group">
            <label htmlFor="admin-dish-tag">Tag (opcjonalnie)</label>
            <input
              id="admin-dish-tag"
              type="text"
              placeholder=""
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              maxLength={30}
            />
          </div>
        </div>

        <div className="cart-planning__group">
          <label htmlFor="admin-dish-img">Zdjęcie *</label>
          <div className="admin-dishes__upload">
            <input
              ref={fileInputRef}
              id="admin-dish-img"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={handleFileChange}
              className="admin-dishes__file-input"
            />
            <label htmlFor="admin-dish-img" className="admin-dishes__file-btn">
              Wybierz plik...
            </label>

            {newImageData ? (
              <div className="admin-dishes__preview">
                <img
                  src={newImageData}
                  alt="Podgląd posiłku"
                  className="admin-dishes__preview-img"
                />
                <span className="admin-dishes__file-name" title={newImageName}>
                  {newImageName}
                </span>
                <button
                  type="button"
                  className="admin-dishes__file-clear"
                  onClick={clearSelectedImage}
                  aria-label="Usuń wybrane zdjęcie"
                >
                  ×
                </button>
              </div>
            ) : (
              <span className="admin-dishes__file-hint">
                JPG, PNG, WEBP, AVIF
              </span>
            )}
          </div>
        </div>

        <div
          className="cart-planning__group"
          style={{ marginBottom: "0.75rem" }}
        >
          <label htmlFor="admin-dish-desc">Opis posiłku *</label>
          <input
            id="admin-dish-desc"
            type="text"
            placeholder=""
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            required
          />
        </div>

        <button
          type="submit"
          className="cart-sidebar__submit-btn admin-dishes__add-btn"
          disabled={addingDish || categories.length === 0}
        >
          {addingDish ? "Dodawanie..." : "+ Dodaj posiłek"}
        </button>
      </form>

      {error && <p className="cart-planning__error">{error}</p>}
      {successMsg && (
        <p className="admin-settings-modal__success">{successMsg}</p>
      )}

      {/* LISTA ISTNIEJĄCYCH POSIŁKÓW (ZMIANA CENY + USUWANIE) */}
      <h3
        className="admin-dishes__section-title"
        style={{ marginTop: "1.25rem" }}
      >
        Posiłki w karcie ({dishes.length})
      </h3>

      <div className="admin-dishes__list">
        {dishes.map((dish) => {
          const currentDraft =
            priceDrafts[dish.id] ?? Number(dish.price).toFixed(2);
          const isPriceChanged =
            Number(String(currentDraft).replace(",", ".")) !==
            Number(dish.price);
          const isConfirming = confirmDeleteId === dish.id;

          return (
            <div key={dish.id} className="admin-dish-row">
              <div className="admin-dish-row__info">
                <strong className="admin-dish-row__name">{dish.name}</strong>
                <span className="admin-dish-row__cat">
                  {dish.category_name}
                </span>
              </div>

              <div className="admin-dish-row__controls">
                <div className="admin-dish-row__price-wrap">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    className="admin-dish-row__price-input"
                    value={currentDraft}
                    onChange={(e) => {
                      setError(null);
                      setSuccessMsg(null);
                      setPriceDrafts((prev) => ({
                        ...prev,
                        [dish.id]: e.target.value,
                      }));
                    }}
                    aria-label={`Cena – ${dish.name}`}
                  />
                  <span className="admin-dish-row__currency">zł</span>
                </div>

                <button
                  type="button"
                  className="admin-dish-row__save-btn"
                  disabled={!isPriceChanged || savingId === dish.id}
                  onClick={() => handlePriceSave(dish)}
                >
                  {savingId === dish.id ? "..." : "Zapisz"}
                </button>

                {isConfirming ? (
                  <div className="admin-dish-row__confirm">
                    <button
                      type="button"
                      className="admin-dish-row__delete-confirm"
                      disabled={deletingId === dish.id}
                      onClick={() => handleDeleteDish(dish.id)}
                    >
                      {deletingId === dish.id ? "..." : "Potwierdź"}
                    </button>
                    <button
                      type="button"
                      className="admin-dish-row__delete-cancel"
                      disabled={deletingId === dish.id}
                      onClick={() => setConfirmDeleteId(null)}
                      aria-label="Anuluj usuwanie"
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="admin-dish-row__delete-btn"
                    onClick={() => setConfirmDeleteId(dish.id)}
                  >
                    Usuń
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="admin-settings-modal__actions">
        <button
          type="button"
          className="admin-settings-modal__cancel"
          onClick={onClose}
        >
          Zamknij
        </button>
      </div>
    </div>
  );
}

function AdminSettingsDialog({ token, onClose }) {
  const [activeTab, setActiveTab] = useState("hours"); // 'hours' | 'dishes'

  return (
    <div className="cart-overlay admin-modal-overlay" onClick={onClose}>
      <div
        className={`admin-settings-modal ${activeTab === "dishes" ? "admin-settings-modal--wide" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="admin-settings-modal__close"
          onClick={onClose}
          aria-label="Zamknij ustawienia"
        >
          ×
        </button>

        <p className="eyebrow" style={{ marginBottom: "0.3rem" }}>
          Panel administratora
        </p>
        <h2 className="admin-settings-modal__title">
          {activeTab === "hours" ? "Godziny otwarcia" : "Zarządzanie menu"}
        </h2>

        <div
          className="cart-planning__toggle"
          style={{ margin: "1rem 0 1.25rem" }}
        >
          <button
            type="button"
            className={`toggle-btn ${activeTab === "hours" ? "active" : ""}`}
            onClick={() => setActiveTab("hours")}
          >
            Godziny otwarcia
          </button>
          <button
            type="button"
            className={`toggle-btn ${activeTab === "dishes" ? "active" : ""}`}
            onClick={() => setActiveTab("dishes")}
          >
            Menu
          </button>
        </div>

        <hr style={{ margin: "0 0 18px" }} />

        {activeTab === "hours" ? (
          <OpeningHoursTab token={token} onClose={onClose} />
        ) : (
          <DishesManagerTab token={token} onClose={onClose} />
        )}
      </div>
    </div>
  );
}

export default function AdminSettingsModal() {
  const { token, isAdmin, isAdminSettingsOpen, setIsAdminSettingsOpen } =
    useAuth();

  if (!isAdminSettingsOpen || !isAdmin) return null;

  return (
    <AdminSettingsDialog
      token={token}
      onClose={() => setIsAdminSettingsOpen(false)}
    />
  );
}
