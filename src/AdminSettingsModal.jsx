import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "./AuthContext";

const API_URL = "http://localhost:4000";

const ALL_DAYS = [
  { key: "mon", label: "Poniedziałek" },
  { key: "tue", label: "Wtorek" },
  { key: "wed", label: "Środa" },
  { key: "thu", label: "Czwartek" },
  { key: "fri", label: "Piątek" },
  { key: "sat", label: "Sobota" },
  { key: "sun", label: "Niedziela" },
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
  const { t, i18n } = useTranslation();
  const { isAdmin, isAdminSettingsOpen, setIsAdminSettingsOpen, token } = useAuth();
  const [activeTab, setActiveTab] = useState("hours"); // 'hours' | 'add' | 'delete' | 'discounts'

  // Wspólne stany komunikatów i ładowania
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // 1. Stany godzin otwarcia
  const [schedule, setSchedule] = useState([]);
  const [savingHours, setSavingHours] = useState(false);

  // 2. Stany listy dań i kategorii
  const [dishes, setDishes] = useState([]);
  const [mainCategories, setMainCategories] = useState([]);
  const [childCategories, setChildCategories] = useState([]);

  // 3. Stany dodawania nowej potrawy
  const [newTarget, setNewTarget] = useState("main"); // 'main' | 'kids'
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newTag, setNewTag] = useState("");
  const [newCategoryId, setNewCategoryId] = useState("");
  const [customCategoryName, setCustomCategoryName] = useState("");
  const [newIsAvailable, setNewIsAvailable] = useState(true);
  const [newImageFile, setNewImageFile] = useState(null);
  const [newImagePreview, setNewImagePreview] = useState(null);
  const [savingAdd, setSavingAdd] = useState(false);

  // 4. Stany usuwania potrawy
  const [deleteDishUid, setDeleteDishUid] = useState("");
  const [savingDelete, setSavingDelete] = useState(false);

  // 5. Stany masowych zniżek
  const [selectedDishIds, setSelectedDishIds] = useState([]);
  const [discountType, setDiscountType] = useState("percent");
  const [discountValue, setDiscountValue] = useState("15");
  const [expiresAt, setExpiresAt] = useState("");
  const [savingDiscount, setSavingDiscount] = useState(false);
  const refreshAllData = async () => {
    try {
      const [mainRes, childRes, catRes, childCatRes] = await Promise.all([
        fetch(`${API_URL}/api/dishes`),
        fetch(`${API_URL}/api/child-dishes`),
        fetch(`${API_URL}/api/categories`),
        fetch(`${API_URL}/api/child-categories`),
      ]);
      const mainData = mainRes.ok ? await mainRes.json() : [];
      const childData = childRes.ok ? await childRes.json() : [];
      const cats = catRes.ok ? await catRes.json() : [];
      const childCats = childCatRes.ok ? await childCatRes.json() : [];

      const combined = mapAllDishes(mainData, childData);
      setDishes(combined);
      setMainCategories(Array.isArray(cats) ? cats : []);
      setChildCategories(Array.isArray(childCats) ? childCats : []);

      if (combined.length > 0 && !deleteDishUid) {
        setDeleteDishUid(String(combined.at(0).uid));
      }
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
      fetch(`${API_URL}/api/categories`).then((res) => res.json()).catch(() => []),
      fetch(`${API_URL}/api/child-categories`).then((res) => res.json()).catch(() => []),
    ])
      .then(([hoursData, mainData, childData, cats, childCats]) => {
        const rows = Array.isArray(hoursData) ? hoursData : [];
        const mergedSchedule = ALL_DAYS.map((dayObj, idx) => {
          const matched = rows.find(
            (r) =>
              String(r.days_label || "").trim().toLowerCase() ===
              dayObj.label.toLowerCase()
          );
          const closed = !matched || !matched.open_time || !matched.close_time;
          return {
            id: matched ? matched.id : `virtual-${idx + 1}`,
            day_key: dayObj.key,
            days_label: matched ? matched.days_label : dayObj.label,
            display_order: matched?.display_order ?? idx + 1,
            is_closed: closed,
            open_time: matched?.open_time ? String(matched.open_time).slice(0, 5) : "17:00",
            close_time: matched?.close_time ? String(matched.close_time).slice(0, 5) : "22:00",
          };
        });
        setSchedule(mergedSchedule);

        const combined = mapAllDishes(mainData, childData);
        setDishes(combined);
        setMainCategories(Array.isArray(cats) ? cats : []);
        setChildCategories(Array.isArray(childCats) ? childCats : []);
        if (Array.isArray(cats) && cats.length > 0) {
          setNewCategoryId(String(cats.at(0).id));
        }
        if (combined.length > 0) {
          setDeleteDishUid(String(combined.at(0).uid));
        }
      })
      .catch(() => {
        setError(t("adminDiscounts.fetchError"));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [isAdminSettingsOpen, isAdmin, t]);

  if (!isAdminSettingsOpen || !isAdmin) return null;

  const isAnySaving = savingHours || savingAdd || savingDelete || savingDiscount;
  const getDayLabel = (row) => t(`adminDiscounts.days.${row.day_key}`);

  const handleClose = () => {
    if (isAnySaving) return;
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

  const handleSaveHours = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    for (const row of schedule) {
      if (!row.is_closed) {
        if (!row.open_time || !row.close_time) {
          setError(t("adminDiscounts.errMissingTimes", { day: getDayLabel(row) }));
          return;
        }
        if (row.open_time >= row.close_time) {
          setError(t("adminDiscounts.errTimeOrder", { day: getDayLabel(row) }));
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

    setSavingHours(true);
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
      if (!res.ok) throw new Error(data.error || t("adminDiscounts.saveError"));

      setSuccess(t("adminDiscounts.saveSuccess"));
      window.dispatchEvent(new Event("opening-hours-updated"));
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingHours(false);
    }
  };
  const handleImageFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setNewImageFile(null);
      setNewImagePreview(null);
      return;
    }
    setNewImageFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setNewImagePreview(reader.result);
    reader.readAsDataURL(file);
  };

  const handleAddDish = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const isCreatingCategory = newCategoryId === "__new__";
    const resolvedCategory = isCreatingCategory ? customCategoryName.trim() : newCategoryId;

    if (!newName.trim() || !newPrice || !resolvedCategory || !newImageFile) {
      setError(t("adminDiscounts.errAddRequired"));
      return;
    }

    const formData = new FormData();
    formData.append("targetMenu", newTarget);
    formData.append("name", newName.trim());
    formData.append("description", newDescription.trim());
    formData.append("price", String(newPrice).replace(",", "."));
    formData.append("tag", newTag.trim());
    formData.append("is_available", String(newIsAvailable));
    formData.append("image", newImageFile);

    if (isCreatingCategory) {
      formData.append("new_category_name", customCategoryName.trim());
    } else {
      formData.append("category_id", newCategoryId);
    }

    setSavingAdd(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/dishes`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("adminDiscounts.errAddSave"));

      setSuccess(t("adminDiscounts.addSuccess"));
      setNewName("");
      setNewDescription("");
      setNewPrice("");
      setNewTag("");
      setCustomCategoryName("");
      setNewImageFile(null);
      setNewImagePreview(null);
      await refreshAllData();
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingAdd(false);
    }
  };

  const handleDeleteDish = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!deleteDishUid) {
      setError(t("adminDiscounts.errDeleteSelect"));
      return;
    }

    if (!window.confirm(t("adminDiscounts.deleteConfirm"))) return;

    setSavingDelete(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/dishes/${deleteDishUid}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t("adminDiscounts.errDelete"));

      setSuccess(t("adminDiscounts.deleteSuccess"));
      setDeleteDishUid("");
      await refreshAllData();
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingDelete(false);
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

    const appliedCount = selectedDishIds.length;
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
      if (!res.ok) throw new Error(data.error || t("adminDiscounts.errSave"));

      setSuccess(t("adminDiscounts.discountSuccess", { count: appliedCount }));
      setSelectedDishIds([]);
      setExpiresAt("");
      await refreshAllData();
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
      if (!res.ok) throw new Error(data.error || t("adminDiscounts.errRemove"));

      setSuccess(t("adminDiscounts.discountRemoved"));
      await refreshAllData();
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
  const currentCategories = newTarget === "kids" ? childCategories : mainCategories;
  const getHeaderTexts = () => {
    switch (activeTab) {
      case "add":
        return { title: t("adminDiscounts.addTitle"), subtitle: t("adminDiscounts.addSubtitle") };
      case "delete":
        return { title: t("adminDiscounts.deleteTitle"), subtitle: t("adminDiscounts.deleteSubtitle") };
      case "discounts":
        return { title: t("adminDiscounts.title"), subtitle: t("adminDiscounts.subtitle") };
      default:
        return { title: t("adminDiscounts.hoursTitle"), subtitle: t("adminDiscounts.hoursSubtitle") };
    }
  };

  const headerTexts = getHeaderTexts();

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
          aria-label={t("adminDiscounts.closeAria")}
        >
          ×
        </button>

        <h2 id="admin-settings-title" className="admin-settings-modal__title">
          {headerTexts.title}
        </h2>
        <p className="admin-settings-modal__subtitle">{headerTexts.subtitle}</p>

        <div className="cart-planning__toggle" style={{ marginBottom: "1.25rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`toggle-btn ${activeTab === "hours" ? "active" : ""}`}
            onClick={() => { setActiveTab("hours"); setError(null); setSuccess(null); }}
          >
            {t("adminDiscounts.tabHours")}
          </button>
          <button
            type="button"
            className={`toggle-btn ${activeTab === "add" ? "active" : ""}`}
            onClick={() => { setActiveTab("add"); setError(null); setSuccess(null); }}
          >
            {t("adminDiscounts.tabAddDish")}
          </button>
          <button
            type="button"
            className={`toggle-btn ${activeTab === "delete" ? "active" : ""}`}
            onClick={() => { setActiveTab("delete"); setError(null); setSuccess(null); }}
          >
            {t("adminDiscounts.tabDeleteDish")}
          </button>
          <button
            type="button"
            className={`toggle-btn ${activeTab === "discounts" ? "active" : ""}`}
            onClick={() => { setActiveTab("discounts"); setError(null); setSuccess(null); }}
          >
            {t("adminDiscounts.tabDiscounts", { count: discountedDishes.length })}
          </button>
        </div>

        {loading ? (
          <p className="admin-settings-modal__loading">{t("adminDiscounts.loading")}</p>
        ) : activeTab === "hours" ? (
          <form onSubmit={handleSaveHours}>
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
                    <span className="admin-hours-row__name">{getDayLabel(row)}</span>
                  </label>

                  {row.is_closed ? (
                    <span className="admin-hours-row__closed-label">{t("adminDiscounts.closed")}</span>
                  ) : (
                    <div className="admin-hours-row__inputs">
                      <input
                        type="time"
                        value={row.open_time}
                        onChange={(e) =>
                          updateRow(row.id, { open_time: e.target.value })
                        }
                        aria-label={`${t("adminDiscounts.openTimeAria")} (${getDayLabel(row)})`}
                      />
                      <span className="admin-hours-row__sep">–</span>
                      <input
                        type="time"
                        value={row.close_time}
                        onChange={(e) =>
                          updateRow(row.id, { close_time: e.target.value })
                        }
                        aria-label={`${t("adminDiscounts.closeTimeAria")} (${getDayLabel(row)})`}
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
                disabled={savingHours}
              >
                {t("adminDiscounts.cancel")}
              </button>
              <button
                type="submit"
                className="cart-sidebar__submit-btn admin-settings-modal__save"
                disabled={savingHours}
              >
                {savingHours ? t("adminDiscounts.saving") : t("adminDiscounts.save")}
              </button>
            </div>
          </form>
        ) : activeTab === "add" ? (
          <form onSubmit={handleAddDish}>
            <div className="admin-hours-list" style={{ gap: "0.85rem" }}>
              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <label>{t("adminDiscounts.menuTargetLabel")}</label>
                <div className="cart-planning__toggle">
                  <button
                    type="button"
                    className={`toggle-btn ${newTarget === "main" ? "active" : ""}`}
                    onClick={() => {
                      setNewTarget("main");
                      setNewCategoryId(mainCategories.at(0) ? String(mainCategories.at(0).id) : "");
                    }}
                  >
                    {t("adminDiscounts.targetMain")}
                  </button>
                  <button
                    type="button"
                    className={`toggle-btn ${newTarget === "kids" ? "active" : ""}`}
                    onClick={() => {
                      setNewTarget("kids");
                      setNewCategoryId(childCategories.at(0) ? String(childCategories.at(0).id) : "");
                    }}
                  >
                    {t("adminDiscounts.targetKids")}
                  </button>
                </div>
              </div>

              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <label htmlFor="new-dish-name">{t("adminDiscounts.dishNameLabel")}</label>
                <input
                  id="new-dish-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  required
                />
              </div>

              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <label htmlFor="new-dish-desc">{t("adminDiscounts.dishDescLabel")}</label>
                <textarea
                  id="new-dish-desc"
                  rows="2"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  style={{ width: "100%", padding: "0.55rem", borderRadius: "4px", border: "1px solid var(--line)", background: "var(--surface)", color: "var(--ink)" }}
                />
              </div>

              <div className="cart-planning__row">
                <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                  <label htmlFor="new-dish-price">{t("adminDiscounts.dishPriceLabel")}</label>
                  <input
                    id="new-dish-price"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    required
                  />
                </div>

                <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                  <label htmlFor="new-dish-tag">{t("adminDiscounts.dishTagLabel")}</label>
                  <input
                    id="new-dish-tag"
                    type="text"
                    placeholder="np. WEGE, KLASYK"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                  />
                </div>
              </div>

              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <label htmlFor="new-dish-category">{t("adminDiscounts.dishCategoryLabel")}</label>
                <select
                  id="new-dish-category"
                  value={newCategoryId}
                  onChange={(e) => setNewCategoryId(e.target.value)}
                >
                  {currentCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                  <option value="__new__">{t("adminDiscounts.newCategoryOption")}</option>
                </select>
                {newCategoryId === "__new__" && (
                  <input
                    type="text"
                    placeholder={t("adminDiscounts.newCategoryPlaceholder")}
                    value={customCategoryName}
                    onChange={(e) => setCustomCategoryName(e.target.value)}
                    style={{ marginTop: "0.5rem" }}
                    required
                  />
                )}
              </div>

              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <label htmlFor="new-dish-image">{t("adminDiscounts.dishImageLabel")}</label>
                <input
                  id="new-dish-image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageFileChange}
                  required
                />
                {newImagePreview && (
                  <img
                    src={newImagePreview}
                    alt="Podgląd"
                    style={{ marginTop: "0.5rem", maxHeight: "110px", borderRadius: "6px", objectFit: "cover" }}
                  />
                )}
              </div>

              <label className="admin-hours-toggle" style={{ fontSize: "0.84rem" }}>
                <input
                  type="checkbox"
                  checked={newIsAvailable}
                  onChange={(e) => setNewIsAvailable(e.target.checked)}
                />
                <span>{t("adminDiscounts.dishAvailableLabel")}</span>
              </label>
            </div>

            {error && <p className="cart-planning__error">{error}</p>}
            {success && <p className="admin-settings-modal__success">{success}</p>}

            <div className="admin-settings-modal__actions">
              <button
                type="button"
                className="admin-settings-modal__cancel"
                onClick={handleClose}
                disabled={savingAdd}
              >
                {t("adminDiscounts.cancel")}
              </button>
              <button
                type="submit"
                className="cart-sidebar__submit-btn admin-settings-modal__save"
                disabled={savingAdd}
              >
                {savingAdd ? t("adminDiscounts.saving") : t("adminDiscounts.addSubmitBtn")}
              </button>
            </div>
          </form>
        ) : activeTab === "delete" ? (
          <form onSubmit={handleDeleteDish}>
            <div className="admin-hours-list" style={{ gap: "0.85rem" }}>
              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <label htmlFor="delete-dish-select">{t("adminDiscounts.deleteSelectLabel")}</label>
                <select
                  id="delete-dish-select"
                  value={deleteDishUid}
                  onChange={(e) => setDeleteDishUid(e.target.value)}
                >
                  {dishes.some((d) => !d.is_kids_dish) && (
                    <optgroup label={t("adminDiscounts.groupMain")}>
                      {dishes
                        .filter((d) => !d.is_kids_dish)
                        .map((d) => (
                          <option key={d.uid} value={d.uid}>
                            {d.name} ({Number(d.price).toFixed(2)} zł)
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {dishes.some((d) => d.is_kids_dish) && (
                    <optgroup label={t("adminDiscounts.groupKids")}>
                      {dishes
                        .filter((d) => d.is_kids_dish)
                        .map((d) => (
                          <option key={d.uid} value={d.uid}>
                            {d.name} ({Number(d.price).toFixed(2)} zł)
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>

            {error && <p className="cart-planning__error">{error}</p>}
            {success && <p className="admin-settings-modal__success">{success}</p>}

            <div className="admin-settings-modal__actions">
              <button
                type="button"
                className="admin-settings-modal__cancel"
                onClick={handleClose}
                disabled={savingDelete}
              >
                {t("adminDiscounts.cancel")}
              </button>
              <button
                type="submit"
                className="cart-sidebar__submit-btn admin-settings-modal__save"
                disabled={savingDelete}
              >
                {savingDelete ? t("adminDiscounts.saving") : t("adminDiscounts.deleteSubmitBtn")}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleApplyBulkDiscount}>
            <div className="admin-hours-list" style={{ gap: "0.85rem" }}>
              <div className="cart-planning__group" style={{ marginBottom: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
                  <label style={{ margin: 0 }}>
                    {t("adminDiscounts.selectDishesLabel", { count: selectedDishIds.length })}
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
                    {selectedDishIds.length === dishes.length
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
                        {t("adminDiscounts.groupKids")}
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
                  <label htmlFor="discount-type">{t("adminDiscounts.discountTypeLabel")}</label>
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
                <label htmlFor="discount-expires">{t("adminDiscounts.expiresLabel")}</label>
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
                    {t("adminDiscounts.activePromosLabel", { count: discountedDishes.length })}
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
                              {t("adminDiscounts.expiresAt", {
                                date: new Date(dish.promo_expires_at).toLocaleString(
                                  i18n.language === "en" ? "en-GB" : "pl-PL",
                                  {
                                    day: "2-digit",
                                    month: "2-digit",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  }
                                ),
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
                            {t("adminDiscounts.removeBtn")}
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
                {t("adminDiscounts.cancel")}
              </button>
              <button
                type="submit"
                className="cart-sidebar__submit-btn admin-settings-modal__save"
                disabled={savingDiscount}
              >
                {savingDiscount ? t("adminDiscounts.saving") : t("adminDiscounts.activateBtn")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
