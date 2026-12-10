import { createContext, useContext, useState, useMemo, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';

const CartContext = createContext(null);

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