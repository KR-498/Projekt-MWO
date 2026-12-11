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

function formatPriceInputValue(value) {
  const raw = String(value || "").replace(/[^\d.,]/g, "");
  const sepMatch = raw.match(/[.,]/);
  if (!sepMatch) {
    return raw;
  }
  const sepIndex = sepMatch.index;
  const sepChar = sepMatch[0];
  const intPart = raw.slice(0, sepIndex).replace(/[.,]/g, "");
  const decPart = raw
      .slice(sepIndex + 1)
      .replace(/[.,]/g, "")
      .slice(0, 2);
  return `${intPart}${sepChar}${decPart}`;
}

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
];

function sortDishesList(list) {
  return [...list].sort(
      (a, b) =>
          (Number(a.display_order) || 999) - (Number(b.display_order) || 999) ||
          Number(a.id) - Number(b.id),
  );
}

function DishesManagerTab({ token, onClose }) {
  const [menuScope, setMenuScope] = useState("regular"); // 'regular' | 'kids'
  const [dishes, setDishes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({
    name: "",
    categoryId: "",
    price: "",
    description: "",
    tag: "",
    imageData: null,
    imageName: "",
  });
  const [editError, setEditError] = useState(null);
  const editFileInputRef = useRef(null);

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

  const dishesEndpoint =
      menuScope === "kids" ? `${API_URL}/api/child-dishes` : `${API_URL}/api/dishes`;
  const categoriesEndpoint =
      menuScope === "kids"
          ? `${API_URL}/api/child-categories`
          : `${API_URL}/api/categories`;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setEditingId(null);
    setConfirmDeleteId(null);

    Promise.all([
      fetch(dishesEndpoint).then((r) => {
        if (!r.ok) throw new Error("Nie udało się pobrać listy posiłków.");
        return r.json();
      }),
      fetch(categoriesEndpoint).then((r) => (r.ok ? r.json() : [])),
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
          } else {
            setNewCategoryId("");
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
  }, [dishesEndpoint, categoriesEndpoint]);

  const handleScopeChange = (nextScope) => {
    if (nextScope === menuScope) return;
    setSuccessMsg(null);
    setError(null);
    setMenuScope(nextScope);
  };

  const openEditDish = (dish) => {
    setError(null);
    setSuccessMsg(null);
    setEditError(null);
    setConfirmDeleteId(null);

    if (editingId === dish.id) {
      setEditingId(null);
      return;
    }

    const matchedCategory =
        categories.find((c) => Number(c.id) === Number(dish.category_id)) ||
        categories.find((c) => c.name === dish.category_name) ||
        categories[0];

    setEditDraft({
      name: dish.name || "",
      categoryId: matchedCategory ? String(matchedCategory.id) : "",
      price: Number(dish.price).toFixed(2),
      description: dish.description || "",
      tag: dish.tag || "",
      imageData: null,
      imageName: "",
    });
    setEditingId(dish.id);
  };

  const cancelEditDish = () => {
    setEditingId(null);
    setEditError(null);
    if (editFileInputRef.current) {
      editFileInputRef.current.value = "";
    }
  };

  const handleEditFileChange = (e) => {
    setEditError(null);
    const file = e.target.files?.[0];
    if (!file) {
      setEditDraft((prev) => ({ ...prev, imageData: null, imageName: "" }));
      return;
    }

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setEditError("Wybierz plik graficzny w formacie JPG, PNG, WEBP lub AVIF.");
      e.target.value = "";
      return;
    }

    if (file.size > 6 * 1024 * 1024) {
      setEditError("Maksymalny rozmiar zdjęcia to 6 MB.");
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setEditDraft((prev) => ({
          ...prev,
          imageData: reader.result,
          imageName: file.name,
        }));
      }
    };
    reader.onerror = () => {
      setEditError("Nie udało się odczytać wybranego pliku.");
    };
    reader.readAsDataURL(file);
  };

  const clearEditImage = () => {
    setEditDraft((prev) => ({ ...prev, imageData: null, imageName: "" }));
    if (editFileInputRef.current) {
      editFileInputRef.current.value = "";
    }
  };

  const handleEditSave = async (e, dish) => {
    e.preventDefault();
    setEditError(null);
    setError(null);
    setSuccessMsg(null);

    const nameTrimmed = String(editDraft.name || "").trim();
    if (!nameTrimmed || nameTrimmed.length > 100) {
      setEditError("Podaj nazwę posiłku (maksymalnie 100 znaków).");
      return;
    }

    if (!editDraft.categoryId) {
      setEditError("Wybierz kategorię posiłku.");
      return;
    }

    const priceTrimmed = String(editDraft.price || "").trim();
    if (!/^\d+[.,]\d{2}$/.test(priceTrimmed)) {
      setEditError(
          "Cena musi mieć dokładnie 2 cyfry po przecinku (np. 39,00 lub 39.00).",
      );
      return;
    }

    const parsedPrice = Number(priceTrimmed.replace(",", "."));
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setEditError("Podaj poprawną cenę większą od 0.");
      return;
    }

    const descTrimmed = String(editDraft.description || "").trim();
    if (!descTrimmed) {
      setEditError("Podaj opis posiłku.");
      return;
    }

    setSavingId(dish.id);

    try {
      const payload = {
        name: nameTrimmed,
        category_id: Number(editDraft.categoryId),
        price: priceTrimmed,
        description: descTrimmed,
        tag: String(editDraft.tag || "").trim(),
      };
      if (editDraft.imageData) {
        payload.image_data = editDraft.imageData;
      }

      const res = await fetch(`${dishesEndpoint}/${dish.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await parseJsonResponse(res);
      const selectedCat = categories.find(
          (c) => Number(c.id) === Number(editDraft.categoryId),
      );

      const mergedDish = {
        ...dish,
        ...(data.dish || {}),
        name: data.dish?.name ?? nameTrimmed,
        category_id: data.dish?.category_id ?? Number(editDraft.categoryId),
        category_name:
            data.dish?.category_name ?? selectedCat?.name ?? dish.category_name,
        display_order:
            data.dish?.display_order ??
            selectedCat?.display_order ??
            dish.display_order,
        price: Number(data.dish?.price ?? parsedPrice).toFixed(2),
        description: data.dish?.description ?? descTrimmed,
        tag:
            data.dish && "tag" in data.dish
                ? data.dish.tag
                : String(editDraft.tag || "").trim() || null,
        image_url: data.dish?.image_url ?? dish.image_url,
      };

      setDishes((prev) =>
          sortDishesList(prev.map((d) => (d.id === dish.id ? mergedDish : d))),
      );
      setEditingId(null);
      setSuccessMsg(
          data.message || `Zapisano zmiany dla posiłku „${mergedDish.name}”.`,
      );
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setEditError(err.message || "Nie udało się zapisać zmian posiłku.");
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

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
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
    setNewPrice(formatPriceInputValue(e.target.value));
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
      const res = await fetch(dishesEndpoint, {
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
        setDishes((prev) => sortDishesList([...prev, data.dish]));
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
      const res = await fetch(`${dishesEndpoint}/${dishId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await parseJsonResponse(res);
      setDishes((prev) => prev.filter((d) => d.id !== dishId));
      if (editingId === dishId) {
        setEditingId(null);
      }
      setConfirmDeleteId(null);
      setSuccessMsg(data.message || "Posiłek został usunięty z bazy.");
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || "Nie udało się usunąć posiłku.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
      <div className="admin-dishes">
        <div
            className="cart-planning__toggle"
            style={{ marginBottom: "1rem" }}
        >
          <button
              type="button"
              className={`toggle-btn ${menuScope === "regular" ? "active" : ""}`}
              onClick={() => handleScopeChange("regular")}
          >
            Menu zwykłe
          </button>
          <button
              type="button"
              className={`toggle-btn ${menuScope === "kids" ? "active" : ""}`}
              onClick={() => handleScopeChange("kids")}
          >
            Menu dziecięce
          </button>
        </div>

        {loading ? (
            <p className="admin-settings-modal__loading">
              Pobieranie posiłków i kategorii z bazy...
            </p>
        ) : (
            <>
              {/* FORMULARZ DODAWANIA NOWEGO POSIŁKU */}
              <form onSubmit={handleAddDish} className="admin-dishes__add-box">
                <h3 className="admin-dishes__section-title">
                  {menuScope === "kids"
                      ? "Dodaj nowy posiłek (Menu dziecięce)"
                      : "Dodaj nowy posiłek"}
                </h3>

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
                    <label
                        htmlFor="admin-dish-img"
                        className="admin-dishes__file-btn"
                    >
                      Wybierz plik...
                    </label>

                    {newImageData ? (
                        <div className="admin-dishes__preview">
                          <img
                              src={newImageData}
                              alt="Podgląd posiłku"
                              className="admin-dishes__preview-img"
                          />
                          <span
                              className="admin-dishes__file-name"
                              title={newImageName}
                          >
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

              {/* LISTA ISTNIEJĄCYCH POSIŁKÓW (PEŁNA EDYCJA + USUWANIE) */}
              <h3
                  className="admin-dishes__section-title"
                  style={{ marginTop: "1.25rem" }}
              >
                {menuScope === "kids"
                    ? `Posiłki w menu dziecięcym (${dishes.length})`
                    : `Posiłki w karcie (${dishes.length})`}
              </h3>

              <div className="admin-dishes__list">
                {dishes.map((dish) => {
                  const isEditing = editingId === dish.id;
                  const isConfirming = confirmDeleteId === dish.id;
                  const previewSrc = isEditing
                      ? editDraft.imageData || dish.image_url
                      : dish.image_url;

                  return (
                      <div
                          key={dish.id}
                          className={`admin-dish-card ${isEditing ? "is-editing" : ""}`}
                      >
                        <div className="admin-dish-row">
                          <div className="admin-dish-row__lead">
                            {dish.image_url && (
                                <img
                                    src={dish.image_url}
                                    alt={dish.name}
                                    className="admin-dish-row__thumb"
                                />
                            )}
                            <div className="admin-dish-row__info">
                              <div className="admin-dish-row__title-line">
                                <strong className="admin-dish-row__name">
                                  {dish.name}
                                </strong>
                                {dish.tag && (
                                    <span className="admin-dish-row__tag">
                              {dish.tag}
                            </span>
                                )}
                              </div>
                              <span className="admin-dish-row__cat">
                          {dish.category_name} · {Number(dish.price).toFixed(2)}{" "}
                                zł
                        </span>
                            </div>
                          </div>

                          <div className="admin-dish-row__controls">
                            <button
                                type="button"
                                className={`admin-dish-row__edit-btn ${isEditing ? "is-active" : ""}`}
                                onClick={() => openEditDish(dish)}
                            >
                              {isEditing ? "Zamknij" : "Edytuj"}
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
                                    onClick={() => {
                                      if (isEditing) setEditingId(null);
                                      setConfirmDeleteId(dish.id);
                                    }}
                                >
                                  Usuń
                                </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                            <form
                                className="admin-dish-edit"
                                onSubmit={(e) => handleEditSave(e, dish)}
                            >
                              <div className="admin-dishes__grid-2">
                                <div className="cart-planning__group">
                                  <label htmlFor={`edit-dish-name-${dish.id}`}>
                                    Nazwa posiłku *
                                  </label>
                                  <input
                                      id={`edit-dish-name-${dish.id}`}
                                      type="text"
                                      placeholder=""
                                      value={editDraft.name}
                                      onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            name: e.target.value,
                                          }))
                                      }
                                      maxLength={100}
                                      required
                                  />
                                </div>

                                <div className="cart-planning__group">
                                  <label htmlFor={`edit-dish-cat-${dish.id}`}>
                                    Kategoria *
                                  </label>
                                  <select
                                      id={`edit-dish-cat-${dish.id}`}
                                      value={editDraft.categoryId}
                                      onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            categoryId: e.target.value,
                                          }))
                                      }
                                      required
                                  >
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
                                  <label htmlFor={`edit-dish-price-${dish.id}`}>
                                    Cena (zł) *
                                  </label>
                                  <input
                                      id={`edit-dish-price-${dish.id}`}
                                      type="text"
                                      inputMode="decimal"
                                      pattern="^\d+[.,]\d{2}$"
                                      placeholder=""
                                      value={editDraft.price}
                                      onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            price: formatPriceInputValue(e.target.value),
                                          }))
                                      }
                                      required
                                  />
                                </div>

                                <div className="cart-planning__group">
                                  <label htmlFor={`edit-dish-tag-${dish.id}`}>
                                    Tag (opcjonalnie)
                                  </label>
                                  <input
                                      id={`edit-dish-tag-${dish.id}`}
                                      type="text"
                                      placeholder=""
                                      value={editDraft.tag}
                                      onChange={(e) =>
                                          setEditDraft((prev) => ({
                                            ...prev,
                                            tag: e.target.value,
                                          }))
                                      }
                                      maxLength={30}
                                  />
                                </div>
                              </div>

                              <div className="cart-planning__group">
                                <label htmlFor={`edit-dish-img-${dish.id}`}>
                                  Zdjęcie
                                </label>
                                <div className="admin-dishes__upload">
                                  <input
                                      ref={editFileInputRef}
                                      id={`edit-dish-img-${dish.id}`}
                                      type="file"
                                      accept="image/jpeg,image/png,image/webp,image/avif"
                                      onChange={handleEditFileChange}
                                      className="admin-dishes__file-input"
                                  />
                                  <label
                                      htmlFor={`edit-dish-img-${dish.id}`}
                                      className="admin-dishes__file-btn"
                                  >
                                    Zmień plik...
                                  </label>

                                  <div className="admin-dishes__preview">
                                    {previewSrc && (
                                        <img
                                            src={previewSrc}
                                            alt="Podgląd posiłku"
                                            className="admin-dishes__preview-img"
                                        />
                                    )}
                                    <span
                                        className="admin-dishes__file-name"
                                        title={editDraft.imageName || dish.image_url || ""}
                                    >
                              {editDraft.imageData
                                  ? editDraft.imageName
                                  : "Obecne zdjęcie"}
                            </span>
                                    {editDraft.imageData && (
                                        <button
                                            type="button"
                                            className="admin-dishes__file-clear"
                                            onClick={clearEditImage}
                                            aria-label="Przywróć poprzednie zdjęcie"
                                            title="Przywróć poprzednie zdjęcie"
                                        >
                                          ×
                                        </button>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div
                                  className="cart-planning__group"
                                  style={{ marginBottom: "0.75rem" }}
                              >
                                <label htmlFor={`edit-dish-desc-${dish.id}`}>
                                  Opis posiłku *
                                </label>
                                <input
                                    id={`edit-dish-desc-${dish.id}`}
                                    type="text"
                                    placeholder=""
                                    value={editDraft.description}
                                    onChange={(e) =>
                                        setEditDraft((prev) => ({
                                          ...prev,
                                          description: e.target.value,
                                        }))
                                    }
                                    required
                                />
                              </div>

                              {editError && (
                                  <p
                                      className="cart-planning__error"
                                      style={{ marginBottom: "0.65rem" }}
                                  >
                                    {editError}
                                  </p>
                              )}

                              <div className="admin-dish-edit__actions">
                                <button
                                    type="button"
                                    className="admin-settings-modal__cancel admin-dish-edit__cancel"
                                    onClick={cancelEditDish}
                                    disabled={savingId === dish.id}
                                >
                                  Anuluj
                                </button>
                                <button
                                    type="submit"
                                    className="cart-sidebar__submit-btn admin-dishes__add-btn admin-dish-edit__save"
                                    disabled={savingId === dish.id}
                                >
                                  {savingId === dish.id
                                      ? "Zapisywanie..."
                                      : "Zapisz zmiany"}
                                </button>
                              </div>
                            </form>
                        )}
                      </div>
                  );
                })}
              </div>
            </>
        )}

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