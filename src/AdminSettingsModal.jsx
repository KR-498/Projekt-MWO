import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "./AuthContext";
import { ISO_DAYS, expandRowsToWeekSchedule } from "./openingHoursUtils";
import {
  translateCategoryName,
  translateTag,
  translateDishName,
  ensureDynamicDishesTranslated,
} from "./i18n";

const API_URL = "http://localhost:4000";

const AVAILABILITY_OPTIONS = [
  { value: "available", label: "Dostępne" },
  { value: "sold_out", label: "Wyprzedane" },
  { value: "out_of_stock", label: "Brak w magazynie" },
];

function getNormalizedAvailabilityStatus(dish) {
  const raw = String(dish?.availability_status || "")
      .trim()
      .toLowerCase();
  if (raw === "available" || raw === "sold_out" || raw === "out_of_stock") {
    return raw;
  }
  return dish?.is_available === false ? "sold_out" : "available";
}

function getAvailabilityLabel(status) {
  if (status === "sold_out") return "Wyprzedane";
  if (status === "out_of_stock") return "Brak w magazynie";
  return "Dostępne";
}

async function parseJsonResponse(res, t) {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error(t("admin.unexpectedResponse", { status: res.status }));
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || t("admin.operationFailed"));
  }
  return data;
}

function OpeningHoursTab({ token, onClose }) {
  const { t } = useTranslation();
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
          if (!res.ok) throw new Error(t("admin.hoursFetchError"));
          return res.json();
        })
        .then((data) => {
          if (!cancelled && Array.isArray(data)) {
            setSchedule(expandRowsToWeekSchedule(data));
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err.message || t("common.serverError"));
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
  }, [t]);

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

      const data = await parseJsonResponse(res, t);
      if (Array.isArray(data.rows)) {
        setSchedule(expandRowsToWeekSchedule(data.rows));
      }
      setSuccessMsg(t("admin.hoursSaveSuccess"));
      window.dispatchEvent(new Event("opening-hours-updated"));
    } catch (err) {
      setError(err.message || t("admin.hoursSaveError"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
        <p className="admin-settings-modal__loading">
          {t("admin.hoursLoading")}
        </p>
    );
  }

  return (
      <form onSubmit={handleSubmit} className="admin-settings-form">
        <div className="admin-hours-list">
          {schedule.map((day) => {
            const dayName = t(`days.${day.isoDay}`);
            return (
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
                      <span className="admin-hours-row__name">{dayName}</span>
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
                            aria-label={t("admin.openTimeAria", { day: dayName })}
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
                            aria-label={t("admin.closeTimeAria", { day: dayName })}
                            required
                        />
                      </div>
                  ) : (
                      <span className="admin-hours-row__closed-label">
                  {t("common.closed")}
                </span>
                  )}
                </div>
            );
          })}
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
            {t("common.close")}
          </button>
          <button
              type="submit"
              className="cart-sidebar__submit-btn admin-settings-modal__save"
              disabled={saving}
          >
            {saving ? t("common.saving") : t("admin.saveInDb")}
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

function resolveAdminImageUrl(url) {
  if (!url) return "";
  if (url.startsWith("/api/")) return `${API_URL}${url}`;
  return url;
}

