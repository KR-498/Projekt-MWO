import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useCart } from "./CartContext";
import { useAuth } from "./AuthContext";
import {
  translateCategoryName,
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

export default function Ranking() {
  const { t, i18n } = useTranslation();
  const [dishes, setDishes] = useState([]);
  const [allReviews, setAllReviews] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("Wszystkie");
  const [onlyRated, setOnlyRated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
    const fetchRankingAndReviews = async () => {
      try {
        setLoading(true);
        const res = await fetch(`${API_URL}/api/dishes/ranking`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || t("ranking.fetchError"));
        }
        const safeDishes = Array.isArray(data) ? data : [];
        setDishes(safeDishes);
        ensureDynamicDishesTranslated(safeDishes);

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

    fetchRankingAndReviews();
    window.addEventListener("dishes-updated", fetchRankingAndReviews);
    return () =>
        window.removeEventListener("dishes-updated", fetchRankingAndReviews);
  }, [t]);

  const categories = useMemo(
      () => ["Wszystkie", ...new Set(dishes.map((d) => d.category_name))],
      [dishes],
  );

  const filteredDishes = useMemo(() => {
    return dishes.filter((dish) => {
      const matchesCat =
          selectedCategory === "Wszystkie" ||
          dish.category_name === selectedCategory;
      const matchesRated = !onlyRated || Number(dish.reviews_count) > 0;
      return matchesCat && matchesRated;
    });
  }, [dishes, selectedCategory, onlyRated]);

  const selectedDishReviews = useMemo(() => {
    if (!selectedDish) return [];
    return allReviews.filter(
        (rev) => Number(rev.dish_id) === Number(selectedDish.id),
    );
  }, [allReviews, selectedDish]);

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

  const localeTag = i18n.language === "en" ? "en-GB" : "pl-PL";
  const currencyLabel = t("common.currency");

  const handleOpenOrdering = (dish) => {
    setSelectedDish(dish);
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

    const unitPrice = getEffectivePrice(selectedDish);
    const isKidsDish =
        Boolean(selectedDish.is_kids_dish) || Number(selectedDish.id) < 0;

    addToCart({
      dish_id: Math.abs(Number(selectedDish.id)),
      is_kids_dish: isKidsDish,
      name: selectedDish.name,
      price: unitPrice,
      quantity: quantity,
      special_notes: notes,
      total_price: unitPrice * quantity,
    });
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
          `${API_URL}/api/dishes/${selectedDish.id}/reviews`,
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
        window.dispatchEvent(new Event("dishes-updated"));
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
      window.dispatchEvent(new Event("dishes-updated"));
    } catch (err) {
      setReviewError(err.message);
    }
  };

  if (loading) {
    return (
        <main className="section">
          <div className="container center">
            <p>{t("ranking.loading")}</p>
          </div>
        </main>
    );
  }

  if (error) {
    return (
        <main className="section">
          <div className="container center">
            <p className="menu__error">
              {t("common.errorPrefix")}: {error}
            </p>
          </div>
        </main>
    );
  }

  return (
      <main className="section">
        <div className="container">
          <header className="center menu__header">
            <p className="eyebrow">{t("ranking.eyebrow")}</p>
            <h2>{t("ranking.title")}</h2>
            <p className="menu__intro">{t("ranking.intro")}</p>
          </header>

          <div className="tabs">
            {categories.map((cat) => (
                <button
                    key={cat}
                    type="button"
                    className={`tab ${selectedCategory === cat ? "is-active" : ""}`}
                    onClick={() => setSelectedCategory(cat)}
                >
                  {translateCategoryName(cat, t)}
                </button>
            ))}
          </div>

          <div className="ranking__controls">
            <label className="ranking__checkbox">
              <input
                  type="checkbox"
                  checked={onlyRated}
                  onChange={(e) => setOnlyRated(e.target.checked)}
              />
              <span>{t("ranking.onlyRated")}</span>
            </label>
          </div>

          <div className="panel">
            {filteredDishes.length === 0 ? (
                <p className="center">{t("ranking.empty")}</p>
            ) : (
                <ol className="ranking-list">
                  {filteredDishes.map((dish, index) => {
                    const rank = index + 1;
                    const hasReviews = Number(dish.reviews_count) > 0;
                    const isKidsDish =
                        Boolean(dish.is_kids_dish) || Number(dish.id) < 0;
                    const medalClass =
                        hasReviews && rank <= 3 ? `ranking-badge--top${rank}` : "";
                    const localizedName = translateDishName(dish.name);
                    const availabilityStatus =
                        getNormalizedAvailabilityStatus(dish);
                    const isUnavailable = availabilityStatus !== "available";

                    return (
                        <li
                            key={`${isKidsDish ? "kids" : "regular"}-${dish.id}`}
                            className={`ranking-item ${isUnavailable ? `ranking-item--unavailable is-${availabilityStatus}` : ""}`}
                            style={{ cursor: "pointer" }}
                            onClick={() => handleOpenOrdering(dish)}
                        >
                          <div className={`ranking-badge ${medalClass}`}>#{rank}</div>

                          <img
                              src={
                                dish.image_url?.startsWith("/api/")
                                    ? `${API_URL}${dish.image_url}`
                                    : dish.image_url
                              }
                              alt={dish.name}
                              className="ranking-item__img"
                          />

                          <div className="ranking-item__info">
                            <div className="ranking-item__top">
                              <h3>{localizedName}</h3>
                              <span className="tag">
                          {translateCategoryName(dish.category_name, t)}
                        </span>
                              {isKidsDish && (
                                  <span className="tag ranking-item__kids-tag">
                            {t("ranking.kidsBadge")}
                          </span>
                              )}
                              {isUnavailable && (
                                  <span
                                      className={`dish__availability-badge dish__availability-badge--${availabilityStatus}`}
                                  >
                            {getAvailabilityLabel(availabilityStatus)}
                          </span>
                              )}
                            </div>
                            <p className="ranking-item__desc">
                              {translateDishDescription(dish.description)}
                            </p>
                            <div className="ranking-item__stats">
                              {hasReviews ? (
                                  <span className="ranking-item__score">
                            ★ {Number(dish.average_rating).toFixed(1)} / 5{" "}
                                    <small>
                              ({dish.reviews_count}{" "}
                                      {Number(dish.reviews_count) === 1
                                          ? t("ranking.reviewSingular")
                                          : t("ranking.reviewPlural")}
                                      )
                            </small>
                          </span>
                              ) : (
                                  <span className="ranking-item__no-score">
                            {t("menu.noRatingsClick")}
                          </span>
                              )}
                            </div>
                          </div>

                          <div className="ranking-item__actions">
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
                            <button
                                type="button"
                                className={`ranking-item__btn ${isUnavailable ? "is-disabled" : ""}`}
                                disabled={isUnavailable}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenOrdering(dish);
                                }}
                            >
                              {isUnavailable
                                  ? getAvailabilityLabel(availabilityStatus)
                                  : t("ranking.addToCart")}
                            </button>
                          </div>
                        </li>
                    );
                  })}
                </ol>
            )}
          </div>
        </div>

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
                  {Boolean(selectedDish.is_kids_dish) || Number(selectedDish.id) < 0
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

                <div className="menu-modal-group">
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

                <div className="menu-modal-group">
                  <label htmlFor="ranking-order-notes">
                    {t("menu.chefNotesLabel")}
                  </label>
                  <textarea
                      id="ranking-order-notes"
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

                <section className="menu-reviews">
                  <div className="menu-reviews__header">
                    <h4 className="menu-reviews__heading">
                      {t("menu.customerReviews", {
                        count: selectedDishReviews.length,
                      })}
                    </h4>
                    <span className="menu-reviews__avg">
                  {selectedDishReviews.length > 0
                      ? t("menu.averageRating", {
                        avg: (
                            selectedDishReviews.reduce(
                                (acc, r) => acc + Number(r.rating),
                                0,
                            ) / selectedDishReviews.length
                        ).toFixed(1),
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