import { createContext, useContext, useState, useMemo, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);

const API_URL = 'http://localhost:4000';

function getCurrentDishPrice(dish) {
    const raw = dish.promo_price ?? dish.discount_price ?? dish.price;
    const parsed = Number.parseFloat(String(raw ?? 0).replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
}


function isSameCartItem(item, dishId, specialNotes, isKidsDish = false) {
    return (
        item.dish_id === dishId &&
        item.special_notes === specialNotes &&
        Boolean(item.is_kids_dish) === Boolean(isKidsDish)
    );
}

export function CartProvider({ children }) {
    const [cartItems, setCartItems] = useState([]);
    const [isCartOpen, setIsCartOpen] = useState(false);

    // --- NOWY KOD START: Stan kodów rabatowych i programu lojalnościowego ---
    const { user, token } = useAuth();
    const [appliedPromo, setAppliedPromo] = useState(null);
    const [loyaltyStatus, setLoyaltyStatus] = useState({
        totalSpent: 0,
        discountPercent: 0,
        label: null,
        nextTier: { minSpent: 300, percent: 5, remaining: 300 },
    });

    // Pobieranie statusu stałego klienta z serwera po zalogowaniu lub otwarciu koszyka
    useEffect(() => {
        let isCancelled = false;

        if (!user || !token) {
            setLoyaltyStatus({
                totalSpent: 0,
                discountPercent: 0,
                label: null,
                nextTier: { minSpent: 300, percent: 5, remaining: 300 },
            });
            return;
        }

        fetch(`${API_URL}/api/loyalty/status`, {
            headers: { Authorization: `Bearer ${token}` },
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!isCancelled && data) {
                    setLoyaltyStatus(data);
                }
            })
            .catch(() => {});

        return () => {
            isCancelled = true;
        };
    }, [user, token, isCartOpen]);

    const applyPromoCode = async (rawCode) => {
        const cleaned = String(rawCode || '').trim().toUpperCase();
        if (!cleaned) {
            throw new Error('Wpisz kod rabatowy.');
        }

        const headers = { 'Content-Type': 'application/json' };
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        const res = await fetch(`${API_URL}/api/promo-codes/validate`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ code: cleaned }),
        });

        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.error || 'Nieprawidłowy lub nieaktywny kod rabatowy.');
        }

        setAppliedPromo(data.promoCode);
        return data.promoCode;
    };

    const removePromoCode = () => setAppliedPromo(null);
    // --- NOWY KOD KONIEC ---

    const prevUserRef = useRef(user);

    // Automatyczne czyszczenie koszyka wyłącznie w momencie wylogowania (user -> null)
    useEffect(() => {
        if (prevUserRef.current && !user) {
            setCartItems([]);
            setAppliedPromo(null); 
        }
        prevUserRef.current = user;
    }, [user]);


    // Synchronizacja cen w koszyku po zmianie cen/promocji przez admina lub przy otwarciu koszyka
    useEffect(() => {
        if (cartItems.length === 0) return;

        let isCancelled = false;

        const syncCartPrices = async () => {
            try {
                const [regRes, childRes] = await Promise.all([
                    fetch(`${API_URL}/api/dishes`),
                    fetch(`${API_URL}/api/child-dishes`),
                ]);

                if (!regRes.ok) return;

                const regDishes = await regRes.json();
                const childDishes = childRes.ok ? await childRes.json() : [];

                if (isCancelled) return;

                const regularMap = new Map(
                    (Array.isArray(regDishes) ? regDishes : []).map((d) => [Number(d.id), d])
                );
                const childMap = new Map(
                    (Array.isArray(childDishes) ? childDishes : []).map((d) => [Number(d.id), d])
                );

                setCartItems((prevItems) => {
                    let hasChanged = false;

                    const nextItems = prevItems
                        .map((item) => {
                            const sourceMap = item.is_kids_dish ? childMap : regularMap;
                            const freshDish = sourceMap.get(Number(item.dish_id));

                            // Jeśli admin usunął danie z menu, usuwamy je z koszyka
                            if (!freshDish) {
                                hasChanged = true;
                                return null;
                            }

                            const freshPrice = getCurrentDishPrice(freshDish);
                            const freshTotal = Number((freshPrice * item.quantity).toFixed(2));

                            if (
                                item.price !== freshPrice ||
                                item.total_price !== freshTotal ||
                                item.name !== freshDish.name
                            ) {
                                hasChanged = true;
                                return {
                                    ...item,
                                    name: freshDish.name,
                                    price: freshPrice,
                                    total_price: freshTotal,
                                };
                            }

                            return item;
                        })
                        .filter(Boolean);

                    return hasChanged ? nextItems : prevItems;
                });
            } catch {
                // W razie chwilowego braku sieci zachowujemy obecny stan koszyka
            }
        };

        syncCartPrices();
        window.addEventListener('dishes-updated', syncCartPrices);
        return () => {
            isCancelled = true;
            window.removeEventListener('dishes-updated', syncCartPrices);
        };
    }, [cartItems.length, isCartOpen]);


    const addToCart = (newItem) => {
        setCartItems((prevItems) => {
            const existingItemIndex = prevItems.findIndex((item) =>
                isSameCartItem(
                    item,
                    newItem.dish_id,
                    newItem.special_notes,
                    newItem.is_kids_dish
                )
            );

            if (existingItemIndex > -1) {
                return prevItems.map((item, index) => {
                    if (index !== existingItemIndex) return item;
                    const updatedQty = item.quantity + newItem.quantity;
                    return {
                        ...item,
                        quantity: updatedQty,
                        total_price: item.price * updatedQty,
                    };
                });
            }

            return [...prevItems, { ...newItem, is_kids_dish: Boolean(newItem.is_kids_dish) }];
        });
    };

    const updateQuantity = (dishId, specialNotes, newQuantity, isKidsDish = false) => {
        if (newQuantity < 1) {
            removeFromCart(dishId, specialNotes, isKidsDish);
            return;
        }

        setCartItems((prevItems) =>
            prevItems.map((item) =>
                isSameCartItem(item, dishId, specialNotes, isKidsDish)
                    ? {
                        ...item,
                        quantity: newQuantity,
                        total_price: item.price * newQuantity,
                    }
                    : item
            )
        );
    };

    const removeFromCart = (dishId, specialNotes, isKidsDish = false) => {
        setCartItems((prevItems) =>
            prevItems.filter(
                (item) => !isSameCartItem(item, dishId, specialNotes, isKidsDish)
            )
        );
    };

    const clearCart = () => {
        setCartItems([]);
        setAppliedPromo(null);
    };


    const cartTotal = useMemo(() => {
        return cartItems.reduce((sum, item) => sum + item.total_price, 0);
    }, [cartItems]);

    // --- NOWY KOD START: Wybór korzystniejszego rabatu (stały klient vs kod rabatowy) ---
    const discountSummary = useMemo(() => {
        const loyaltyDiscount =
            loyaltyStatus?.discountPercent > 0
                ? Number(((cartTotal * loyaltyStatus.discountPercent) / 100).toFixed(2))
                : 0;

        let promoDiscount = 0;
        if (appliedPromo) {
            const val = Number(appliedPromo.discountValue);
            if (appliedPromo.discountType === 'percent') {
                promoDiscount = Number(((cartTotal * val) / 100).toFixed(2));
            } else {
                promoDiscount = Number(Math.min(cartTotal, val).toFixed(2));
            }
        }

        if (promoDiscount > loyaltyDiscount && promoDiscount > 0) {
            return {
                discountAmount: promoDiscount,
                appliedType: 'promo_code',
                appliedLabel: `Kod ${appliedPromo.code} (${
                    appliedPromo.discountType === 'percent'
                        ? `-${Number(appliedPromo.discountValue)}%`
                        : `-${Number(appliedPromo.discountValue).toFixed(2)} zł`
                })`,
                discountedSubtotal: Math.max(0, Number((cartTotal - promoDiscount).toFixed(2))),
                outperformedLoyalty: loyaltyDiscount > 0,
            };
        }

        if (loyaltyDiscount > 0) {
            return {
                discountAmount: loyaltyDiscount,
                appliedType: 'loyalty',
                appliedLabel: loyaltyStatus.label,
                discountedSubtotal: Math.max(0, Number((cartTotal - loyaltyDiscount).toFixed(2))),
                promoIgnoredBecauseLower: promoDiscount > 0,
            };
        }

        return {
            discountAmount: 0,
            appliedType: null,
            appliedLabel: null,
            discountedSubtotal: cartTotal,
            promoIgnoredBecauseLower: false,
        };
    }, [cartTotal, loyaltyStatus, appliedPromo]);
    // --- NOWY KOD KONIEC ---

    const value = {
        cartItems,
        addToCart,
        removeFromCart,
        clearCart,
        updateQuantity,
        cartTotal,
        isCartOpen,
        setIsCartOpen,
        appliedPromo,
        applyPromoCode,
        removePromoCode,
        loyaltyStatus,
        discountSummary,
    };


    return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
    const context = useContext(CartContext);
    if (!context) throw new Error('useCart musi być używane wewnątrz CartProvider');
    return context;
}