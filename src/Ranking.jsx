import { useState, useEffect, useMemo } from "react";
import { useCart } from "./CartContext";
import { useAuth } from "./AuthContext";

const API_URL = "http://localhost:4000";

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
          throw new Error(data.error || "Nie udało się pobrać rankingu potraw.");
        }
        setDishes(Array.isArray(data) ? data : []);

        try {
          const reviewsRes = await fetch(`${API_URL}/api/reviews`);
          if (reviewsRes.ok) {
            const reviewsData = await reviewsRes.json();
            setAllReviews(Array.isArray(reviewsData) ? reviewsData : []);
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
  }, []);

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

  const isAdmin =
      currentUser?.role === "admin" &&
      String(currentUser?.email || "").toLowerCase() === "admin@admin.com";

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
      setReviewError("Zaloguj się, aby wystawić ocenę.");
      return;
    }

    if (userExistingReview) {
      setReviewError("Możesz wystawić tylko jedną ocenę dla tego dania.");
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
        throw new Error(data.error || "Nie udało się zapisać opinii.");
      }

      if (data.review) {
        setAllReviews((prev) => [data.review, ...prev]);
        window.dispatchEvent(new Event("dishes-updated"));
      }
      setReviewComment("");
      setReviewRating(5);
      setReviewSuccess(data.message || "Dziękujemy za wystawienie oceny!");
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
        throw new Error(data.error || "Nie udało się usunąć opinii.");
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
            <p>Ładowanie rankingu potraw...</p>
          </div>
        </main>
    );
  }

  if (error) {
    return (
        <main className="section">
          <div className="container center">
            <p className="menu__error">Błąd: {error}</p>
          </div>
        </main>
    );
  }

  return (
      <main className="section">
        <div className="container">
          <header className="center menu__header">
            <p className="eyebrow">Ulubione przez gości</p>
            <h2>Ranking Potraw</h2>
            <p className="menu__intro">
              Zestawienie najwyżej ocenianych dań w naszej restauracji na podstawie
              opinii zalogowanych klientów.
            </p>
          </header>

          <div className="tabs">
            {categories.map((cat) => (
                <button
                    key={cat}
                    type="button"
                    className={`tab ${selectedCategory === cat ? "is-active" : ""}`}
                    onClick={() => setSelectedCategory(cat)}
                >
                  {cat}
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
              <span>Pokaż tylko dania z ocenami</span>
            </label>
          </div>

          <div className="panel">
            {filteredDishes.length === 0 ? (
                <p className="center">Brak dań spełniających wybrane kryteria.</p>
            ) : (
                <ol className="ranking-list">
                  {filteredDishes.map((dish, index) => {
                    const rank = index + 1;
                    const hasReviews = Number(dish.reviews_count) > 0;
                    const isKidsDish =
                        Boolean(dish.is_kids_dish) || Number(dish.id) < 0;
                    const medalClass =
                        hasReviews && rank <= 3 ? `ranking-badge--top${rank}` : "";

                    return (
                        <li
                            key={`${isKidsDish ? "kids" : "regular"}-${dish.id}`}
                            className="ranking-item"
                            style={{ cursor: "pointer" }}
                            onClick={() => handleOpenOrdering(dish)}
                        >
                          <div className={`ranking-badge ${medalClass}`}>
                            #{rank}
                          </div>

                          <img
                              src={dish.image_url}
                              alt={dish.name}
                              className="ranking-item__img"
                          />

                          <div className="ranking-item__info">
                            <div className="ranking-item__top">
                              <h3>{dish.name}</h3>
                              <span className="tag">{dish.category_name}</span>
                              {isKidsDish && (
                                  <span
                                      className="tag"
                                      style={{
                                        background: "rgba(110, 30, 43, 0.14)",
                                        color: "var(--burgundy)",
                                      }}
                                  >
                            Menu dziecięce
                          </span>
                              )}
                            </div>
                            <p className="ranking-item__desc">{dish.description}</p>
                            <div className="ranking-item__stats">
                              {hasReviews ? (
                                  <span className="ranking-item__score">
                            ★ {Number(dish.average_rating).toFixed(1)} / 5{" "}
                                    <small>
                              ({dish.reviews_count}{" "}
                                      {dish.reviews_count === 1 ? "ocena" : "ocen"})
                            </small>
                          </span>
                              ) : (
                                  <span className="ranking-item__no-score">
                            Brak ocen — kliknij, aby ocenić
                          </span>
                              )}
                            </div>
                          </div>

                          <div className="ranking-item__actions">
                      <span className="price">
                        {getEffectivePrice(dish).toFixed(2)} zł
                      </span>
                            <button
                                type="button"
                                className="ranking-item__btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenOrdering(dish);
                                }}
                            >
                              Do koszyka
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
                    onClick={() => setSelectedDish(null)}
                >
                  ×
                </button>

                <p className="eyebrow menu-modal__eyebrow">
                  {Boolean(selectedDish.is_kids_dish) || Number(selectedDish.id) < 0
                      ? "Konfiguracja zamówienia · Menu dziecięce"
                      : "Konfiguracja zamówienia"}
                </p>
                <h2 className="menu-modal__title">{selectedDish.name}</h2>
                <p className="price menu-modal__price">
                  {(getEffectivePrice(selectedDish) * quantity).toFixed(2)} zł
                </p>

                <div className="menu-modal-group">
                  <label>Ilość porcji:</label>
                  <div className="quantity-selector">
                    <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    >
                      -
                    </button>
                    <span>{quantity}</span>
                    <button type="button" onClick={() => setQuantity((q) => q + 1)}>
                      +
                    </button>
                  </div>
                </div>

                <div className="menu-modal-group">
                  <label htmlFor="ranking-order-notes">
                    Uwagi do kucharza (np. bez cebuli):
                  </label>
                  <textarea
                      id="ranking-order-notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Wpisz swoje życzenia..."
                      rows={3}
                  />
                </div>

                <button
                    type="button"
                    className="menu-modal-submit-btn"
                    onClick={handleConfirmOrder}
                >
                  Dodaj do zamówienia
                </button>
                <section className="menu-reviews">
                  <div className="menu-reviews__header">
                    <h4 className="menu-reviews__heading">
                      Opinie klientów ({selectedDishReviews.length})
                    </h4>
                    <span className="menu-reviews__avg">
                  {selectedDishReviews.length > 0
                      ? `Średnia: ${(
                          selectedDishReviews.reduce(
                              (acc, r) => acc + Number(r.rating),
                              0,
                          ) / selectedDishReviews.length
                      ).toFixed(1)} / 5 ★`
                      : "Brak ocen"}
                </span>
                  </div>

                  {token ? (
                      userExistingReview ? (
                          <div className="menu-reviews__guest-box">
                    <span>
                      Już oceniłeś to danie ({userExistingReview.rating}/5 ★) —
                      każdy zarejestrowany użytkownik może wystawić tylko jedną
                      ocenę dla danego dania.
                    </span>
                          </div>
                      ) : (
                          <form
                              onSubmit={handleAddReview}
                              className="menu-reviews__form"
                          >
                            <label className="menu-reviews__label">Twoja ocena:</label>
                            <div className="menu-reviews__stars">
                              {[1, 2, 3, 4, 5].map((star) => (
                                  <button
                                      key={star}
                                      type="button"
                                      onClick={() => setReviewRating(star)}
                                      aria-label={`Ocena ${star} na 5`}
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
                                placeholder="Napisz krótką opinię o tym daniu (opcjonalnie)..."
                                rows={2}
                            />

                            <button
                                type="submit"
                                className="menu-reviews__submit-btn"
                                disabled={reviewSubmitting}
                            >
                              {reviewSubmitting ? "Zapisywanie..." : "Oceń"}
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
                              Zaloguj się lub zarejestruj, aby wystawić ocenę tej
                              potrawie.
                            </button>
                        ) : (
                            <span>
                      Zaloguj się lub zarejestruj, aby wystawić ocenę tej
                      potrawie.
                    </span>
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
                      <p className="menu-reviews__empty">
                        Nikt jeszcze nie ocenił tego dania. Bądź pierwszy!
                      </p>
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
                                {new Date(rev.created_at).toLocaleString("pl-PL", {
                                  dateStyle: "short",
                                  timeStyle: "short",
                                })}
                              </div>

                              {rev.comment && (
                                  <p className="menu-reviews__comment">{rev.comment}</p>
                              )}

                              {isAdmin && (
                                  <button
                                      type="button"
                                      className="menu-reviews__delete-btn"
                                      onClick={() => handleDeleteReview(rev.id)}
                                  >
                                    Usuń opinię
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