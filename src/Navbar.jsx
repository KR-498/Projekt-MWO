import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCart } from './CartContext';
import { useAuth } from './AuthContext';
import CartSidebar from './CartSidebar';
import MyOrdersModal from './MyOrdersModal';
import logo from './assets/logo.png';
import OpeningStatusBadge from './OpeningStatusBadge';

export default function Navbar() {
    const { t } = useTranslation();
    const { cartItems, setIsCartOpen } = useCart();
    const { user, isAuthenticated, isAdmin, setIsAuthModalOpen, setIsAdminSettingsOpen, logout } = useAuth();
    const [isMyOrdersOpen, setIsMyOrdersOpen] = useState(false);

    const totalItemsCount = cartItems.reduce((total, item) => total + item.quantity, 0);

    return (
        <header id="hednav">
            <div className="site-brand">
                <NavLink to="/" className="brand" style={{ textDecoration: 'none' }}>
                    <img
                        src={logo}
                        alt="Sapore & Amore Logo"
                        className="brand-logo"
                    />
                    <div>
                        <strong>SAPORE & AMORE</strong>
                        <small>RISTORANTE ITALIANO</small>
                    </div>
                </NavLink>
                <OpeningStatusBadge />
            </div>

            <nav className="nav" style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
                <div className="nav-links">
                    <NavLink to="/" end className={({ isActive }) => isActive ? "nav-reserve" : ""}>{t('nav.home')}</NavLink>
                    <NavLink to="/menu" className={({ isActive }) => isActive ? "nav-reserve" : ""}>{t('nav.menu')}</NavLink>
                    <NavLink to="/ranking" className={({ isActive }) => isActive ? "nav-reserve" : ""}>{t('nav.ranking')}</NavLink>
                    <NavLink to="/about" className={({ isActive }) => isActive ? "nav-reserve" : ""}>{t('nav.about')}</NavLink>
                    <NavLink to="/reservation" className={({ isActive }) => isActive ? "nav-reserve" : ""}>{t('nav.reservations')}</NavLink>
                    <NavLink to="/kontakt" className={({ isActive }) => isActive ? "nav-reserve" : ""}>{t('nav.contact')}</NavLink>
                </div>

                {/* SEKCJA KONTA UŻYTKOWNIKA */}
                {isAuthenticated ? (
                    <div className="nav-user">
                        <span className="nav-user__greeting">
                            {t('nav.greeting')} <strong>{user.name.split(' ').at(0)}</strong>
                        </span>
                        <button
                            type="button"
                            onClick={() => setIsMyOrdersOpen(true)}
                            className="nav-orders-btn"
                        >
                            {t('nav.myOrders')}
                        </button>
                        {isAdmin && (
                            <button
                                type="button"
                                onClick={() => setIsAdminSettingsOpen(true)}
                                className="nav-admin-settings-btn"
                                title={t('nav.adminSettings')}
                                aria-label={t('nav.adminSettings')}
                            >
                                <svg
                                    viewBox="0 0 24 24"
                                    width="18"
                                    height="18"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                >
                                    <circle cx="12" cy="12" r="3" />
                                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                                </svg>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={logout}
                            className="nav-user__logout"
                        >
                            {t('nav.logout')}
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => setIsAuthModalOpen(true)}
                        className="nav-login-btn"
                    >
                        {t('nav.login')}
                    </button>
                )}

                <button
                    className="navbar-cart-btn"
                    aria-label={t('nav.openCart')}
                    onClick={() => setIsCartOpen(true)}
                    style={{ position: 'relative', background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.4rem', padding: '5px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                >
                    🛒
                    {totalItemsCount > 0 && (
                        <span className="navbar-cart-badge">
                            {totalItemsCount}
                        </span>
                    )}
                </button>
            </nav>
            
            <CartSidebar />
            <MyOrdersModal isOpen={isMyOrdersOpen} onClose={() => setIsMyOrdersOpen(false)} />
        </header>
    );
}
