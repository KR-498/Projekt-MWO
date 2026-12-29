import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useCart } from './CartContext';
import { useAuth } from './AuthContext';
import { translateDishName } from './i18n';

function getRequiredPrepMinutes(totalPortions) {
    if (totalPortions <= 4) return 45;
    if (totalPortions <= 15) {
        const extraGroups = Math.ceil((totalPortions - 4) / 3);
        return 45 + extraGroups * 15;
    }
    return 24 * 60; // 24 godziny dla kateringu (16+ porcji)
}

function formatPrepTimeLabel(minutes, t) {
    const hUnit = t('cart.hoursUnit');
    const mUnit = t('cart.minutesUnit');
    if (minutes >= 1440) {
        return `${Math.round(minutes / 60)} ${hUnit}`;
    }
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m} ${mUnit}`;
    return m === 0 ? `${h} ${hUnit}` : `${h} ${hUnit} ${m} ${mUnit}`;
}

export default function CartSidebar() {
    const { t } = useTranslation();
    const {
        cartItems,
        cartTotal,
        isCartOpen,
        setIsCartOpen,
        removeFromCart,
        updateQuantity,
        clearCart,
        appliedPromo,
        applyPromoCode,
        removePromoCode,
        loyaltyStatus,
        discountSummary,
    } = useCart();

    // --- NOWY KOD START: Stan formularza kodu rabatowego w koszyku ---
    const [promoInput, setPromoInput] = useState('');
    const [promoLoading, setPromoLoading] = useState(false);
    const [promoFeedback, setPromoFeedback] = useState(null); // { type: 'success' | 'error', text: string }

    const handleApplyPromo = async () => {
        setPromoFeedback(null);
        setPromoLoading(true);
        try {
            const validated = await applyPromoCode(promoInput);
            setPromoInput('');
            setPromoFeedback({
                type: 'success',
                text: t('cart.promoAppliedMsg', { code: validated.code }),
            });
        } catch (err) {
            setPromoFeedback({
                type: 'error',
                text: err.message === 'Wpisz kod rabatowy.'
                    ? t('cart.promoEmptyError')
                    : err.message === 'Podany kod rabatowy jest nieprawidłowy lub nieaktywny.'
                    ? t('cart.promoInvalidError')
                    : err.message,
            });
        } finally {
            setPromoLoading(false);
        }
    };

    // --- NOWY KOD KONIEC ---

    const { user, token, isAuthenticated, setIsAuthModalOpen } = useAuth();
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState(null);

    const today = new Date().toISOString().split('T').at(0);
    const [deliveryType, setDeliveryType] = useState('pickup');
    const [customerName, setCustomerName] = useState('');
    const [customerEmail, setCustomerEmail] = useState('');
    const [phonePrefix, setPhonePrefix] = useState('+48');
    const [customPrefix, setCustomPrefix] = useState('+');
    const [customerPhone, setCustomerPhone] = useState('');
    const [deliveryStreet, setDeliveryStreet] = useState('');
    const [deliveryCity, setDeliveryCity] = useState('');
    const [deliveryNotes, setDeliveryNotes] = useState('');
    const [companyNip, setCompanyNip] = useState('');
    const [scheduledDate, setScheduledDate] = useState(today);
    const [scheduledTime, setScheduledTime] = useState('18:30');
    const [hoursInfo, setHoursInfo] = useState(null);

    useEffect(() => {
        if (user) {
            if (user.name) setCustomerName(user.name);
            if (user.email) setCustomerEmail(user.email);
            if (user.phone) {
                const digitsOnly = user.phone.replace(/^\+\d{1,3}\s*/, '').replace(/\D/g, '').slice(0, 9);
                const formatted = digitsOnly.match(/.{1,3}/g)?.join(' ') || '';
                if (formatted) setCustomerPhone(formatted);
            }
            if (user.default_street) setDeliveryStreet(user.default_street);
            if (user.default_city) setDeliveryCity(user.default_city);
        }
    }, [user, isCartOpen]);

    useEffect(() => {
        if (!scheduledDate) return;

        fetch(`http://localhost:4000/api/kitchen-hours?date=${scheduledDate}`)
            .then((res) => res.json())
            .then((data) => setHoursInfo(data))
            .catch(() => setHoursInfo(null));
    }, [scheduledDate]);

    if (!isCartOpen) return null;

    const currencyLabel = t('common.currency');
    const safeCartItems = cartItems || [];
    const totalPortions = safeCartItems.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
    const isCatering = totalPortions >= 16;
    const isOverOnlineLimit = totalPortions > 100;
    const cateringRequiresLogin = isCatering && !isAuthenticated;
    const requiredPrepMinutes = getRequiredPrepMinutes(totalPortions);
    const prepTimeLabel = formatPrepTimeLabel(requiredPrepMinutes, t);

    const discountedSubtotal = discountSummary?.discountedSubtotal ?? cartTotal;
    const discountAmount = discountSummary?.discountAmount ?? 0;
    const deliveryFee = (deliveryType === 'delivery' && !isCatering && discountedSubtotal < 150) ? 15.00 : 0.00;
    const finalTotal = Number((discountedSubtotal + deliveryFee).toFixed(2));


    const handleCustomPrefixChange = (e) => {
        const raw = e.target.value;
        const digits = raw.replace(/\D/g, '').slice(0, 3);
        if (digits.length > 0) {
            setCustomPrefix(`+${digits}`);
        } else if (raw.startsWith('+')) {
            setCustomPrefix('+');
        } else {
            setCustomPrefix('');
        }
    };

    const handlePhoneChange = (e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 9);
        const formatted = digits.match(/.{1,3}/g)?.join(' ') || '';
        setCustomerPhone(formatted);
    };

    const getTimeValidationError = () => {
        if (!scheduledDate || !scheduledTime) return t('cart.selectDateAndTime');
        if (!hoursInfo) return null;

        if (hoursInfo.isClosed) {
            return t('cart.closedOnDay');
        }

        const [year, month, day] = scheduledDate.split('-').map(Number);
        const [hours, minutes] = scheduledTime.split(':').map(Number);
        const targetDate = new Date(year, month - 1, day, hours, minutes, 0);
        const minPrepTime = new Date(Date.now() + requiredPrepMinutes * 60 * 1000);

        if (targetDate < minPrepTime) {
            return t('cart.minAdvanceError', { portions: totalPortions, prep: prepTimeLabel });
        }

        const toMinutes = (timeStr) => {
            const [h, m] = timeStr.split(':').map(Number);
            return h * 60 + m;
        };

        const reqMins = toMinutes(scheduledTime);
        const openMins = toMinutes(hoursInfo.open);
        const lastOrderMins = toMinutes(hoursInfo.lastOrder);

        if (reqMins < openMins || reqMins > lastOrderMins) {
            return t('cart.outsideKitchenHours', { open: hoursInfo.open, lastOrder: hoursInfo.lastOrder });
        }

        return null;
    };

    const timeValidationError = getTimeValidationError();
    const isOrderBlocked = isSubmitting || isOverOnlineLimit || cateringRequiresLogin || Boolean(timeValidationError);

    const handleOrderSubmit = async (e) => {
        e.preventDefault();
        setErrorMsg(null);
        if (safeCartItems.length === 0 || isOrderBlocked) return;

        setIsSubmitting(true);

        const activePrefix =
            phonePrefix === 'other'
                ? customPrefix.trim().startsWith('+')
                    ? customPrefix.trim()
                    : `+${customPrefix.trim()}`
                : phonePrefix;
        const rawPhone = customerPhone.trim();
        const fullPhone = rawPhone.startsWith('+') ? rawPhone : `${activePrefix} ${rawPhone}`;

        const orderPayload = {
            items: safeCartItems,
            customerName,
            customerEmail,
            customerPhone: fullPhone,
            deliveryType,
            deliveryStreet,
            deliveryCity,
            deliveryNotes,
            scheduledDate,
            scheduledTime,
            companyNip: isCatering ? companyNip : null,
            promoCode: appliedPromo ? appliedPromo.code : null,
        };

        try {
            const headers = { 'Content-Type': 'application/json' };
            if (token) {
                headers['Authorization'] = `Bearer ${token}`;
            }

            const response = await fetch('http://localhost:4000/api/orders', {
                method: 'POST',
                headers,
                body: JSON.stringify(orderPayload)
            });

            const data = await response.json();

            if (response.ok) {
                alert(
                    t('cart.orderSuccessAlert', {
                        name: customerName,
                        type: data.isCatering ? t('cart.cateringOrderNoun') : t('cart.regularOrderNoun'),
                        id: data.orderId,
                        date: scheduledDate,
                        time: scheduledTime,
                    })
                );
                clearCart();
                setCompanyNip('');
                setIsCartOpen(false);
            } else {
                setErrorMsg(data.error || t('cart.orderFailed'));
            }
        } catch (error) {
            console.error('Błąd sieci:', error);
            setErrorMsg(t('cart.networkError'));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="cart-overlay" onClick={() => setIsCartOpen(false)}>
            <div className="cart-sidebar" onClick={(e) => e.stopPropagation()}>
                <div className="cart-sidebar__header">
                    <h2>{t('cart.headerTitle', { count: totalPortions })}</h2>
                    <button
                        className="cart-sidebar__close"
                        aria-label={t('common.close')}
                        onClick={() => setIsCartOpen(false)}
                    >
                        ×
                    </button>
                </div>

                <div className="cart-sidebar__content">
                    {safeCartItems.length === 0 ? (
                        <p className="cart-sidebar__empty">{t('cart.empty')}</p>
                    ) : (
                        <>
                            {isOverOnlineLimit ? (
                                <div className="cart-planning__hours-hint is-closed" style={{ marginTop: 0 }}>
                                    <strong>{t('cart.overLimitTitle')}</strong>
                                    <p style={{ margin: '0.35rem 0 0' }}>
                                        {t('cart.overLimitDesc')}
                                    </p>
                                </div>
                            ) : isCatering ? (
                                <div
                                    className="delivery-info-banner"
                                    style={{
                                        borderLeftColor: 'var(--burgundy)',
                                        background: '#f7eff0',
                                    }}
                                >
                                    <strong>{t('cart.cateringBannerTitle', { count: totalPortions })}</strong>
                                    <p style={{ margin: '0.3rem 0 0', fontSize: '0.78rem' }}>
                                        {t('cart.cateringBannerDesc')}
                                    </p>
                                    {!isAuthenticated && (
                                        <div style={{ marginTop: '0.6rem' }}>
                                            <p style={{ color: '#b3261e', fontWeight: 600, margin: '0 0 0.4rem' }}>
                                                {t('cart.cateringLoginRequired')}
                                            </p>
                                            <button
                                                type="button"
                                                className="nav-login-btn"
                                                style={{
                                                    background: 'var(--burgundy)',
                                                    color: '#fff',
                                                    border: 'none',
                                                    fontSize: '0.72rem',
                                                    padding: '0.4rem 0.8rem',
                                                }}
                                                onClick={() => {
                                                    setIsCartOpen(false);
                                                    setIsAuthModalOpen(true);
                                                }}
                                            >
                                                {t('cart.cateringLoginBtn')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ) : null}

                            <ul className="cart-sidebar__list">
                                {safeCartItems.map((item, index) => (
                                    <li
                                        key={`${item.is_kids_dish ? 'kids' : 'regular'}-${item.dish_id}-${index}`}
                                        className="cart-sidebar__item"
                                    >
                                        <div className="cart-sidebar__item-info">
                                            <h4>
                                                {translateDishName(item.name)}
                                                {item.is_kids_dish && (
                                                    <span
                                                        style={{
                                                            display: 'inline-block',
                                                            marginLeft: '0.45rem',
                                                            fontSize: '0.66rem',
                                                            fontWeight: 600,
                                                            padding: '0.1rem 0.4rem',
                                                            borderRadius: '4px',
                                                            background: 'rgba(110, 30, 43, 0.14)',
                                                            color: 'var(--burgundy)',
                                                            verticalAlign: 'middle',
                                                        }}
                                                    >
                                                        {t('ranking.kidsBadge')}
                                                    </span>
                                                )}
                                            </h4>
                                            <div className="cart-sidebar__qty-selector" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.5rem 0' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => updateQuantity(item.dish_id, item.special_notes, item.quantity - 1, item.is_kids_dish)}
                                                    disabled={isSubmitting}
                                                >
                                                    -
                                                </button>
                                                <span>{item.quantity}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => updateQuantity(item.dish_id, item.special_notes, item.quantity + 1, item.is_kids_dish)}
                                                    disabled={isSubmitting}
                                                >
                                                    +
                                                </button>
                                            </div>
                                            {item.special_notes && <p className="cart-sidebar__item-notes">„{item.special_notes}”</p>}
                                        </div>
                                        <div className="cart-sidebar__item-actions">
                                            <span>{item.total_price.toFixed(2)} {currencyLabel}</span>
                                            <button
                                                type="button"
                                                onClick={() => removeFromCart(item.dish_id, item.special_notes, item.is_kids_dish)}
                                                className="cart-sidebar__delete-btn"
                                                aria-label={t('common.delete')}
                                                disabled={isSubmitting}
                                            >
                                                🗑️
                                            </button>
                                        </div>
                                    </li>
                                ))}
                            </ul>

                            <form id="order-planning-form" onSubmit={handleOrderSubmit} className="cart-planning">
                                <h3 className="cart-planning__title">{t('cart.fulfillmentTitle')}</h3>

                                <div className="cart-planning__toggle">
                                    <button
                                        type="button"
                                        className={`toggle-btn ${deliveryType === 'pickup' ? 'active' : ''}`}
                                        onClick={() => setDeliveryType('pickup')}
                                    >
                                        {t('cart.pickup')}
                                    </button>
                                    <button
                                        type="button"
                                        className={`toggle-btn ${deliveryType === 'delivery' ? 'active' : ''}`}
                                        onClick={() => setDeliveryType('delivery')}
                                    >
                                        {t('cart.delivery')}
                                    </button>
                                </div>

                                {deliveryType === 'delivery' && (
                                    <div className="cart-planning__delivery-box">
                                        <p className="delivery-info-banner">
                                            {isCatering || discountedSubtotal >= 150
                                                ? t('cart.freeDelivery')
                                                : t('cart.deliveryFeeInfo', { missing: (150 - discountedSubtotal).toFixed(2) })}
                                        </p>


                                        <div className="cart-planning__group">
                                            <label htmlFor="delivery-street">{t('cart.streetLabel')}</label>
                                            <input
                                                id="delivery-street"
                                                type="text"
                                                placeholder={t('cart.streetPlaceholder')}
                                                value={deliveryStreet}
                                                onChange={(e) => setDeliveryStreet(e.target.value)}
                                                required
                                            />
                                        </div>

                                        <div className="cart-planning__group">
                                            <label htmlFor="delivery-city">{t('cart.cityLabel')}</label>
                                            <input
                                                id="delivery-city"
                                                type="text"
                                                placeholder={t('cart.cityPlaceholder')}
                                                value={deliveryCity}
                                                onChange={(e) => setDeliveryCity(e.target.value)}
                                                required
                                            />
                                        </div>

                                        <div className="cart-planning__group">
                                            <label htmlFor="delivery-notes">{t('cart.courierNotesLabel')}</label>
                                            <input
                                                id="delivery-notes"
                                                type="text"
                                                placeholder={t('cart.courierNotesPlaceholder')}
                                                value={deliveryNotes}
                                                onChange={(e) => setDeliveryNotes(e.target.value)}
                                            />
                                        </div>
                                    </div>
                                )}

                                <div className="cart-planning__row">
                                    <div className="cart-planning__group">
                                        <label htmlFor="scheduled-date">{t('cart.dayLabel')}</label>
                                        <input
                                            id="scheduled-date"
                                            type="date"
                                            min={today}
                                            value={scheduledDate}
                                            onChange={(e) => setScheduledDate(e.target.value)}
                                            required
                                        />
                                    </div>
                                    <div className="cart-planning__group">
                                        <label htmlFor="scheduled-time">{t('cart.timeLabel')}</label>
                                        <input
                                            id="scheduled-time"
                                            type="time"
                                            value={scheduledTime}
                                            onChange={(e) => setScheduledTime(e.target.value)}
                                            required
                                        />
                                    </div>
                                </div>

                                {hoursInfo && (
                                    <p className={`cart-planning__hours-hint ${timeValidationError ? 'is-closed' : ''}`}>
                                        {timeValidationError
                                            ? `⚠️ ${timeValidationError}`
                                            : t('cart.kitchenHoursHint', {
                                                open: hoursInfo.open,
                                                lastOrder: hoursInfo.lastOrder,
                                                prep: prepTimeLabel,
                                                count: totalPortions,
                                            })}
                                    </p>
                                )}

                                {isCatering && (
                                    <div className="cart-planning__group">
                                        <label htmlFor="company-nip">{t('cart.nipLabel')}</label>
                                        <input
                                            id="company-nip"
                                            type="text"
                                            placeholder={t('cart.nipPlaceholder')}
                                            value={companyNip}
                                            onChange={(e) => setCompanyNip(e.target.value)}
                                        />
                                    </div>
                                )}

                                <h3 className="cart-planning__title" style={{ marginTop: '1rem' }}>
                                    {t('cart.contactTitle')}
                                </h3>

                                <div className="cart-planning__group">
                                    <label htmlFor="customer-name">{t('cart.nameLabel')}</label>
                                    <input
                                        id="customer-name"
                                        type="text"
                                        placeholder={t('cart.namePlaceholder')}
                                        value={customerName}
                                        onChange={(e) => setCustomerName(e.target.value)}
                                        required
                                    />
                                </div>

                                <div className="cart-planning__group">
                                    <label htmlFor="customer-phone">{t('cart.phoneLabel')}</label>
                                    <div
                                        style={{
                                            display: 'grid',
                                            gridTemplateColumns: phonePrefix === 'other' ? '115px 75px 1fr' : '115px 1fr',
                                            gap: '0.5rem',
                                        }}
                                    >
                                        <select
                                            id="cart-phone-prefix"
                                            value={phonePrefix}
                                            onChange={(e) => setPhonePrefix(e.target.value)}
                                            aria-label={t('common.countryCode')}
                                        >
                                            <option value="+48">🇵🇱 +48</option>
                                            <option value="+49">🇩🇪 +49</option>
                                            <option value="+44">🇬🇧 +44</option>
                                            <option value="+39">🇮🇹 +39</option>
                                            <option value="+380">🇺🇦 +380</option>
                                            <option value="+420">🇨🇿 +420</option>
                                            <option value="+421">🇸🇰 +421</option>
                                            <option value="+33">🇫🇷 +33</option>
                                            <option value="+34">🇪🇸 +34</option>
                                            <option value="+1">🇺🇸 +1</option>
                                            <option value="other">{t('common.other')}</option>
                                        </select>
                                        {phonePrefix === 'other' && (
                                            <input
                                                type="text"
                                                value={customPrefix}
                                                onChange={handleCustomPrefixChange}
                                                placeholder="+..."
                                                maxLength={4}
                                                pattern="\+\d{1,3}"
                                                title={t('common.prefixTitle')}
                                                aria-label={t('common.customCountryPrefix')}
                                                required
                                            />
                                        )}
                                        <input
                                            id="customer-phone"
                                            type="tel"
                                            value={customerPhone}
                                            onChange={handlePhoneChange}
                                            placeholder="600 700 800"
                                            autoComplete="tel-national"
                                            maxLength={11}
                                            pattern="[\d\s()\-]{6,15}"
                                            required
                                        />
                                    </div>
                                </div>

                                <div className="cart-planning__group">
                                    <label htmlFor="customer-email">{t('cart.emailLabel')}</label>
                                    <input
                                        id="customer-email"
                                        type="email"
                                        placeholder={t('cart.emailPlaceholder')}
                                        value={customerEmail}
                                        onChange={(e) => setCustomerEmail(e.target.value)}
                                    />
                                </div>

                                {errorMsg && (
                                    <p className="cart-planning__error">{errorMsg}</p>
                                )}
                            </form>
                        </>
                    )}
                </div>

                {safeCartItems.length > 0 && (
                    <div className="cart-sidebar__footer">
                        {/* --- NOWY KOD START: Program lojalnościowy i kod rabatowy --- */}
                        {isAuthenticated && loyaltyStatus && (
                            <div className="cart-loyalty-banner">
                                {loyaltyStatus.discountPercent > 0 ? (
                                    <div>
                                        <strong>
                                            🏅{' '}
                                            {t('cart.loyaltyActive', {
                                                percent: loyaltyStatus.discountPercent,
                                                spent: loyaltyStatus.totalSpent.toFixed(2),
                                                currency: currencyLabel,
                                            })}
                                        </strong>
                                    </div>
                                ) : (
                                    loyaltyStatus.nextTier && (
                                        <div>
                                            {t('cart.loyaltyProgress', {
                                                spent: loyaltyStatus.totalSpent.toFixed(2),
                                                remaining: loyaltyStatus.nextTier.remaining.toFixed(2),
                                                percent: loyaltyStatus.nextTier.percent,
                                                currency: currencyLabel,
                                            })}
                                        </div>
                                    )
                                )}
                            </div>
                        )}

                        <div className="cart-promo">
                            {!appliedPromo ? (
                                <div className="cart-promo__row">
                                    <input
                                        type="text"
                                        className="cart-promo__input"
                                        placeholder={t('cart.promoPlaceholder')}
                                        value={promoInput}
                                        onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleApplyPromo();
                                            }
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onClick={handleApplyPromo}
                                        disabled={promoLoading || !promoInput.trim()}
                                        className="admin-settings-modal__cancel cart-promo__apply-btn"
                                    >
                                        {promoLoading ? '...' : t('cart.promoApply')}
                                    </button>
                                </div>
                            ) : (
                                <div className="cart-promo__active">
                                    <span>
                                        🎟️ <strong>{t('cart.promoActive', { code: appliedPromo.code })}</strong> (
                                        {appliedPromo.discountType === 'percent'
                                            ? `-${Number(appliedPromo.discountValue)}%`
                                            : `-${Number(appliedPromo.discountValue).toFixed(2)} ${currencyLabel}`}
                                        )
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            removePromoCode();
                                            setPromoFeedback(null);
                                        }}
                                        className="cart-promo__remove-btn"
                                        title={t('cart.promoRemoveTitle')}
                                    >
                                        ✕
                                    </button>
                                </div>
                            )}

                            {promoFeedback && (
                                <p className={`cart-promo__feedback ${promoFeedback.type === 'error' ? 'is-error' : 'is-success'}`}>
                                    {promoFeedback.text}
                                </p>
                            )}

                            {discountSummary?.promoIgnoredBecauseLower && (
                                <p className="cart-promo__hint">
                                    ℹ️ {t('cart.promoLowerHint')}
                                </p>
                            )}
                        </div>

                        {discountAmount > 0 && (
                            <div className="cart-sidebar__sub-row cart-sidebar__discount-row">
                                <span>
                                    {t('cart.discountRow', {
                                        label:
                                            discountSummary.appliedType === 'loyalty'
                                                ? t('cart.loyaltyTierLabel', { percent: loyaltyStatus.discountPercent })
                                                : `${t('cart.promoCodeLabel', { code: appliedPromo.code })} (${
                                                      appliedPromo.discountType === 'percent'
                                                          ? `-${Number(appliedPromo.discountValue)}%`
                                                          : `-${Number(appliedPromo.discountValue).toFixed(2)} ${currencyLabel}`
                                                  })`,
                                    })}
                                </span>
                                <span>-{discountAmount.toFixed(2)} {currencyLabel}</span>
                            </div>
                        )}
                        {/* --- NOWY KOD KONIEC --- */}



                        {deliveryType === 'delivery' && (
                            <div className="cart-sidebar__sub-row">
                                <span>{t('cart.deliveryRow')}</span>
                                <span>{deliveryFee === 0 ? t('cart.free') : `${deliveryFee.toFixed(2)} ${currencyLabel}`}</span>
                            </div>
                        )}
                        <div className="cart-sidebar__total">
                            <span>{t('cart.totalRow')}</span>
                            <strong>{finalTotal.toFixed(2)} {currencyLabel}</strong>
                        </div>

                        <button
                            type="submit"
                            form="order-planning-form"
                            className="cart-sidebar__submit-btn"
                            disabled={isOrderBlocked}
                        >
                            {isSubmitting
                                ? t('common.processing')
                                : isCatering
                                    ? t('cart.submitCatering')
                                    : t('cart.submitRegular')}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