function DishesManagerTab({ token, onClose }) {
  const { t } = useTranslation();
  const [menuScope, setMenuScope] = useState("regular"); // 'regular' | 'kids'
  const [dishes, setDishes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [updatingStatusId, setUpdatingStatusId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({
    name: "",
    categoryId: "",
    price: "",
    description: "",
    tag: "",
    availabilityStatus: "available",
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
  const [newAvailabilityStatus, setNewAvailabilityStatus] =
      useState("available");
  const [newImageData, setNewImageData] = useState(null);
  const [newImageName, setNewImageName] = useState("");
  const [addingDish, setAddingDish] = useState(false);
  const fileInputRef = useRef(null);

  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const dishesEndpoint =
      menuScope === "kids"
          ? `${API_URL}/api/child-dishes`
          : `${API_URL}/api/dishes`;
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
        if (!r.ok) throw new Error(t("admin.dishesFetchError"));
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
          ensureDynamicDishesTranslated(safeDishes);
          if (safeCategories.length > 0) {
            setNewCategoryId(String(safeCategories[0].id));
          } else {
            setNewCategoryId("");
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err.message || t("common.serverError"));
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
  }, [dishesEndpoint, categoriesEndpoint, t]);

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
      availabilityStatus: getNormalizedAvailabilityStatus(dish),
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
      setEditError(t("admin.invalidImageFormat"));
      e.target.value = "";
      return;
    }

    if (file.size > 6 * 1024 * 1024) {
      setEditError(t("admin.maxImageSize"));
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
      setEditError(t("admin.fileReadError"));
    };
    reader.readAsDataURL(file);
  };

  const clearEditImage = () => {
    setEditDraft((prev) => ({ ...prev, imageData: null, imageName: "" }));
    if (editFileInputRef.current) {
      editFileInputRef.current.value = "";
    }
  };

  const handleQuickStatusChange = async (dish, nextStatus) => {
    const currentStatus = getNormalizedAvailabilityStatus(dish);
    if (nextStatus === currentStatus) return;

    setError(null);
    setSuccessMsg(null);
    setUpdatingStatusId(dish.id);

    const apiDishId =
        menuScope === "kids" ? -Math.abs(Number(dish.id)) : Number(dish.id);

    try {
      const res = await fetch(
          `${API_URL}/api/admin/dishes/${apiDishId}/availability`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ availability_status: nextStatus }),
          },
      );

      const data = await parseJsonResponse(res, t);
      const updatedStatus = data.dish?.availability_status ?? nextStatus;
      const updatedIsAvailable =
          data.dish?.is_available ?? updatedStatus === "available";

      setDishes((prev) =>
          prev.map((d) =>
              d.id === dish.id
                  ? {
                    ...d,
                    ...(data.dish || {}),
                    id: dish.id,
                    availability_status: updatedStatus,
                    is_available: updatedIsAvailable,
                  }
                  : d,
          ),
      );

      if (editingId === dish.id) {
        setEditDraft((prev) => ({
          ...prev,
          availabilityStatus: updatedStatus,
        }));
      }

      setSuccessMsg(
          data.message ||
          `Zmieniono status dania „${dish.name}” na: ${getAvailabilityLabel(updatedStatus)}.`,
      );
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(
          err.message || "Nie udało się zmienić statusu dostępności dania.",
      );
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleEditSave = async (e, dish) => {
    e.preventDefault();
    setEditError(null);
    setError(null);
    setSuccessMsg(null);

    const nameTrimmed = String(editDraft.name || "").trim();
    if (!nameTrimmed || nameTrimmed.length > 100) {
      setEditError(t("admin.errDishName"));
      return;
    }

    if (!editDraft.categoryId) {
      setEditError(t("admin.errDishCategory"));
      return;
    }

    const priceTrimmed = String(editDraft.price || "").trim();
    if (!/^\d+[.,]\d{2}$/.test(priceTrimmed)) {
      setEditError(t("admin.errDishPriceFormat"));
      return;
    }

    const parsedPrice = Number(priceTrimmed.replace(",", "."));
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setEditError(t("admin.errDishPricePositive"));
      return;
    }

    const descTrimmed = String(editDraft.description || "").trim();
    if (!descTrimmed) {
      setEditError(t("admin.errDishDesc"));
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
        availability_status: editDraft.availabilityStatus,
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

      const data = await parseJsonResponse(res, t);
      const selectedCat = categories.find(
          (c) => Number(c.id) === Number(editDraft.categoryId),
      );

      const nextStatus =
          data.dish?.availability_status ?? editDraft.availabilityStatus;

      const mergedDish = {
        ...dish,
        ...(data.dish || {}),
        id: dish.id,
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
        availability_status: nextStatus,
        is_available: data.dish?.is_available ?? nextStatus === "available",
        image_url: data.dish?.image_url ?? dish.image_url,
      };

      setDishes((prev) =>
          sortDishesList(prev.map((d) => (d.id === dish.id ? mergedDish : d))),
      );
      ensureDynamicDishesTranslated([mergedDish]);
      setEditingId(null);
      setSuccessMsg(t("admin.editSaveSuccess", { name: mergedDish.name }));
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setEditError(err.message || t("admin.editSaveError"));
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
      setError(t("admin.invalidImageFormat"));
      e.target.value = "";
      return;
    }

    if (file.size > 6 * 1024 * 1024) {
      setError(t("admin.maxImageSize"));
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
      setError(t("admin.fileReadError"));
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
      setError(t("admin.errDishPriceFormat"));
      return;
    }

    if (!String(newDescription || "").trim()) {
      setError(t("admin.errDishDesc"));
      return;
    }

    if (!newImageData) {
      setError(t("admin.errDishImage"));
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
          availability_status: newAvailabilityStatus,
          image_data: newImageData,
        }),
      });

      const data = await parseJsonResponse(res, t);
      if (data.dish) {
        setDishes((prev) => sortDishesList([...prev, data.dish]));
        ensureDynamicDishesTranslated([data.dish]);
      }

      setNewName("");
      setNewPrice("");
      setNewDescription("");
      setNewTag("");
      setNewAvailabilityStatus("available");
      clearSelectedImage();
      setSuccessMsg(t("admin.addSuccess"));
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || t("admin.addError"));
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

      await parseJsonResponse(res, t);
      setDishes((prev) => prev.filter((d) => d.id !== dishId));
      if (editingId === dishId) {
        setEditingId(null);
      }
      setConfirmDeleteId(null);
      setSuccessMsg(t("admin.deleteSuccess"));
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || t("admin.deleteError"));
    } finally {
      setDeletingId(null);
    }
  };

  const currencyLabel = t("common.currency");

  return (
      <div className="admin-dishes">
        <div className="cart-planning__toggle" style={{ marginBottom: "1rem" }}>
          <button
              type="button"
              className={`toggle-btn ${menuScope === "regular" ? "active" : ""}`}
              onClick={() => handleScopeChange("regular")}
          >
            {t("admin.regularScope")}
          </button>
          <button
              type="button"
              className={`toggle-btn ${menuScope === "kids" ? "active" : ""}`}
              onClick={() => handleScopeChange("kids")}
          >
            {t("admin.kidsScope")}
          </button>
        </div>

        {loading ? (
            <p className="admin-settings-modal__loading">
              {t("admin.dishesLoading")}
            </p>
        ) : (
            <>
              <form onSubmit={handleAddDish} className="admin-dishes__add-box">
                <h3 className="admin-dishes__section-title">
                  {menuScope === "kids"
                      ? t("admin.addSectionKids")
                      : t("admin.addSectionRegular")}
                </h3>

                <div className="admin-dishes__grid-2">
                  <div className="cart-planning__group">
                    <label htmlFor="admin-dish-name">
                      {t("admin.dishNameLabel")}
                    </label>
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
                    <label htmlFor="admin-dish-cat">
                      {t("admin.categoryLabel")}
                    </label>
                    <select
                        id="admin-dish-cat"
                        value={newCategoryId}
                        onChange={(e) => setNewCategoryId(e.target.value)}
                        required
                    >
                      {categories.length === 0 && (
                          <option value="">{t("admin.noCategories")}</option>
                      )}
                      {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {translateCategoryName(cat.name, t)}
                          </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="admin-dishes__grid-2">
                  <div className="cart-planning__group">
                    <label htmlFor="admin-dish-price">
                      {t("admin.priceLabel")}
                    </label>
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
                    <label htmlFor="admin-dish-tag">{t("admin.tagLabel")}</label>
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
                  <label htmlFor="admin-dish-status">Status dostępności</label>
                  <select
                      id="admin-dish-status"
                      value={newAvailabilityStatus}
                      onChange={(e) => setNewAvailabilityStatus(e.target.value)}
                  >
                    {AVAILABILITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                    ))}
                  </select>
                </div>

                <div className="cart-planning__group">
                  <label htmlFor="admin-dish-img">
                    {t("admin.imageRequiredLabel")}
                  </label>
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
                      {t("admin.chooseFile")}
                    </label>

                    {newImageData ? (
                        <div className="admin-dishes__preview">
                          <img
                              src={newImageData}
                              alt={t("admin.dishPreviewAlt")}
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
                              aria-label={t("admin.clearImageAria")}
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
                  <label htmlFor="admin-dish-desc">{t("admin.descLabel")}</label>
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
                  {addingDish ? t("admin.adding") : t("admin.addBtn")}
                </button>
              </form>

              {error && <p className="cart-planning__error">{error}</p>}
              {successMsg && (
                  <p className="admin-settings-modal__success">{successMsg}</p>
              )}
              <h3
                  className="admin-dishes__section-title"
                  style={{ marginTop: "1.25rem" }}
              >
                {menuScope === "kids"
                    ? t("admin.listHeadingKids", { count: dishes.length })
                    : t("admin.listHeadingRegular", { count: dishes.length })}
              </h3>

              <div className="admin-dishes__list">
                {dishes.map((dish) => {
                  const isEditing = editingId === dish.id;
                  const isConfirming = confirmDeleteId === dish.id;
                  const dishStatus = getNormalizedAvailabilityStatus(dish);
                  const isUnavailable = dishStatus !== "available";
                  const previewSrc = isEditing
                      ? editDraft.imageData || resolveAdminImageUrl(dish.image_url)
                      : resolveAdminImageUrl(dish.image_url);

                  return (
                      <div
                          key={dish.id}
                          className={`admin-dish-card ${isEditing ? "is-editing" : ""} ${isUnavailable ? "is-unavailable" : ""}`}
                      >
                        <div className="admin-dish-row">
                          <div className="admin-dish-row__lead">
                            {dish.image_url && (
                                <img
                                    src={resolveAdminImageUrl(dish.image_url)}
                                    alt={translateDishName(dish.name)}
                                    className="admin-dish-row__thumb"
                                />
                            )}
                            <div className="admin-dish-row__info">
                              <div className="admin-dish-row__title-line">
                                <strong className="admin-dish-row__name">
                                  {translateDishName(dish.name)}
                                </strong>
                                {dish.tag && (
                                    <span className="admin-dish-row__tag">
                              {translateTag(dish.tag, t)}
                            </span>
                                )}
                                {isUnavailable && (
                                    <span
                                        className={`admin-dish-row__status-badge admin-dish-row__status-badge--${dishStatus}`}
                                    >
                              {getAvailabilityLabel(dishStatus)}
                            </span>
                                )}
                              </div>
                              <span className="admin-dish-row__cat">
                          {translateCategoryName(dish.category_name, t)} ·{" "}
                                {Number(dish.price).toFixed(2)} {currencyLabel}
                        </span>
                            </div>
                          </div>

                          <div className="admin-dish-row__controls">
                            <select
                                className={`admin-dish-row__status-select admin-dish-row__status-select--${dishStatus}`}
                                aria-label={`Status dostępności dla ${dish.name}`}
                                value={dishStatus}
                                disabled={updatingStatusId === dish.id}
                                onChange={(e) =>
                                    handleQuickStatusChange(dish, e.target.value)
                                }
                            >
                              {AVAILABILITY_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                              ))}
                            </select>

                            <button
                                type="button"
                                className={`admin-dish-row__edit-btn ${isEditing ? "is-active" : ""}`}
                                onClick={() => openEditDish(dish)}
                            >
                              {isEditing ? t("common.close") : t("common.edit")}
                            </button>

                            {isConfirming ? (
                                <div className="admin-dish-row__confirm">
                                  <button
                                      type="button"
                                      className="admin-dish-row__delete-confirm"
                                      disabled={deletingId === dish.id}
                                      onClick={() => handleDeleteDish(dish.id)}
                                  >
                                    {deletingId === dish.id
                                        ? "..."
                                        : t("common.confirm")}
                                  </button>
                                  <button
                                      type="button"
                                      className="admin-dish-row__delete-cancel"
                                      disabled={deletingId === dish.id}
                                      onClick={() => setConfirmDeleteId(null)}
                                      aria-label={t("admin.cancelDeleteAria")}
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
                                  {t("common.delete")}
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
                                    {t("admin.dishNameLabel")}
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
                                    {t("admin.categoryLabel")}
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
                                          {translateCategoryName(cat.name, t)}
                                        </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                              <div className="admin-dishes__grid-2">
                                <div className="cart-planning__group">
                                  <label htmlFor={`edit-dish-price-${dish.id}`}>
                                    {t("admin.priceLabel")}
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
                                    {t("admin.tagLabel")}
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
                                <label htmlFor={`edit-dish-status-${dish.id}`}>
                                  Status dostępności
                                </label>
                                <select
                                    id={`edit-dish-status-${dish.id}`}
                                    value={editDraft.availabilityStatus}
                                    onChange={(e) =>
                                        setEditDraft((prev) => ({
                                          ...prev,
                                          availabilityStatus: e.target.value,
                                        }))
                                    }
                                >
                                  {AVAILABILITY_OPTIONS.map((opt) => (
                                      <option key={opt.value} value={opt.value}>
                                        {opt.label}
                                      </option>
                                  ))}
                                </select>
                              </div>

                              <div className="cart-planning__group">
                                <label htmlFor={`edit-dish-img-${dish.id}`}>
                                  {t("admin.imageLabel")}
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
                                    {t("admin.changeFile")}
                                  </label>

                                  <div className="admin-dishes__preview">
                                    {previewSrc && (
                                        <img
                                            src={previewSrc}
                                            alt={t("admin.dishPreviewAlt")}
                                            className="admin-dishes__preview-img"
                                        />
                                    )}
                                    <span
                                        className="admin-dishes__file-name"
                                        title={editDraft.imageName || dish.image_url || ""}
                                    >
                              {editDraft.imageData
                                  ? editDraft.imageName
                                  : t("admin.currentImage")}
                            </span>
                                    {editDraft.imageData && (
                                        <button
                                            type="button"
                                            className="admin-dishes__file-clear"
                                            onClick={clearEditImage}
                                            aria-label={t("admin.restoreImageAria")}
                                            title={t("admin.restoreImageAria")}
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
                                  {t("admin.descLabel")}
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
                                  {t("common.cancel")}
                                </button>
                                <button
                                    type="submit"
                                    className="cart-sidebar__submit-btn admin-dishes__add-btn admin-dish-edit__save"
                                    disabled={savingId === dish.id}
                                >
                                  {savingId === dish.id
                                      ? t("common.saving")
                                      : t("admin.saveChanges")}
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
            {t("common.close")}
          </button>
        </div>
      </div>
  );
}

function DiscountsManagerTab({ token, onClose }) {
  const { t, i18n } = useTranslation();
  const [dishes, setDishes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedDiscountIds, setSelectedDiscountIds] = useState([]);
  const [discountType, setDiscountType] = useState("percent");
  const [discountValue, setDiscountValue] = useState("15");
  const [expiresAt, setExpiresAt] = useState("");
  const [savingDiscount, setSavingDiscount] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const loadAllDishes = async () => {
    try {
      const [mainRes, childRes] = await Promise.all([
        fetch(`${API_URL}/api/dishes`),
        fetch(`${API_URL}/api/child-dishes`),
      ]);
      const mainData = mainRes.ok ? await mainRes.json() : [];
      const childData = childRes.ok ? await childRes.json() : [];
      const combined = [
        ...(Array.isArray(mainData) ? mainData : []).map((d) => ({
          ...d,
          uid: Number(d.id),
          is_kids_dish: false,
        })),
        ...(Array.isArray(childData) ? childData : []).map((d) => ({
          ...d,
          uid: -Math.abs(Number(d.id)),
          is_kids_dish: true,
        })),
      ];
      setDishes(combined);
      ensureDynamicDishesTranslated(combined);
    } catch {
      setError(t("common.serverError"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllDishes();
  }, []);

  const discountedDishes = dishes.filter(
      (d) =>
          d.promo_price !== null &&
          Number(d.promo_price) > 0 &&
          Number(d.promo_price) < Number(d.price),
  );

  const toggleDiscountSelection = (uid) => {
    setError(null);
    setSuccessMsg(null);
    setSelectedDiscountIds((prev) =>
        prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handleSelectAllDiscounts = () => {
    if (selectedDiscountIds.length === dishes.length) {
      setSelectedDiscountIds([]);
    } else {
      setSelectedDiscountIds(dishes.map((d) => d.uid));
    }
  };

  const handleApplyBulkDiscount = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (selectedDiscountIds.length === 0) {
      setError(t("adminDiscounts.errSelectDish"));
      return;
    }

    const val = Number(String(discountValue).replace(",", "."));
    if (Number.isNaN(val) || val <= 0) {
      setError(t("adminDiscounts.errInvalidValue"));
      return;
    }
    if (discountType === "percent" && val >= 100) {
      setError(t("adminDiscounts.errMaxPercent"));
      return;
    }

    const appliedCount = selectedDiscountIds.length;
    setSavingDiscount(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/dishes/bulk-discount`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          dishIds: selectedDiscountIds,
          discountType,
          discountValue: val,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      });
      await parseJsonResponse(res, t);
      setSuccessMsg(
          t("adminDiscounts.discountSuccess", { count: appliedCount }),
      );
      setSelectedDiscountIds([]);
      setExpiresAt("");
      await loadAllDishes();
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || t("adminDiscounts.errSave"));
    } finally {
      setSavingDiscount(false);
    }
  };

  const handleRemoveDiscount = async (uid) => {
    setError(null);
    setSuccessMsg(null);
    setSavingDiscount(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/dishes/${uid}/discount`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      await parseJsonResponse(res, t);
      setSuccessMsg(t("adminDiscounts.discountRemoved"));
      await loadAllDishes();
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message || t("adminDiscounts.errRemove"));
    } finally {
      setSavingDiscount(false);
    }
  };

  if (loading) {
    return (
        <p className="admin-settings-modal__loading">
          {t("admin.dishesLoading")}
        </p>
    );
  }

  const currencyLabel = t("common.currency");
  return (
      <form onSubmit={handleApplyBulkDiscount} className="admin-settings-form">
        <div className="admin-hours-list" style={{ gap: "0.85rem" }}>
          <div className="cart-planning__group" style={{ marginBottom: 0 }}>
            <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "0.4rem",
                }}
            >
              <label style={{ margin: 0 }}>
                {t("adminDiscounts.selectDishesLabel", {
                  count: selectedDiscountIds.length,
                })}
              </label>
              <button
                  type="button"
                  onClick={handleSelectAllDiscounts}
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
                {selectedDiscountIds.length === dishes.length
                    ? t("adminDiscounts.deselectAll")
                    : t("adminDiscounts.selectAll")}
              </button>
            </div>

            <div className="admin-discount-list">
              {dishes.some((d) => !d.is_kids_dish) && (
                  <>
                    <div className="admin-discount-group-header">
                      {t("adminDiscounts.groupMain")}
                    </div>
                    {dishes
                        .filter((d) => !d.is_kids_dish)
                        .map((dish) => {
                          const checked = selectedDiscountIds.includes(dish.uid);
                          const dishStatus = getNormalizedAvailabilityStatus(dish);
                          return (
                              <label
                                  key={dish.uid}
                                  className={`admin-discount-item ${checked ? "is-checked" : ""}`}
                              >
                                <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleDiscountSelection(dish.uid)}
                                />
                                <span className="admin-discount-item__name">
                          {translateDishName(dish.name)}
                                  {dishStatus !== "available" && (
                                      <small style={{ color: "var(--muted)", marginLeft: "0.35rem" }}>
                                        ({getAvailabilityLabel(dishStatus)})
                                      </small>
                                  )}
                        </span>
                                <span className="admin-discount-item__price">
                          {Number(dish.price).toFixed(2)} {currencyLabel}
                        </span>
                              </label>
                          );
                        })}
                  </>
              )}

              {dishes.some((d) => d.is_kids_dish) && (
                  <>
                    <div className="admin-discount-group-header">
                      {t("adminDiscounts.groupKids")}
                    </div>
                    {dishes
                        .filter((d) => d.is_kids_dish)
                        .map((dish) => {
                          const checked = selectedDiscountIds.includes(dish.uid);
                          const dishStatus = getNormalizedAvailabilityStatus(dish);
                          return (
                              <label
                                  key={dish.uid}
                                  className={`admin-discount-item ${checked ? "is-checked" : ""}`}
                              >
                                <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleDiscountSelection(dish.uid)}
                                />
                                <span className="admin-discount-item__name">
                          {translateDishName(dish.name)}
                                  {dishStatus !== "available" && (
                                      <small style={{ color: "var(--muted)", marginLeft: "0.35rem" }}>
                                        ({getAvailabilityLabel(dishStatus)})
                                      </small>
                                  )}
                        </span>
                                <span className="admin-discount-item__price">
                          {Number(dish.price).toFixed(2)} {currencyLabel}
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
              <label htmlFor="discount-type">
                {t("adminDiscounts.discountTypeLabel")}
              </label>
              <select
                  id="discount-type"
                  value={discountType}
                  onChange={(e) => {
                    setDiscountType(e.target.value);
                    setDiscountValue(e.target.value === "percent" ? "15" : "");
                  }}
              >
                <option value="percent">{t("adminDiscounts.typePercent")}</option>
                <option value="fixed">{t("adminDiscounts.typeFixed")}</option>
              </select>
            </div>

            <div className="cart-planning__group" style={{ marginBottom: 0 }}>
              <label htmlFor="discount-value">
                {discountType === "percent"
                    ? t("adminDiscounts.discountValuePercent")
                    : t("adminDiscounts.discountValueFixed")}
              </label>
              <input
                  id="discount-value"
                  type="number"
                  step={discountType === "percent" ? "1" : "0.01"}
                  min="1"
                  max={discountType === "percent" ? "99" : undefined}
                  placeholder={
                    discountType === "percent"
                        ? t("adminDiscounts.placeholderPercent")
                        : t("adminDiscounts.placeholderFixed")
                  }
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  required
              />
            </div>
          </div>
          <div className="cart-planning__group" style={{ marginBottom: 0 }}>
            <label htmlFor="discount-expires">
              {t("adminDiscounts.expiresLabel")}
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
                <label
                    style={{
                      display: "block",
                      fontSize: "0.78rem",
                      color: "var(--muted)",
                      marginBottom: "0.4rem",
                    }}
                >
                  {t("adminDiscounts.activePromosLabel", {
                    count: discountedDishes.length,
                  })}
                </label>
                <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "0.45rem",
                      maxHeight: "145px",
                      overflowY: "auto",
                    }}
                >
                  {discountedDishes.map((dish) => {
                    const dishStatus = getNormalizedAvailabilityStatus(dish);
                    return (
                        <div
                            key={dish.uid}
                            className="admin-hours-row"
                            style={{ padding: "0.45rem 0.75rem" }}
                        >
                          <div>
                      <span
                          className="admin-hours-row__name"
                          style={{ fontSize: "0.84rem", display: "block" }}
                      >
                        {translateDishName(dish.name)}
                        {dishStatus !== "available" && (
                            <small style={{ color: "var(--muted)", marginLeft: "0.35rem" }}>
                              ({getAvailabilityLabel(dishStatus)})
                            </small>
                        )}
                      </span>
                            {dish.promo_expires_at && (
                                <small
                                    style={{ fontSize: "0.72rem", color: "var(--muted)" }}
                                >
                                  {t("adminDiscounts.expiresAt", {
                                    date: new Date(dish.promo_expires_at).toLocaleString(
                                        i18n.language === "en" ? "en-GB" : "pl-PL",
                                        {
                                          day: "2-digit",
                                          month: "2-digit",
                                          year: "numeric",
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        },
                                    ),
                                  })}
                                </small>
                            )}
                          </div>
                          <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "0.6rem",
                              }}
                          >
                      <span style={{ fontSize: "0.82rem" }}>
                        <del style={{ color: "var(--muted)" }}>
                          {Number(dish.price).toFixed(2)} {currencyLabel}
                        </del>{" "}
                        <strong style={{ color: "var(--burgundy)" }}>
                          {Number(dish.promo_price).toFixed(2)} {currencyLabel}
                        </strong>
                      </span>
                            <button
                                type="button"
                                onClick={() => handleRemoveDiscount(dish.uid)}
                                disabled={savingDiscount}
                                className="admin-settings-modal__cancel"
                                style={{
                                  padding: "0.25rem 0.6rem",
                                  fontSize: "0.74rem",
                                }}
                            >
                              {t("adminDiscounts.removeBtn")}
                            </button>
                          </div>
                        </div>
                    );
                  })}
                </div>
              </div>
          )}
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
              disabled={savingDiscount}
          >
            {t("common.close")}
          </button>
          <button
              type="submit"
              className="cart-sidebar__submit-btn admin-settings-modal__save"
              disabled={savingDiscount}
          >
            {savingDiscount
                ? t("common.saving")
                : t("adminDiscounts.activateBtn")}
          </button>
        </div>
      </form>
  );
}


// --- NOWY KOD START: Zakładka zarządzania kodami rabatowymi ---
function PromoCodesManagerTab({ token, onClose }) {
  const { t } = useTranslation();
  const [promoCodes, setPromoCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState("percent");
  const [discountValue, setDiscountValue] = useState("10");
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  // --- NOWY KOD START: Usuwanie nieaktywnego kodu ---
  const [deletingId, setDeletingId] = useState(null);

  const handleDeleteCode = async (promoItem) => {
    if (promoItem.is_active) return;
    setError(null);
    setSuccessMsg(null);
    setDeletingId(promoItem.id);

    try {
      const res = await fetch(`${API_URL}/api/admin/promo-codes/${promoItem.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      await parseJsonResponse(res, t);
      setPromoCodes((prev) => prev.filter((item) => item.id !== promoItem.id));
      setSuccessMsg(t("adminPromo.deletedSuccess", { code: promoItem.code }));
    } catch (err) {
      setError(err.message || t("adminPromo.deleteError"));
    } finally {
      setDeletingId(null);
    }
  };
  // --- NOWY KOD KONIEC ---

  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const fetchPromoCodes = async () => {
    try {
      const res = await fetch(`${API_URL}/api/admin/promo-codes`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonResponse(res, t);
      setPromoCodes(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || t("common.serverError"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPromoCodes();
  }, []);

  const handleCreateCode = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch(`${API_URL}/api/admin/promo-codes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          discountType,
          discountValue,
        }),
      });
      const data = await parseJsonResponse(res, t);
      if (data.promoCode) {
        setPromoCodes((prev) => [data.promoCode, ...prev]);
      }
      setCode("");
      setDiscountValue(discountType === "percent" ? "10" : "20");
      setSuccessMsg(data.message || t("adminPromo.createdSuccess"));
    } catch (err) {
      setError(err.message || t("adminPromo.createError"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleCode = async (promoId) => {
    setError(null);
    setSuccessMsg(null);
    setTogglingId(promoId);

    try {
      const res = await fetch(`${API_URL}/api/admin/promo-codes/${promoId}/toggle`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonResponse(res, t);
      if (data.promoCode) {
        setPromoCodes((prev) =>
          prev.map((item) => (item.id === promoId ? data.promoCode : item))
        );
      }
            if (data.promoCode) {
        setSuccessMsg(
          t(
            data.promoCode.is_active
              ? "adminPromo.activatedSuccess"
              : "adminPromo.deactivatedSuccess",
            { code: data.promoCode.code }
          )
        );
      }

    } catch (err) {
      setError(err.message || t("adminPromo.toggleError"));
    } finally {
      setTogglingId(null);
    }
  };

  if (loading) {
    return (
      <p className="admin-settings-modal__loading">
        {t("adminPromo.loading")}
      </p>
    );
  }

return (
    <div className="admin-settings-form">
      <form onSubmit={handleCreateCode} className="admin-dishes__add-box">
        <h3 className="admin-dishes__section-title">{t("adminPromo.addSection")}</h3>

        <div className="admin-dishes__grid-2">
          <div className="cart-planning__group">
            <label htmlFor="promo-code-input">{t("adminPromo.codeLabel")}</label>
            <input
              id="promo-code-input"
              type="text"
              placeholder={t("adminPromo.codePlaceholder")}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={30}
              required
            />
          </div>

          <div className="cart-planning__group">
            <label htmlFor="promo-code-type">{t("adminPromo.typeLabel")}</label>
            <select
              id="promo-code-type"
              value={discountType}
              onChange={(e) => {
                const next = e.target.value;
                setDiscountType(next);
                setDiscountValue(next === "percent" ? "10" : "20");
              }}
            >
              <option value="percent">{t("adminPromo.typePercent")}</option>
              <option value="fixed">{t("adminPromo.typeFixed")}</option>
            </select>
          </div>
        </div>

        <div className="cart-planning__group" style={{ marginBottom: "0.75rem" }}>
          <label htmlFor="promo-code-val">
            {discountType === "percent" ? t("adminPromo.valuePercentLabel") : t("adminPromo.valueFixedLabel")}
          </label>
          <input
            id="promo-code-val"
            type="number"
            step={discountType === "percent" ? "1" : "0.01"}
            min="1"
            max={discountType === "percent" ? "90" : undefined}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            required
          />
        </div>

        <button
          type="submit"
          className="cart-sidebar__submit-btn admin-dishes__add-btn"
          disabled={submitting}
        >
          {submitting ? t("adminPromo.savingBtn") : t("adminPromo.createBtn")}
        </button>
      </form>

      {error && <p className="cart-planning__error">{error}</p>}
      {successMsg && <p className="admin-settings-modal__success">{successMsg}</p>}

      <h3 className="admin-dishes__section-title" style={{ marginTop: "1.25rem" }}>
        {t("adminPromo.listTitle", { count: promoCodes.length })}
      </h3>

      {promoCodes.length === 0 ? (
        <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
          {t("adminPromo.emptyList")}
        </p>
      ) : (
        <div className="admin-hours-list" style={{ maxHeight: "220px", overflowY: "auto" }}>
          {promoCodes.map((item) => (
            <div
              key={item.id}
              className={`admin-hours-row ${item.is_active ? "" : "is-closed"}`}
              style={{ padding: "0.55rem 0.75rem" }}
            >
              <div>
                <strong style={{ letterSpacing: "0.04em", marginRight: "0.5rem" }}>
                  {item.code}
                </strong>
                <span style={{ fontSize: "0.84rem", color: "var(--burgundy)", fontWeight: 600 }}>
                  {item.discount_type === "percent"
                    ? `-${Number(item.discount_value)}%`
                    : `-${Number(item.discount_value).toFixed(2)} zł`}
                </span>
                <span
                  style={{
                    marginLeft: "0.6rem",
                    fontSize: "0.75rem",
                    color: item.is_active ? "#2e7d32" : "var(--muted)",
                  }}
                >
                  ({item.is_active ? t("adminPromo.statusActive") : t("adminPromo.statusInactive")})
                </span>
              </div>

              <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                <button
                  type="button"
                  className="admin-settings-modal__cancel"
                  style={{ padding: "0.3rem 0.7rem", fontSize: "0.76rem" }}
                  disabled={togglingId === item.id || deletingId === item.id}
                  onClick={() => handleToggleCode(item.id)}
                >
                  {togglingId === item.id
                    ? "..."
                    : item.is_active
                    ? t("adminPromo.deactivateBtn")
                    : t("adminPromo.activateBtn")}
                </button>

                {!item.is_active && (
                  <button
                    type="button"
                    className="admin-settings-modal__cancel"
                    style={{
                      padding: "0.3rem 0.7rem",
                      fontSize: "0.76rem",
                      color: "var(--error-text)",
                      borderColor: "rgba(179, 38, 30, 0.4)",
                    }}
                    disabled={togglingId === item.id || deletingId === item.id}
                    onClick={() => handleDeleteCode(item)}
                  >
                    {deletingId === item.id ? "..." : t("adminPromo.deleteBtn")}
                  </button>
                )}
              </div>

            </div>
          ))}
        </div>
      )}

      <div className="admin-settings-modal__actions">
        <button
          type="button"
          className="admin-settings-modal__cancel"
          onClick={onClose}
        >
          {t("common.close")}
        </button>
      </div>
    </div>
  );
}
// --- NOWY KOD KONIEC ---


function AdminSettingsDialog({ token, onClose }) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState("hours"); // 'hours' | 'dishes' | 'discounts'

  return (
      <div className="cart-overlay admin-modal-overlay" onClick={onClose}>
        <div
            className={`admin-settings-modal ${activeTab !== "hours" ? "admin-settings-modal--wide" : ""}`}
            onClick={(e) => e.stopPropagation()}
        >
          <button
              type="button"
              className="admin-settings-modal__close"
              onClick={onClose}
              aria-label={t("admin.closeAria")}
          >
            ×
          </button>

          <p className="eyebrow" style={{ marginBottom: "0.3rem" }}>
            {t("admin.eyebrow")}
          </p>
          <h2 className="admin-settings-modal__title">
            {activeTab === "hours"
                ? t("admin.titleHours")
                : activeTab === "dishes"
                    ? t("admin.titleMenu")
                    : activeTab === "discounts"
                        ? t("adminDiscounts.title")
                        : t("adminPromo.title")}
          </h2>

          <div
              className="cart-planning__toggle"
              style={{ margin: "1rem 0 1.25rem", flexWrap: "wrap" }}
          >
            <button
                type="button"
                className={`toggle-btn ${activeTab === "hours" ? "active" : ""}`}
                onClick={() => setActiveTab("hours")}
            >
              {t("admin.tabHours")}
            </button>
            <button
                type="button"
                className={`toggle-btn ${activeTab === "dishes" ? "active" : ""}`}
                onClick={() => setActiveTab("dishes")}
            >
              {t("admin.tabMenu")}
            </button>
            <button
                type="button"
                className={`toggle-btn ${activeTab === "discounts" ? "active" : ""}`}
                onClick={() => setActiveTab("discounts")}
            >
              {t("adminDiscounts.tabShort")}
            </button>
            <button
                type="button"
                className={`toggle-btn ${activeTab === "promoCodes" ? "active" : ""}`}
                onClick={() => setActiveTab("promoCodes")}
            >
              {t("adminPromo.tabShort")}
            </button>
          </div>

          <hr style={{ margin: "0 0 18px" }} />

          {activeTab === "hours" ? (
              <OpeningHoursTab token={token} onClose={onClose} />
          ) : activeTab === "dishes" ? (
              <DishesManagerTab token={token} onClose={onClose} />
          ) : activeTab === "discounts" ? (
              <DiscountsManagerTab token={token} onClose={onClose} />
          ) : (
              <PromoCodesManagerTab token={token} onClose={onClose} />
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