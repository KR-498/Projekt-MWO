import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import { useCart } from './CartContext';
import { translateDishName, translatePrepTimeLabel } from './i18n';

const API_URL = 'http://localhost:4000';

function parsePrice(val) {
    const parsed = Number.parseFloat(String(val ?? 0).replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
}

function getCurrentDishPrice(dish) {
    return parsePrice(dish?.promo_price ?? dish?.discount_price ?? dish?.price);
}

function hasActivePromo(dish) {
    if (!dish) return false;
    const basePrice = parsePrice(dish.price);
    const promoRaw = dish.promo_price ?? dish.discount_price;
    if (promoRaw === null || promoRaw === undefined) return false;
    const promoPrice = parsePrice(promoRaw);
    if (promoPrice <= 0 || promoPrice >= basePrice) return false;
    if (dish.promo_expires_at && new Date(dish.promo_expires_at) <= new Date()) {
        return false;
    }
    return true;
}

function getDiscountPercent(dish) {
    if (!hasActivePromo(dish)) return 0;
    const basePrice = parsePrice(dish.price);
    const promoPrice = parsePrice(dish.promo_price ?? dish.discount_price);
    return Math.round((1 - promoPrice / basePrice) * 100);
}

function getDishUnavailabilityReason(dish, t) {
    if (!dish) {
        return t('orders.reasonRemoved', { defaultValue: 'Brak w menu' });
    }
    const status = String(dish.availability_status || 'available').toLowerCase();
    if (status === 'sold_out') {
        return t('orders.reasonSoldOut', { defaultValue: 'Wyprzedane' });
    }
    if (status === 'out_of_stock') {
        return t('orders.reasonOutOfStock', { defaultValue: 'Brak w magazynie' });
    }
    if (dish.is_available === false) {
        return t('orders.reasonUnavailable', { defaultValue: 'Niedostępne' });
    }
    return null;
}

export default function MyOrdersModal({ isOpen, onClose }) {
    const { t } = useTranslation();
    const { token } = useAuth();
    const { addToCart, setIsCartOpen } = useCart();
    const [orders, setOrders] = useState([]);
    const [menuData, setMenuData] = useState({ regular: [], child: [] });
    const [menuLoaded, setMenuLoaded] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [actionMsg, setActionMsg] = useState(null);
    const [warningMsg, setWarningMsg] = useState(null);
    const [cancellingId, setCancellingId] = useState(null);
    const [reorderingId, setReorderingId] = useState(null);
    const [activeTab, setActiveTab] = useState('upcoming'); // 'upcoming' | 'past'
    const [isDark, setIsDark] = useState(() =>
        typeof document !== 'undefined' &&
        document.documentElement.getAttribute('data-theme') === 'dark'
    );

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const root = document.documentElement;
        const syncTheme = () => setIsDark(root.getAttribute('data-theme') === 'dark');
        syncTheme();

        const observer = new MutationObserver(syncTheme);
        observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
        return () => observer.disconnect();
    }, []);

    const fetchMenuData = useCallback(async () => {
        try {
            const [regularRes, childRes] = await Promise.all([
                fetch(`${API_URL}/api/dishes`),
                fetch(`${API_URL}/api/child-dishes`),
            ]);

            const regularData = regularRes.ok ? await regularRes.json() : [];
            const childData = childRes.ok ? await childRes.json() : [];

            const regularDishes = (Array.isArray(regularData) ? regularData : []).map((d) => ({
                ...d,
                is_kids_dish: false,
            }));
            const childDishes = (Array.isArray(childData) ? childData : []).map((d) => ({
                ...d,
                is_kids_dish: true,
            }));

            const loaded = { regular: regularDishes, child: childDishes };
            setMenuData(loaded);
            setMenuLoaded(true);
            return loaded;
        } catch {
            return { regular: [], child: [] };
        }
    }, []);

    const fetchMyOrders = useCallback(async () => {
        if (!token) return;
        setLoading(true);
        setError(null);
        try {
            const [res] = await Promise.all([
                fetch(`${API_URL}/api/orders/my`, {
                    headers: {
                        Authorization: `Bearer ${token}`,
                    },
                }),
                fetchMenuData(),
            ]);
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || t('orders.fetchError'));
            }
            setOrders(Array.isArray(data) ? data : []);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [token, t, fetchMenuData]);

    useEffect(() => {
        if (isOpen) {
            setActionMsg(null);
            setWarningMsg(null);
            fetchMyOrders();
        }
    }, [isOpen, fetchMyOrders]);

    // Odświeżenie dostępności i promocji, gdy admin zmieni coś w tle
    useEffect(() => {
        if (!isOpen) return;
        const onDishesUpdated = () => {
            fetchMenuData();
        };
        window.addEventListener('dishes-updated', onDishesUpdated);
        return () => window.removeEventListener('dishes-updated', onDishesUpdated);
    }, [isOpen, fetchMenuData]);

    if (!isOpen) return null;

    const currencyLabel = t('common.currency');

    const normalizeName = (name) => String(name || '').trim().toLowerCase();

    const findCurrentDish = (item, sourceMenu = menuData) => {
        const regularDishes = sourceMenu.regular || [];
        const childDishes = sourceMenu.child || [];
        const allDishes = [...regularDishes, ...childDishes];

        if (item.dish_id !== null && item.dish_id !== undefined) {
            return regularDishes.find((d) => Number(d.id) === Number(item.dish_id)) || null;
        }
        const targetName = normalizeName(item.dish_name);
        return (
            childDishes.find((d) => normalizeName(d.name) === targetName) ||
            allDishes.find((d) => normalizeName(d.name) === targetName) ||
            null
        );
    };

    const getOrderReorderState = (order, sourceMenu = menuData) => {
        const items = Array.isArray(order.items) ? order.items : [];
        if (items.length === 0) {
            return {
                canReorder: false,
                allUnavailable: true,
                unavailableItems: [],
                summaryReason: t('orders.reorderEmpty', {
                    defaultValue: 'Brak pozycji do ponownego zamówienia.',
                }),
            };
        }

        if (!menuLoaded && sourceMenu === menuData) {
            return {
                canReorder: true,
                allUnavailable: false,
                unavailableItems: [],
                summaryReason: null,
            };
        }

        const unavailableItems = items
            .map((item) => {
                const matchedDish = findCurrentDish(item, sourceMenu);
                const reason = getDishUnavailabilityReason(matchedDish, t);
                if (!reason) return null;
                return {
                    name: translateDishName(item.dish_name),
                    reason,
                };
            })
            .filter(Boolean);

        const allUnavailable = unavailableItems.length === items.length;
        const canReorder = !allUnavailable;

        let summaryReason = null;
        if (allUnavailable) {
            const uniqueReasons = Array.from(new Set(unavailableItems.map((u) => u.reason)));
            if (uniqueReasons.length === 1) {
                summaryReason = t('orders.reorderBlockedSingleReason', {
                    reason: uniqueReasons[0],
                    defaultValue: `Niedostępne: ${uniqueReasons[0].toLowerCase()}.`,
                });
            } else {
                summaryReason = unavailableItems
                    .map((u) => `${u.name} (${u.reason.toLowerCase()})`)
                    .join(', ');
            }
        } else if (unavailableItems.length > 0) {
            summaryReason = t('orders.reorderPartialWarning', {
                items: unavailableItems.map((u) => `${u.name} — ${u.reason.toLowerCase()}`).join(', '),
                defaultValue: `Pominięte przy ponowieniu: ${unavailableItems
                    .map((u) => `${u.name} (${u.reason.toLowerCase()})`)
                    .join(', ')}.`,
            });
        }

        return {
            canReorder,
            allUnavailable,
            unavailableItems,
            summaryReason,
        };
    };

    const handleCancelOrder = async (order) => {
        const confirmed = window.confirm(
            t('orders.confirmCancel', {
                id: order.id,
                date: order.scheduled_date,
                time: order.scheduled_time,
            })
        );
        if (!confirmed) return;

        setCancellingId(order.id);
        setError(null);
        setActionMsg(null);
        setWarningMsg(null);

        try {
            const res = await fetch(`${API_URL}/api/orders/${order.id}/cancel`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || t('orders.cancelError'));
            }
            setActionMsg(t('orders.cancelSuccess', { id: order.id }));
            await fetchMyOrders();
        } catch (err) {
            setError(err.message);
        } finally {
            setCancellingId(null);
        }
    };

    const handleReorder = async (order) => {
        if (!Array.isArray(order.items) || order.items.length === 0) return;

        setReorderingId(order.id);
        setError(null);
        setActionMsg(null);
        setWarningMsg(null);

        try {
            const freshMenu = await fetchMenuData();
            const reorderState = getOrderReorderState(order, freshMenu);

            if (!reorderState.canReorder) {
                setWarningMsg(
                    t('orders.reorderAllUnavailable', {
                        id: order.id,
                        reason: reorderState.summaryReason || '',
                        defaultValue: `Nie można ponowić zamówienia #${order.id} — ${
                            reorderState.summaryReason || 'wszystkie pozycje są obecnie niedostępne.'
                        }`,
                    })
                );
                return;
            }

            let addedCount = 0;
            const skippedDetails = [];

            for (const item of order.items) {
                const qty = Math.max(1, Number(item.quantity) || 1);
                const notes = item.special_notes || '';
                const matchedDish = findCurrentDish(item, freshMenu);
                const reason = getDishUnavailabilityReason(matchedDish, t);

                if (reason) {
                    skippedDetails.push(`${translateDishName(item.dish_name)} (${reason.toLowerCase()})`);
                    continue;
                }

                const unitPrice = getCurrentDishPrice(matchedDish);

                addToCart({
                    dish_id: Number(matchedDish.id),
                    name: matchedDish.name,
                    price: unitPrice,
                    quantity: qty,
                    total_price: Number((unitPrice * qty).toFixed(2)),
                    special_notes: notes,
                    is_kids_dish: Boolean(matchedDish.is_kids_dish),
                    image: matchedDish.image ?? matchedDish.image_url ?? undefined,
                });

                addedCount += qty;
            }

            if (addedCount > 0) {
                setActionMsg(
                    t('orders.reorderSuccess', {
                        id: order.id,
                        count: addedCount,
                        defaultValue: `Dodano do koszyka (${addedCount} szt.) z zamówienia #${order.id}.`,
                    })
                );
            }

            if (skippedDetails.length > 0) {
                setWarningMsg(
                    t('orders.reorderSkipped', {
                        items: skippedDetails.join(', '),
                        defaultValue: `Niedostępne pozycje zostały pominięte: ${skippedDetails.join(', ')}.`,
                    })
                );
            }

            if (addedCount > 0 && skippedDetails.length === 0) {
                setIsCartOpen(true);
            } else if (addedCount === 0 && skippedDetails.length === 0) {
                setError(
                    t('orders.reorderEmpty', {
                        defaultValue: 'Nie udało się dodać żadnej pozycji z tego zamówienia.',
                    })
                );
            }
        } catch (err) {
            setError(err.message);
        } finally {
            setReorderingId(null);
        }
    };

    const now = new Date();
    const isOrderUpcoming = (order) => {
        const status = String(order.status || 'pending').toLowerCase();
        if (status === 'cancelled' || status === 'completed') return false;
        const [y, m, d] = String(order.scheduled_date).split('-').map(Number);
        const [hh, mm] = String(order.scheduled_time).split(':').map(Number);
        const target = new Date(y, m - 1, d, hh, mm, 0);
        return target >= now;
    };

    const upcomingOrders = orders.filter(isOrderUpcoming);
    const pastOrders = orders.filter((o) => !isOrderUpcoming(o));
    const displayedOrders = activeTab === 'upcoming' ? upcomingOrders : pastOrders;

    const getStatusLabel = (status) => {
        switch (String(status || 'pending').toLowerCase()) {
            case 'cancelled':
                return {
                    text: t('orders.statusCancelled'),
                    color: isDark ? '#ff8a80' : '#b3261e',
                    bg: isDark ? 'rgba(179, 38, 30, 0.22)' : '#fdecea',
                    border: isDark ? 'rgba(255, 138, 128, 0.35)' : 'transparent',
                };
            case 'completed':
                return {
                    text: t('orders.statusCompleted'),
                    color: isDark ? '#81c784' : '#2e7d32',
                    bg: isDark ? 'rgba(46, 125, 50, 0.22)' : '#edf7ed',
                    border: isDark ? 'rgba(129, 199, 132, 0.35)' : 'transparent',
                };
            case 'confirmed':
                return {
                    text: t('orders.statusConfirmed'),
                    color: isDark ? '#81c784' : '#2e7d32',
                    bg: isDark ? 'rgba(46, 125, 50, 0.22)' : '#edf7ed',
                    border: isDark ? 'rgba(129, 199, 132, 0.35)' : 'transparent',
                };
            default:
                return {
                    text: t('orders.statusPending'),
                    color: isDark ? '#f2b8c6' : '#6e1e2b',
                    bg: isDark ? 'rgba(110, 30, 43, 0.32)' : '#f7eff0',
                    border: isDark ? 'rgba(242, 184, 198, 0.32)' : 'transparent',
                };
        }
    };

    const cancelButtonStyle = {
        background: isDark ? 'rgba(179, 38, 30, 0.22)' : '#fdecea',
        color: isDark ? '#ff8a80' : '#b3261e',
        border: isDark ? '1px solid rgba(255, 138, 128, 0.35)' : '1px solid #f5c2c0',
        padding: '0.4rem 0.85rem',
        lineHeight: 1.2,
        borderRadius: '4px',
        fontSize: '0.78rem',
        fontWeight: 600,
        cursor: 'pointer',
    };

    const getReorderButtonStyle = (disabled) => ({
        background: disabled ? (isDark ? '#332a24' : '#e5dfd7') : 'var(--burgundy)',
        color: disabled ? 'var(--muted)' : '#ffffff',
        border: disabled ? '1px solid var(--line)' : '1px solid var(--burgundy)',
        padding: '0.4rem 0.85rem',
        lineHeight: 1.2,
        borderRadius: '4px',
        fontSize: '0.78rem',
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: reorderingId !== null ? 0.7 : 1,
    });

    const promoBadgeStyle = {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '0.12rem 0.45rem',
        borderRadius: '999px',
        fontSize: '0.68rem',
        fontWeight: 700,
        letterSpacing: '0.03em',
        background: isDark ? 'rgba(179, 38, 30, 0.28)' : '#fdecea',
        color: isDark ? '#ff9e96' : '#b3261e',
        border: isDark ? '1px solid rgba(255, 158, 150, 0.38)' : '1px solid rgba(179, 38, 30, 0.25)',
        marginLeft: '0.45rem',
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
    };

    const unavailableBadgeStyle = {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '0.12rem 0.45rem',
        borderRadius: '999px',
        fontSize: '0.68rem',
        fontWeight: 600,
        background: isDark ? 'rgba(179, 38, 30, 0.22)' : '#fdecea',
        color: isDark ? '#ff8a80' : '#b3261e',
        border: isDark ? '1px solid rgba(255, 138, 128, 0.35)' : '1px solid #f5c2c0',
        marginLeft: '0.45rem',
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
    };

    return (
        <div className="cart-overlay" onClick={onClose}>
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    background: 'var(--cream)',
                    color: 'var(--ink)',
                    width: '100%',
                    maxWidth: '620px',
                    maxHeight: '88vh',
                    overflowY: 'auto',
                    margin: 'auto',
                    padding: '2rem',
                    borderRadius: '8px',
                    boxShadow: '0 20px 50px rgba(0,0,0,0.22)',
                    position: 'relative',
                }}
            >
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={t('common.close')}
                    style={{
                        position: 'absolute',
                        top: '1rem',
                        right: '1.2rem',
                        background: 'none',
                        border: 'none',
                        fontSize: '1.6rem',
                        cursor: 'pointer',
                        color: 'var(--muted)',
                    }}
                >
                    ×
                </button>

                <h2
                    style={{
                        fontFamily: 'var(--serif)',
                        color: 'var(--ink)',
                        marginBottom: '1.2rem',
                        textAlign: 'center',
                    }}
                >
                    {t('orders.title')}
                </h2>

                <div className="cart-planning__toggle" style={{ marginBottom: '1.25rem' }}>
                    <button
                        type="button"
                        className={`toggle-btn ${activeTab === 'upcoming' ? 'active' : ''}`}
                        onClick={() => setActiveTab('upcoming')}
                    >
                        {t('orders.tabUpcoming', { count: upcomingOrders.length })}
                    </button>
                    <button
                        type="button"
                        className={`toggle-btn ${activeTab === 'past' ? 'active' : ''}`}
                        onClick={() => setActiveTab('past')}
                    >
                        {t('orders.tabPast', { count: pastOrders.length })}
                    </button>
                </div>

                {error && <p className="cart-planning__error" style={{ marginBottom: '1rem' }}>{error}</p>}
                {actionMsg && (
                    <div
                        className="delivery-info-banner"
                        style={{
                            borderLeftColor: 'var(--olive)',
                            background: 'var(--success-bg)',
                            color: 'var(--success-text)',
                        }}
                    >
                        {actionMsg}
                    </div>
                )}
                {warningMsg && (
                    <div
                        className="delivery-info-banner"
                        style={{
                            borderLeftColor: 'var(--warning-text)',
                            background: 'var(--warning-bg)',
                            color: 'var(--warning-text)',
                        }}
                    >
                        {warningMsg}
                    </div>
                )}

                {loading ? (
                    <p style={{ textAlign: 'center', color: 'var(--muted)', padding: '2rem 0' }}>
                        {t('orders.loading')}
                    </p>
                ) : displayedOrders.length === 0 ? (
                    <p style={{ textAlign: 'center', color: 'var(--muted)', padding: '2rem 0' }}>
                        {activeTab === 'upcoming'
                            ? t('orders.emptyUpcoming')
                            : t('orders.emptyPast')}
                    </p>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        {displayedOrders.map((order) => {
                            const statusBadge = getStatusLabel(order.status);
                            const reorderState = getOrderReorderState(order);
                            const isReorderDisabled = reorderingId === order.id || !reorderState.canReorder;

                            return (
                                <div
                                    key={order.id}
                                    style={{
                                        background: 'var(--surface)',
                                        color: 'var(--ink)',
                                        border: '1px solid var(--line)',
                                        borderRadius: '6px',
                                        padding: '1.1rem 1.25rem',
                                    }}
                                >
                                    <div
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            flexWrap: 'wrap',
                                            gap: '0.5rem',
                                            paddingBottom: '0.75rem',
                                            borderBottom: '1px solid var(--line)',
                                        }}
                                    >
                                        <div>
                                            <strong style={{ fontSize: '1rem', color: 'var(--ink)' }}>
                                                {t('orders.orderNumber', { id: order.id })}
                                            </strong>
                                            {order.is_catering && (
                                                <span
                                                    style={{
                                                        marginLeft: '0.5rem',
                                                        background: 'var(--burgundy)',
                                                        color: '#fff',
                                                        fontSize: '0.65rem',
                                                        padding: '2px 7px',
                                                        borderRadius: '4px',
                                                        textTransform: 'uppercase',
                                                        letterSpacing: '0.06em',
                                                    }}
                                                >
                                                    {t('orders.cateringBadge')}
                                                </span>
                                            )}
                                            <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginTop: '0.2rem' }}>
                                                {t('orders.scheduledFor')} <strong style={{ color: 'var(--ink)' }}>{order.scheduled_date}</strong>{' '}
                                                {t('orders.atTime')}{' '}
                                                <strong style={{ color: 'var(--ink)' }}>{order.scheduled_time}</strong> •{' '}
                                                {order.delivery_type === 'delivery'
                                                    ? t('orders.deliveryTo', {
                                                        street: order.delivery_street,
                                                        city: order.delivery_city,
                                                    })
                                                    : t('orders.pickup')}
                                            </div>
                                        </div>

                                        <span
                                            style={{
                                                background: statusBadge.bg,
                                                color: statusBadge.color,
                                                border: `1px solid ${statusBadge.border}`,
                                                fontSize: '0.74rem',
                                                fontWeight: 600,
                                                padding: '0.25rem 0.65rem',
                                                borderRadius: '4px',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            {statusBadge.text}
                                        </span>
                                    </div>

                                    <ul style={{ listStyle: 'none', padding: '0.75rem 0', margin: 0, fontSize: '0.88rem' }}>
                                        {order.items.map((item) => {
                                            const currentDish = findCurrentDish(item);
                                            const unavailableReason = menuLoaded
                                                ? getDishUnavailabilityReason(currentDish, t)
                                                : null;
                                            const isPromoNow = !unavailableReason && hasActivePromo(currentDish);
                                            const discountPercent = getDiscountPercent(currentDish);
                                            const qty = Number(item.quantity) || 1;
                                            const paidLineTotal = parsePrice(item.price) * qty;
                                            const currentUnitPromo = isPromoNow
                                                ? getCurrentDishPrice(currentDish)
                                                : 0;
                                            const currentLineRegular = isPromoNow
                                                ? parsePrice(currentDish.price) * qty
                                                : 0;
                                            const currentLinePromo = isPromoNow
                                                ? currentUnitPromo * qty
                                                : 0;

                                            return (
                                                <li
                                                    key={item.id}
                                                    style={{
                                                        display: 'flex',
                                                        justifyContent: 'space-between',
                                                        alignItems: 'flex-start',
                                                        gap: '0.75rem',
                                                        padding: '0.35rem 0',
                                                        color: unavailableReason ? 'var(--muted)' : 'var(--ink)',
                                                    }}
                                                >
                                                    <div>
                                                        <span>
                                                            {translateDishName(item.dish_name)}{' '}
                                                            <strong>× {item.quantity}</strong>
                                                            {item.special_notes && (
                                                                <em style={{ color: 'var(--muted)', marginLeft: '0.4rem' }}>
                                                                    ({item.special_notes})
                                                                </em>
                                                            )}
                                                        </span>
                                                        {unavailableReason && (
                                                            <span style={unavailableBadgeStyle}>
                                                                {unavailableReason}
                                                            </span>
                                                        )}
                                                        {isPromoNow && (
                                                            <span style={promoBadgeStyle}>
                                                                {t('orders.promoNowBadge', {
                                                                    percent: discountPercent,
                                                                    defaultValue: `Teraz w promocji -${discountPercent}%`,
                                                                })}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                                        <div>
                                                            {paidLineTotal.toFixed(2)} {currencyLabel}
                                                        </div>
                                                        {isPromoNow && (
                                                            <div
                                                                style={{
                                                                    fontSize: '0.75rem',
                                                                    marginTop: '0.1rem',
                                                                    display: 'flex',
                                                                    justifyContent: 'flex-end',
                                                                    alignItems: 'center',
                                                                    gap: '0.35rem',
                                                                }}
                                                            >
                                                                <span
                                                                    style={{
                                                                        color: 'var(--muted)',
                                                                        textDecoration: 'line-through',
                                                                    }}
                                                                >
                                                                    {currentLineRegular.toFixed(2)} {currencyLabel}
                                                                </span>
                                                                <strong
                                                                    style={{
                                                                        color: isDark ? '#ff9e96' : '#b3261e',
                                                                    }}
                                                                >
                                                                    {currentLinePromo.toFixed(2)} {currencyLabel}
                                                                </strong>
                                                            </div>
                                                        )}
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>

                                    <div
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            flexWrap: 'wrap',
                                            gap: '0.75rem',
                                            paddingTop: '0.75rem',
                                            borderTop: '1px solid var(--line)',
                                        }}
                                    >
                                        <div style={{ fontSize: '0.92rem', color: 'var(--ink)' }}>
                                            {t('orders.totalLabel')}{' '}
                                            <strong>{Number(order.total_price).toFixed(2)} {currencyLabel}</strong>
                                            {Number(order.delivery_fee) > 0 && (
                                                <small style={{ color: 'var(--muted)', marginLeft: '0.35rem' }}>
                                                    {t('orders.includingDelivery', { fee: Number(order.delivery_fee).toFixed(2) })}
                                                </small>
                                            )}
                                        </div>

                                        <div
                                            style={{
                                                display: 'flex',
                                                flexDirection: 'column',
                                                alignItems: 'flex-end',
                                                gap: '0.35rem',
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                {activeTab === 'upcoming' && String(order.status).toLowerCase() !== 'cancelled' && (
                                                    order.canCancel ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCancelOrder(order)}
                                                            disabled={cancellingId === order.id}
                                                            style={cancelButtonStyle}
                                                        >
                                                            {cancellingId === order.id ? t('orders.cancelling') : t('orders.cancelBtn')}
                                                        </button>
                                                    ) : (
                                                        <span style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>
                                                            {t('orders.cancelDeadlineInfo', {
                                                                time: translatePrepTimeLabel(order.requiredCancelLabel),
                                                            })}
                                                        </span>
                                                    )
                                                )}

                                                <button
                                                    type="button"
                                                    onClick={() => handleReorder(order)}
                                                    disabled={isReorderDisabled}
                                                    title={reorderState.summaryReason || undefined}
                                                    style={getReorderButtonStyle(isReorderDisabled)}
                                                >
                                                    {reorderingId === order.id
                                                        ? t('orders.reordering', { defaultValue: 'Dodawanie...' })
                                                        : t('orders.reorderBtn', { defaultValue: 'Zamów ponownie' })}
                                                </button>
                                            </div>

                                            {reorderState.summaryReason && (
                                                <span
                                                    style={{
                                                        fontSize: '0.73rem',
                                                        color: isDark ? '#ff9e96' : '#b3261e',
                                                        textAlign: 'right',
                                                        maxWidth: '340px',
                                                    }}
                                                >
                                                    {reorderState.summaryReason}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}