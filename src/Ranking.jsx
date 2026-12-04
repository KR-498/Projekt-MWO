import { useState, useEffect, useMemo } from "react";
import { useCart } from "./CartContext";

const API_URL = "http://localhost:4000";

export default function Ranking() {
  const [dishes, setDishes] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("Wszystkie");
  const [onlyRated, setOnlyRated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addedId, setAddedId] = useState(null);

  const { addToCart } = useCart();

  useEffect(() => {
    const fetchRanking = async () => {
      try {
        setLoading(true);
        const res = await fetch(`${API_URL}/api/dishes/ranking`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Nie udało się pobrać rankingu potraw.");
        }
        setDishes(Array.isArray(data) ? data : []);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchRanking();
    window.addEventListener("dishes-updated", fetchRanking);
    return () => window.removeEventListener("dishes-updated", fetchRanking);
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

  const handleQuickAdd = (dish) => {
    const price = Number(dish.price) || 0;
    addToCart({
      dish_id: dish.id,
      name: dish.name,
      price,
      quantity: 1,
      special_notes: "",
      total_price: price,
    });
    setAddedId(dish.id);
    setTimeout(() => setAddedId(null), 1500);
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
                const medalClass =
                  hasReviews && rank <= 3 ? `ranking-badge--top${rank}` : "";

                return (
                  <li key={dish.id} className="ranking-item">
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
                            Brak ocen
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="ranking-item__actions">
                      <span className="price">
                        {Number(dish.price).toFixed(2)} zł
                      </span>
                      <button
                        type="button"
                        className="ranking-item__btn"
                        onClick={() => handleQuickAdd(dish)}
                      >
                        {addedId === dish.id ? "Dodano ✓" : "Do koszyka"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </main>
  );
}