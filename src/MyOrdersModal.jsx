import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from './AuthContext';
import { translateDishName, translatePrepTimeLabel } from './i18n';

export default function MyOrdersModal({ isOpen, onClose }) {
    const { t } = useTranslation();
    const { token } = useAuth();
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [actionMsg, setActionMsg] = useState(null);
    const [cancellingId, setCancellingId] = useState(null);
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

    const fetchMyOrders = useCallback(async () => {
        if (!token) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch('http://localhost:4000/api/orders/my', {
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            });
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
    }, [token, t]);

    useEffect(() => {
        if (isOpen) {
            setActionMsg(null);
            fetchMyOrders();
        }
    }, [isOpen, fetchMyOrders]);

    if (!isOpen) return null;

    const currencyLabel = t('common.currency');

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

        try {
            const res = await fetch(`http://localhost:4000/api/orders/${order.id}/cancel`, {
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
                        style={{ borderLeftColor: '#2e7d32', background: '#edf7ed', color: '#1e4620' }}
                    >
                        {actionMsg}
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
                                        {order.items.map((item) => (
                                            <li
                                                key={item.id}
                                                style={{
                                                    display: 'flex',
                                                    justifyContent: 'space-between',
                                                    padding: '0.2rem 0',
                                                    color: 'var(--ink)',
                                                }}
                                            >
                                                <span>
                                                    {translateDishName(item.dish_name)} <strong>× {item.quantity}</strong>
                                                    {item.special_notes && (
                                                        <em style={{ color: 'var(--muted)', marginLeft: '0.4rem' }}>
                                                            ({item.special_notes})
                                                        </em>
                                                    )}
                                                </span>
                                                <span style={{ color: 'var(--ink)' }}>
                                                    {(Number(item.price) * Number(item.quantity)).toFixed(2)} {currencyLabel}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>

                                    <div
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'baseline',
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
