import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useCart } from "./CartContext";
import { useAuth } from "./AuthContext";
import {
  translateCategoryName,
  translateTag,
  translateDishName,
  translateDishDescription,
  translateReviewComment,
  ensureDynamicDishesTranslated,
  ensureDynamicReviewsTranslated,
} from "./i18n";

const API_URL = "http://localhost:4000";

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

function parseNumericPrice(rawValue) {
  if (typeof rawValue === "number" && !Number.isNaN(rawValue)) {
    return rawValue;
  }
  if (typeof rawValue === "string") {
    const normalized = rawValue.replace(",", ".").replace(/[^\d.-]/g, "");
    const parsed = Number.parseFloat(normalized);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function getEffectivePrice(dish) {
  const activePrice = dish.promo_price ?? dish.discount_price ?? dish.price;
  return parseNumericPrice(activePrice);
}

function getReviewTargetId(dish, mode) {
  const numericId = Number(dish?.id);
  if (!Number.isFinite(numericId)) return dish?.id;
  return mode === "kids" ? -Math.abs(numericId) : Math.abs(numericId);
}

export default function Menu() {
  const { t, i18n } = useTranslation();
  const [regularDishes, setRegularDishes] = useState([]);
  const [childDishes, setChildDishes] = useState([]);
  const [allReviews, setAllReviews] = useState([]);
  const [menuMode, setMenuMode] = useState("regular"); // "regular" | "kids"
  const [activeCategory, setActiveCategory] = useState("Wszystkie");
  const [sortBy, setSortBy] = useState("default");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const { addToCart } = useCart();
  const auth = useAuth();
  const currentUser = auth?.user || null;
  const token =
      auth?.token ||
      localStorage.getItem("restauracja_token") ||
      localStorage.getItem("token") ||
      localStorage.getItem("authToken");

  const [selectedDish, setSelectedDish] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [reviewSuccess, setReviewSuccess] = useState("");

  useEffect(() => {
    const loadMenuAndReviews = async () => {
      try {
        const dishesRes = await fetch(`${API_URL}/api/dishes`);
        if (!dishesRes.ok) throw new Error(t("common.serverError"));
        const dishesData = await dishesRes.json();
        const safeRegular = Array.isArray(dishesData) ? dishesData : [];
        setRegularDishes(safeRegular);

        let safeChild = [];
        try {
          const childRes = await fetch(`${API_URL}/api/child-dishes`);
          if (childRes.ok) {
            const childData = await childRes.json();
            safeChild = Array.isArray(childData) ? childData : [];
            setChildDishes(safeChild);
          } else {
            setChildDishes([]);
          }
        } catch {
          setChildDishes([]);
        }

        ensureDynamicDishesTranslated([...safeRegular, ...safeChild]);

        try {
          const reviewsRes = await fetch(`${API_URL}/api/reviews`);
          if (reviewsRes.ok) {
            const reviewsData = await reviewsRes.json();
            const safeReviews = Array.isArray(reviewsData) ? reviewsData : [];
            setAllReviews(safeReviews);
            ensureDynamicReviewsTranslated(safeReviews);
          }
        } catch {
          setAllReviews([]);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    loadMenuAndReviews();
    window.addEventListener("dishes-updated", loadMenuAndReviews);
    return () =>
        window.removeEventListener("dishes-updated", loadMenuAndReviews);
  }, [t]);

  const reviewStatsByDish = useMemo(() => {
    const grouped = {};
    for (const rev of allReviews) {
      if (!grouped[rev.dish_id]) {
        grouped[rev.dish_id] = { sum: 0, count: 0 };
      }
      grouped[rev.dish_id].sum += Number(rev.rating) || 0;
      grouped[rev.dish_id].count += 1;
    }

    const stats = {};
    for (const [dishId, val] of Object.entries(grouped)) {
      stats[dishId] = {
        average: Number((val.sum / val.count).toFixed(1)),
        count: val.count,
      };
    }
    return stats;
  }, [allReviews]);

  const modeDishes = useMemo(() => {
    return menuMode === "kids" ? childDishes : regularDishes;
  }, [menuMode, childDishes, regularDishes]);

  const categories = useMemo(
      () => ["Wszystkie", ...new Set(modeDishes.map((d) => d.category_name))],
      [modeDishes],
  );

  const localeTag = i18n.language === "en" ? "en-GB" : "pl-PL";
  const currencyLabel = t("common.currency");

  const displayedDishes = useMemo(() => {
    const filtered =
        activeCategory === "Wszystkie"
            ? modeDishes
            : modeDishes.filter((d) => d.category_name === activeCategory);

    if (sortBy === "default") {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case "price-asc":
          return getEffectivePrice(a) - getEffectivePrice(b);
        case "price-desc":
          return getEffectivePrice(b) - getEffectivePrice(a);
        case "rating-desc": {
          const avgA =
              reviewStatsByDish[getReviewTargetId(a, menuMode)]?.average ?? -1;
          const avgB =
              reviewStatsByDish[getReviewTargetId(b, menuMode)]?.average ?? -1;
          return avgB - avgA;
        }
        case "name-asc":
          return translateDishName(a.name).localeCompare(
              translateDishName(b.name),
              i18n.language === "en" ? "en" : "pl",
              { sensitivity: "base" },
          );
        case "name-desc":
          return translateDishName(b.name).localeCompare(
              translateDishName(a.name),
              i18n.language === "en" ? "en" : "pl",
              { sensitivity: "base" },
          );
        default:
          return 0;
      }
    });
  }, [
    modeDishes,
    activeCategory,
    sortBy,
    reviewStatsByDish,
    menuMode,
    i18n.language,
  ]);

  const selectedReviewTargetId = useMemo(() => {
    if (!selectedDish) return null;
    return getReviewTargetId(selectedDish, selectedDish._menuMode || menuMode);
  }, [selectedDish, menuMode]);

  const selectedDishReviews = useMemo(() => {
    if (selectedReviewTargetId === null) return [];
    return allReviews.filter(
        (rev) => Number(rev.dish_id) === Number(selectedReviewTargetId),
    );
  }, [allReviews, selectedReviewTargetId]);

  const userExistingReview = useMemo(() => {
    if (!selectedDish || !currentUser) return null;
    return (
        selectedDishReviews.find(
            (rev) =>
                (currentUser.id && Number(rev.user_id) === Number(currentUser.id)) ||
                (currentUser.email &&
                    String(rev.user_email || "").toLowerCase() ===
                    String(currentUser.email).toLowerCase()),
        ) || null
    );
  }, [selectedDish, selectedDishReviews, currentUser]);

  const selectedAvailabilityStatus = selectedDish
      ? getNormalizedAvailabilityStatus(selectedDish)
      : "available";
  const isSelectedUnavailable = selectedAvailabilityStatus !== "available";

  const isAdmin =
      currentUser?.role === "admin" &&
      String(currentUser?.email || "").toLowerCase() === "admin@admin.com";

  const handleSwitchMode = (nextMode) => {
    setMenuMode(nextMode);
    setActiveCategory("Wszystkie");
  };

  const handleOpenOrdering = (dish) => {
    setSelectedDish({ ...dish, _menuMode: menuMode });
    setQuantity(1);
    setNotes("");
    setReviewRating(5);
    setReviewComment("");
    setReviewError("");
    setReviewSuccess("");
  };

  const handleConfirmOrder = () => {
    if (!selectedDish) return;
    if (getNormalizedAvailabilityStatus(selectedDish) !== "available") return;

    const isKids = (selectedDish._menuMode || menuMode) === "kids";
    const orderPayload = {
      dish_id: selectedDish.id,
      name: selectedDish.name,
      price: getEffectivePrice(selectedDish),
      quantity: quantity,
      special_notes: notes,
      total_price: getEffectivePrice(selectedDish) * quantity,
      is_kids_dish: isKids,
    };

    addToCart(orderPayload);
    setSelectedDish(null);
  };

  const handleAddReview = async (e) => {
    e.preventDefault();
    setReviewError("");
    setReviewSuccess("");

    if (!token) {
      setReviewError(t("menu.loginRequiredError"));
      return;
    }

    if (userExistingReview) {
      setReviewError(t("menu.oneReviewOnlyError"));
      return;
    }

    try {
      setReviewSubmitting(true);
      const res = await fetch(
          `${API_URL}/api/dishes/${selectedReviewTargetId}/reviews`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              rating: Number(reviewRating),
              comment: reviewComment.trim() || null,
            }),
          },
      );

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || t("menu.saveReviewError"));
      }

      if (data.review) {
        setAllReviews((prev) => [data.review, ...prev]);
        ensureDynamicReviewsTranslated([data.review]);
      }
      setReviewComment("");
      setReviewRating(5);
      setReviewSuccess(t("menu.thankYouReview"));
    } catch (err) {
      setReviewError(err.message);
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleDeleteReview = async (reviewId) => {
    if (!token || !isAdmin) return;

    try {
      const res = await fetch(`${API_URL}/api/reviews/${reviewId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || t("menu.deleteReviewError"));
      }

      setAllReviews((prev) => prev.filter((rev) => rev.id !== reviewId));
    } catch (err) {
      setReviewError(err.message);
    }
  };

  if (loading) {
    return (
        <div className="container section center">
          <p>{t("menu.loading")}</p>
        </div>
    );
  }

  if (error) {
    return (
        <div className="container section center">
          <p className="menu__error">
            {t("common.errorPrefix")}: {error}
          </p>
        </div>
    );
  }

  return (
      <main className="section menu-page">
        <div className="container">
          <div className="menu-mode-bar">
            <button
                type="button"
                role="switch"
                aria-checked={menuMode === "kids"}
                aria-label={t("menu.switchAria")}
                className={`menu-mode-switch ${menuMode === "kids" ? "is-kids" : "is-regular"}`}
                onClick={() =>
                    handleSwitchMode(menuMode === "regular" ? "kids" : "regular")
                }
            >
              <span className="menu-mode-switch__thumb" aria-hidden="true" />
              <span
                  className={`menu-mode-switch__option ${menuMode === "regular" ? "is-active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSwitchMode("regular");
                  }}
              >
              {t("menu.regularMenu")}
            </span>
              <span
                  className={`menu-mode-switch__option ${menuMode === "kids" ? "is-active" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSwitchMode("kids");
                  }}
              >
              {t("menu.kidsMenu")}
            </span>
            </button>
          </div>

          <header className="center menu__header">
            <p className="eyebrow">
              {menuMode === "kids"
                  ? t("menu.eyebrowKids")
                  : t("menu.eyebrowRegular")}
            </p>
            <h2>
              {menuMode === "kids" ? t("menu.titleKids") : t("menu.titleRegular")}
            </h2>
            <p className="menu__intro">
              {menuMode === "kids" ? t("menu.introKids") : t("menu.introRegular")}
            </p>
          </header>

          <div className="tabs">
            {categories.map((cat) => (
                <button
                    key={cat}
                    type="button"
                    className={`tab ${activeCategory === cat ? "is-active" : ""}`}
                    onClick={() => setActiveCategory(cat)}
                >
                  {translateCategoryName(cat, t)}
                </button>
            ))}
          </div>

          <div className="menu__controls">
            <label htmlFor="menu-sort" className="menu__sort-label">
              {t("menu.sortBy")}
            </label>
            <select
                id="menu-sort"
                className="menu__sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="default">{t("menu.sortDefault")}</option>
              <option value="price-asc">{t("menu.sortPriceAsc")}</option>
              <option value="price-desc">{t("menu.sortPriceDesc")}</option>
              <option value="rating-desc">{t("menu.sortRatingDesc")}</option>
              <option value="name-asc">{t("menu.sortNameAsc")}</option>
              <option value="name-desc">{t("menu.sortNameDesc")}</option>
            </select>
          </div>

          <div className="panel">
            {displayedDishes.length === 0 ? (
                <p className="center menu__empty-mode">{t("menu.emptySection")}</p>
            ) : (
                <ul className="dishes">
                  {displayedDishes.map((dish) => {
                    const stats =
                        reviewStatsByDish[getReviewTargetId(dish, menuMode)];
                    const localizedName = translateDishName(dish.name);
                    const availabilityStatus =
                        getNormalizedAvailabilityStatus(dish);
                    const isUnavailable = availabilityStatus !== "available";

                    return (
                        <li
                            key={dish.id}
                            className={`dish-card ${isUnavailable ? `dish-card--unavailable is-${availabilityStatus}` : ""}`}
                            onClick={() => handleOpenOrdering(dish)}
                        >
                          <img
                              src={
                                dish.image_url?.startsWith("/api/")
                                    ? `http://localhost:4000${dish.image_url}`
                                    : dish.image_url
                              }
                              alt={dish.name}
                              className="dish-card__img" // w Ranking.jsx zostaw className="ranking-item__img"
                          />
                          <div>
                            <div className="dish__row">
                              <h3>{localizedName}</h3>
                              <div className="dish__line"></div>
                              <span className="price">
                          {(() => {
                            const regPrice = parseNumericPrice(dish.price);
                            const effPrice = getEffectivePrice(dish);
                            const hasPromo = effPrice > 0 && effPrice < regPrice;
                            const discountPct = hasPromo
                                ? Math.round(((regPrice - effPrice) / regPrice) * 100)
                                : 0;

                            return (
                                <div
                                    style={{
                                      display: "flex",
                                      flexDirection: "column",
                                      alignItems: "flex-end",
                                      gap: "0.15rem",
                                    }}
                                >
                                  {hasPromo ? (
                                      <>
                                        <div
                                            style={{
                                              display: "flex",
                                              alignItems: "center",
                                              gap: "0.45rem",
                                            }}
                                        >
                                          <del
                                              style={{
                                                color: "var(--muted)",
                                                fontSize: "0.85rem",
                                              }}
                                          >
                                            {regPrice.toFixed(2)} zł
                                          </del>
                                          <span
                                              className="price"
                                              style={{
                                                color: "var(--burgundy)",
                                                fontWeight: 700,
                                              }}
                                          >
                                        {effPrice.toFixed(2)} zł
                                      </span>
                                          <span
                                              style={{
                                                background: "var(--burgundy)",
                                                color: "#fff",
                                                fontSize: "0.68rem",
                                                fontWeight: 600,
                                                padding: "1px 6px",
                                                borderRadius: "4px",
                                              }}
                                          >
                                        -{discountPct}%
                                      </span>
                                        </div>
                                        {dish.promo_expires_at && (
                                            <small
                                                style={{
                                                  fontSize: "0.7rem",
                                                  color: "var(--muted)",
                                                }}
                                            >
                                              {t("menu.promoUntil", {
                                                date: new Date(
                                                    dish.promo_expires_at,
                                                ).toLocaleString(
                                                    i18n.language === "en"
                                                        ? "en-GB"
                                                        : "pl-PL",
                                                    {
                                                      day: "2-digit",
                                                      month: "2-digit",
                                                      hour: "2-digit",
                                                      minute: "2-digit",
                                                    },
                                                ),
                                              })}
                                            </small>
                                        )}
                                      </>
                                  ) : (
                                      <span className="price">
                                    {regPrice.toFixed(2)} zł
                                  </span>
                                  )}
                                </div>
                            );
                          })()}
                        </span>
                            </div>
                            <p>{translateDishDescription(dish.description)}</p>

                            <div className="dish__meta">
                              {dish.tag && (
                                  <span className="tag">
                            {translateTag(dish.tag, t)}
                          </span>
                              )}
                              {isUnavailable && (
                                  <span
                                      className={`dish__availability-badge dish__availability-badge--${availabilityStatus}`}
                                  >
                            {getAvailabilityLabel(availabilityStatus)}
                          </span>
                              )}
                              <span
                                  className={`dish__rating-badge ${stats ? "has-reviews" : ""}`}
                              >
                          {stats
                              ? `★ ${stats.average.toFixed(1)} (${stats.count})`
                              : t("menu.noRatingsClick")}
                        </span>
                            </div>
                          </div>
                        </li>
                    );
                  })}
                </ul>
            )}
          </div>
        </div>

        {/* INTERFEJS ZAMAWIANIA I OPINII (MODAL) */}
        {selectedDish && (
            <div
                className="menu-modal-overlay"
                onClick={() => setSelectedDish(null)}
            >
              <div
                  className="menu-modal-content menu-modal-content--wide"
                  onClick={(e) => e.stopPropagation()}
              >
                <button
                    type="button"
                    className="menu-modal-close"
                    aria-label={t("common.close")}
                    onClick={() => setSelectedDish(null)}
                >
                  ×
                </button>

                <p className="eyebrow menu-modal__eyebrow">
                  {(selectedDish._menuMode || menuMode) === "kids"
                      ? t("menu.orderConfigKids")
                      : t("menu.orderConfig")}
                </p>
                <h2 className="menu-modal__title">
                  {translateDishName(selectedDish.name)}
                </h2>
                <p className="price menu-modal__price">
                  {(getEffectivePrice(selectedDish) * quantity).toFixed(2)}{" "}
                  {currencyLabel}
                </p>

                {isSelectedUnavailable && (
                    <div
                        className={`menu-modal__availability-notice menu-modal__availability-notice--${selectedAvailabilityStatus}`}
                    >
                      <strong>
                        {getAvailabilityLabel(selectedAvailabilityStatus)}
                      </strong>
                      {" — "}
                      {selectedAvailabilityStatus === "sold_out"
                          ? "To danie zostało wyprzedane i nie można go obecnie dodać do koszyka. Nadal możesz sprawdzić lub dodać opinię poniżej."
                          : "Tego dania chwilowo brakuje w magazynie i nie można go dodać do koszyka. Nadal możesz sprawdzić lub dodać opinię poniżej."}
                    </div>
                )}

                <div className="menu-modal-form-group">
                  <label>{t("menu.portionsCount")}</label>
                  <div className="quantity-selector">
                    <button
                        type="button"
                        disabled={isSelectedUnavailable}
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    >
                      -
                    </button>
                    <span>{quantity}</span>
                    <button
                        type="button"
                        disabled={isSelectedUnavailable}
                        onClick={() => setQuantity((q) => q + 1)}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="menu-modal-form-group">
                  <label htmlFor="order-notes">{t("menu.chefNotesLabel")}</label>
                  <textarea
                      id="order-notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t("menu.chefNotesPlaceholder")}
                      disabled={isSelectedUnavailable}
                      rows={3}
                  />
                </div>

                <button
                    type="button"
                    className={`menu-modal-submit-btn ${isSelectedUnavailable ? "is-disabled" : ""}`}
                    disabled={isSelectedUnavailable}
                    onClick={handleConfirmOrder}
                >
                  {isSelectedUnavailable
                      ? `Niedostępne — ${getAvailabilityLabel(selectedAvailabilityStatus)}`
                      : t("menu.addToOrder")}
                </button>

                {/* SEKCJA OCEN I OPINII O POTRAWIE */}
                <section className="menu-reviews">
                  <div className="menu-reviews__header">
                    <h4 className="menu-reviews__heading">
                      {t("menu.customerReviews", {
                        count: selectedDishReviews.length,
                      })}
                    </h4>
                    <span className="menu-reviews__avg">
                  {reviewStatsByDish[selectedReviewTargetId]
                      ? t("menu.averageRating", {
                        avg: reviewStatsByDish[
                            selectedReviewTargetId
                            ].average.toFixed(1),
                      })
                      : t("menu.noRatings")}
                </span>
                  </div>

                  {token ? (
                      userExistingReview ? (
                          <div className="menu-reviews__guest-box">
                    <span>
                      {t("menu.alreadyRated", {
                        rating: userExistingReview.rating,
                      })}
                    </span>
                          </div>
                      ) : (
                          <form
                              onSubmit={handleAddReview}
                              className="menu-reviews__form"
                          >
                            <label className="menu-reviews__label">
                              {t("menu.yourRating")}
                            </label>
                            <div className="menu-reviews__stars">
                              {[1, 2, 3, 4, 5].map((star) => (
                                  <button
                                      key={star}
                                      type="button"
                                      onClick={() => setReviewRating(star)}
                                      aria-label={t("menu.rateStarAria", { star })}
                                      className={`menu-reviews__star-btn ${
                                          star <= reviewRating ? "is-active" : ""
                                      }`}
                                  >
                                    ★
                                  </button>
                              ))}
                            </div>

                            <textarea
                                value={reviewComment}
                                onChange={(e) => setReviewComment(e.target.value)}
                                placeholder={t("menu.reviewPlaceholder")}
                                rows={2}
                            />

                            <button
                                type="submit"
                                className="menu-reviews__submit-btn"
                                disabled={reviewSubmitting}
                            >
                              {reviewSubmitting
                                  ? t("common.saving")
                                  : t("menu.submitReview")}
                            </button>
                          </form>
                      )
                  ) : (
                      <div className="menu-reviews__guest-box">
                        {typeof auth?.setIsAuthModalOpen === "function" ? (
                            <button
                                type="button"
                                className="menu-reviews__login-link"
                                onClick={() => {
                                  setSelectedDish(null);
                                  auth.setIsAuthModalOpen(true);
                                }}
                            >
                              {t("menu.loginToReview")}
                            </button>
                        ) : (
                            <span>{t("menu.loginToReview")}</span>
                        )}
                      </div>
                  )}

                  {reviewError && (
                      <p className="menu-reviews__error">{reviewError}</p>
                  )}
                  {reviewSuccess && (
                      <p className="menu-reviews__success">{reviewSuccess}</p>
                  )}

                  {selectedDishReviews.length === 0 ? (
                      <p className="menu-reviews__empty">{t("menu.noReviewsYet")}</p>
                  ) : (
                      <ul className="menu-reviews__list">
                        {selectedDishReviews.map((rev) => (
                            <li key={rev.id} className="menu-reviews__item">
                              <div className="menu-reviews__item-top">
                                <div>
                                  <strong className="menu-reviews__author">
                                    {rev.user_name}
                                  </strong>
                                  <span className="menu-reviews__email">
                            ({rev.user_email})
                          </span>
                                </div>
                                <span className="menu-reviews__item-stars">
                          {"★".repeat(rev.rating)}
                                  {"☆".repeat(5 - rev.rating)}
                        </span>
                              </div>

                              <div className="menu-reviews__date">
                                {new Date(rev.created_at).toLocaleString(localeTag, {
                                  dateStyle: "short",
                                  timeStyle: "short",
                                })}
                              </div>

                              {rev.comment && (
                                  <p className="menu-reviews__comment">
                                    {translateReviewComment(rev.comment)}
                                  </p>
                              )}

                              {isAdmin && (
                                  <button
                                      type="button"
                                      className="menu-reviews__delete-btn"
                                      onClick={() => handleDeleteReview(rev.id)}
                                  >
                                    {t("menu.deleteReview")}
                                  </button>
                              )}
                            </li>
                        ))}
                      </ul>
                  )}
                </section>
              </div>
            </div>
        )}
      </main>
  );
}