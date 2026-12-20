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

    const { user } = useAuth();
    const prevUserRef = useRef(user);

    // Automatyczne czyszczenie koszyka wyłącznie w momencie wylogowania (user -> null)
    useEffect(() => {
        if (prevUserRef.current && !user) {
            setCartItems([]);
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

    const clearCart = () => setCartItems([]);

    const cartTotal = useMemo(() => {
        return cartItems.reduce((sum, item) => sum + item.total_price, 0);
    }, [cartItems]);

    const value = {
        cartItems,
        addToCart,
        removeFromCart,
        clearCart,
        updateQuantity,
        cartTotal,
        isCartOpen,
        setIsCartOpen,
    };

    return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
    const context = useContext(CartContext);
    if (!context) throw new Error('useCart musi być używane wewnątrz CartProvider');
    return context;
}