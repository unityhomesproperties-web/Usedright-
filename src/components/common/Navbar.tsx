import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  ShoppingCart,
  User,
  Compass,
  MessageSquare,
  Store,
  ShieldCheck,
  LayoutGrid,
  Package,
  ClipboardList,
  MoreHorizontal,
  X,
  CreditCard,
  Tag,
  Star,
  Megaphone,
  FileCheck,
  Settings,
  LogOut,
  ChevronDown,
  Activity,
  Bell,
  CheckCheck,
  Heart,
  TrendingDown,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Wrench,
} from 'lucide-react';
import { AppNotification, CategoryConfig, DemoRole } from '../../types/marketplace';
import { Logo } from './Logo';
import { SculptedIconBadge } from './SculptedIconBadge';

export type VendorNavTab =
  | 'overview'
  | 'products'
  | 'orders'
  | 'messages'
  | 'tools'
  | 'activity'
  | 'storefront'
  | 'promotions'
  | 'reviews'
  | 'marketing'
  | 'holds'
  | 'warranties'
  | 'evidence'
  | 'settings';

interface NavbarProps {
  currentRole: DemoRole;
  activeView: string;
  customerSubScreen?: string;
  isCartOpen?: boolean;
  hideVendorMobileNav?: boolean;
  onNavigate: (view: string, extra?: any) => void;
  activeCategories: CategoryConfig[];
  cartCount: number;
  onOpenCart: () => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onOpenSearchOverlay?: () => void;
  onOpenProtectionModal: () => void;
  onOpenHowItWorksModal: () => void;
  onOpenInspectionEducationModal?: () => void;
  onOpenAuthModal: (mode?: 'login' | 'register', contextMessage?: string) => void;
  onSignOut?: () => void;
  notifications?: AppNotification[];
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onNotificationClick?: (notif: AppNotification) => void;
  unreadMessagesCount: number;
  savedCount?: number;
  wishlistAlertCount?: number;
  onOpenWishlist?: () => void;
  onRefreshNotifications?: () => void;
  vendorTab?: VendorNavTab;
  onSelectVendorTab?: (tab: VendorNavTab) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentRole,
  activeView,
  customerSubScreen = 'overview',
  isCartOpen = false,
  hideVendorMobileNav = false,
  onNavigate,
  activeCategories,
  cartCount,
  onOpenCart,
  searchQuery,
  onSearchChange,
  onOpenSearchOverlay,
  onOpenProtectionModal,
  onOpenHowItWorksModal,
  onOpenAuthModal,
  onSignOut,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNotificationClick,
  unreadMessagesCount,
  savedCount = 0,
  wishlistAlertCount = 0,
  onOpenWishlist,
  onRefreshNotifications,
  vendorTab = 'overview',
  onSelectVendorTab,
}) => {
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'deals' | 'orders' | 'messages'>('all');
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [notifOpen]);

  const activeRoleScope: 'admin' | 'vendor' | 'buyer' =
    currentRole === 'admin'
      ? 'admin'
      : currentRole === 'seller_approved' || currentRole === 'seller_pending'
      ? 'vendor'
      : 'buyer';

  const roleNotifications = notifications.filter((n) => {
    if (!n.recipientRole) return true;
    return n.recipientRole === activeRoleScope;
  });
  const unreadNotificationsCount = roleNotifications.filter((n) => !n.read).length;

  const filteredRoleNotifications = roleNotifications.filter((n) => {
    if (notifFilter === 'all') return true;
    const cat = n.category || '';
    if (notifFilter === 'deals') {
      return (
        cat === 'wishlist_deal' ||
        cat === 'wishlist_restock' ||
        cat === 'store_update' ||
        cat === 'vendor_demand' ||
        n.type === 'wishlist' ||
        n.type === 'promotion' ||
        n.type === 'store'
      );
    }
    if (notifFilter === 'orders') {
      return (
        cat === 'order' ||
        cat === 'inspection' ||
        cat === 'dispute' ||
        cat === 'warranty' ||
        n.type === 'order' ||
        n.type === 'inspection' ||
        n.type === 'dispute' ||
        n.type === 'warranty'
      );
    }
    if (notifFilter === 'messages') {
      return (
        cat === 'message' ||
        cat === 'verification' ||
        cat === 'safety' ||
        cat === 'system' ||
        n.type === 'message' ||
        n.type === 'admin' ||
        n.type === 'safety'
      );
    }
    return true;
  });

  const renderNotifIcon = (notif: AppNotification) => {
    if (notif.category === 'wishlist_deal' || notif.type === 'promotion') {
      return <TrendingDown className="w-3.5 h-3.5 text-[#238653] shrink-0 mt-0.5" />;
    }
    if (notif.category === 'wishlist_restock' || notif.type === 'wishlist') {
      return <PackageCheck className="w-3.5 h-3.5 text-[#A981FF] shrink-0 mt-0.5" />;
    }
    if (notif.category === 'store_update' || notif.type === 'store') {
      return <Store className="w-3.5 h-3.5 text-[#A981FF] shrink-0 mt-0.5" />;
    }
    if (notif.category === 'vendor_demand') {
      return <Wrench className="w-3.5 h-3.5 text-[#A981FF] shrink-0 mt-0.5" />;
    }
    if (notif.type === 'message' || notif.category === 'message') {
      return <MessageSquare className="w-3.5 h-3.5 text-[#A981FF] shrink-0 mt-0.5" />;
    }
    if (notif.type === 'dispute' || notif.type === 'warranty' || notif.type === 'safety') {
      return <ShieldAlert className="w-3.5 h-3.5 text-[#C53030] shrink-0 mt-0.5" />;
    }
    if (notif.type === 'order' || notif.type === 'inspection') {
      return <ShoppingBag className="w-3.5 h-3.5 text-[#4A4356] shrink-0 mt-0.5" />;
    }
    return <Tag className="w-3.5 h-3.5 text-[#716B7B] shrink-0 mt-0.5" />;
  };

  const isApprovedVendor = currentRole === 'seller_approved';
  const isCategoryRoute = activeCategories.some((c) => c.id === activeView);

  const handleVendorTab = (tab: VendorNavTab) => {
    if (onSelectVendorTab) {
      onSelectVendorTab(tab);
    }
    if (activeView !== 'seller_dashboard') {
      onNavigate('seller_dashboard');
    }
  };

  // Bottom navigation tab highlight exclusivity
  const activeMobileTab: 'home' | 'explore' | 'cart' | 'orders' | 'profile' = (() => {
    if (isCartOpen) return 'cart';
    if (activeView === 'order_details' || activeView === 'messages') return 'orders';
    if (activeView === 'profile' && customerSubScreen === 'orders') return 'orders';
    if (activeView === 'profile') return 'profile';
    if (
      activeView === 'explore' ||
      activeView === 'deals' ||
      activeView === 'customise' ||
      isCategoryRoute ||
      activeView === 'vendors' ||
      activeView === 'vendor_storefront'
    ) {
      return 'explore';
    }
    return 'home';
  })();

  return (
    <>
      <header className="sticky top-0 z-40 bg-white border-b border-[#EAE6F0]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-2 sm:gap-3">
            {/* Logo */}
            <button
              type="button"
              onClick={() => onNavigate(isApprovedVendor ? 'seller_dashboard' : 'home')}
              className="flex items-center focus:outline-none text-left shrink-0 min-h-[44px]"
              aria-label="UrPlug Home"
            >
              <Logo size="header" showTagline={false} />
            </button>

            {/* Desktop Search */}
            <div className="hidden md:flex flex-1 min-w-[120px] xl:min-w-[160px] max-w-sm mx-1.5">
              <div className="relative w-full">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#716B7B] pointer-events-none" />
                <input
                  type="text"
                  aria-label="Search marketplace products"
                  value={searchQuery}
                  onFocus={() => onOpenSearchOverlay?.()}
                  onClick={() => onOpenSearchOverlay?.()}
                  onChange={(e) => {
                    onSearchChange(e.target.value);
                    onOpenSearchOverlay?.();
                  }}
                  placeholder="Search iPhones, laptops..."
                  className="w-full pl-10 pr-4 py-2 bg-[#FAF9FC] border border-[#EAE6F0] rounded-xl text-sm text-[#211B2B] placeholder-[#716B7B] focus:outline-none focus:border-[#A981FF] focus:bg-white transition-all"
                />
              </div>
            </div>

            {/* Desktop Navigation */}
            <nav
              aria-label="Main navigation"
              className="hidden lg:flex items-center gap-2.5 xl:gap-3 whitespace-nowrap shrink-0"
            >
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className={`text-sm font-medium py-1.5 border-b-2 transition-colors ${
                  activeView === 'home'
                    ? 'border-[#A981FF] text-[#A981FF]'
                    : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                }`}
              >
                Home
              </button>

              <button
                type="button"
                onClick={() => onNavigate('explore')}
                className={`text-sm font-medium flex items-center gap-1 py-1.5 border-b-2 transition-colors ${
                  activeView === 'explore' || activeView === 'deals' || isCategoryRoute
                    ? 'border-[#A981FF] text-[#A981FF]'
                    : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                }`}
              >
                <Compass className="w-4 h-4" />
                Explore
              </button>

              {/* Categories Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setCategoriesOpen((prev) => !prev)}
                  className="text-sm font-medium flex items-center gap-1 py-1.5 text-[#211B2B] hover:text-[#A981FF]"
                >
                  Categories
                  <ChevronDown className="w-4 h-4" />
                </button>
                {categoriesOpen && (
                  <div className="absolute left-0 top-full mt-2 w-64 bg-white rounded-xl border border-[#EAE6F0] shadow-lg p-2 z-50">
                    <button
                      type="button"
                      onClick={() => {
                        setCategoriesOpen(false);
                        onNavigate('deals');
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-between mb-1 ${
                        activeView === 'deals'
                          ? 'bg-[#A981FF] text-white'
                          : 'bg-[#F5F0FF] text-[#211B2B] hover:border-[#A981FF]'
                      }`}
                    >
                      <span>Latest Deals</span>
                      <span className="text-[10px] font-medium">Weekly Drops</span>
                    </button>
                    {activeCategories
                      .filter((c) => (c.id as string) !== 'other_tech')
                      .map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setCategoriesOpen(false);
                            onNavigate(cat.id);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-colors flex items-center justify-between ${
                            activeView === cat.id
                              ? 'bg-[#F5F0FF] text-[#A981FF]'
                              : 'text-[#211B2B] hover:bg-[#FAF9FC]'
                          }`}
                        >
                          <span>{cat.label}</span>
                          <span className="text-[11px] text-[#716B7B]">{cat.brands[0]}</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigate('vendors')}
                className={`text-sm font-medium flex items-center gap-1 py-1.5 border-b-2 transition-colors ${
                  activeView === 'vendors' || activeView === 'vendor_storefront'
                    ? 'border-[#A981FF] text-[#A981FF]'
                    : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                }`}
              >
                <Store className="w-4 h-4" />
                Vendors
              </button>

              <button
                type="button"
                onClick={() => onNavigate('customise')}
                className={`text-sm font-medium flex items-center gap-1 py-1.5 border-b-2 transition-colors ${
                  activeView === 'customise'
                    ? 'border-[#A981FF] text-[#A981FF]'
                    : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                }`}
              >
                <Wrench className="w-4 h-4" />
                Customise
              </button>

              {currentRole === 'buyer' && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('profile', { subScreen: 'orders' })}
                    className={`text-sm font-medium py-1.5 border-b-2 transition-colors ${
                      (activeView === 'profile' && customerSubScreen === 'orders') ||
                      activeView === 'order_details'
                        ? 'border-[#A981FF] text-[#A981FF]'
                        : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                    }`}
                  >
                    Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('profile', { subScreen: 'overview' })}
                    className={`text-sm font-medium py-1.5 border-b-2 transition-colors ${
                      activeView === 'profile' && customerSubScreen !== 'orders'
                        ? 'border-[#A981FF] text-[#A981FF]'
                        : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                    }`}
                  >
                    Profile
                  </button>
                </>
              )}

              {(currentRole === 'seller_approved' || currentRole === 'seller_pending') && (
                <button
                  type="button"
                  onClick={() => onNavigate('seller_dashboard')}
                  className={`text-sm font-medium py-1.5 border-b-2 transition-colors ${
                    activeView === 'seller_dashboard'
                      ? 'border-[#A981FF] text-[#A981FF]'
                      : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                  }`}
                >
                  Vendor Portal
                </button>
              )}

              {currentRole === 'admin' && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin_dashboard')}
                  className={`text-sm font-medium flex items-center gap-1 py-1.5 border-b-2 transition-colors ${
                    activeView === 'admin_dashboard'
                      ? 'border-[#A981FF] text-[#A981FF]'
                      : 'border-transparent text-[#211B2B] hover:text-[#A981FF]'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 text-[#A981FF]" />
                  Support Console
                </button>
              )}

              {(currentRole === 'visitor' || currentRole === 'buyer') && (
                <div className="hidden xl:flex items-center gap-2.5 pl-2 border-l border-[#EAE6F0]">
                  <button
                    type="button"
                    data-testid="navbar-how-it-works-btn"
                    onClick={onOpenHowItWorksModal}
                    className="text-xs font-medium text-[#4A4356] hover:text-[#7E4EF2] transition-colors"
                  >
                    How It Works
                  </button>
                  <button
                    type="button"
                    data-testid="navbar-protection-btn"
                    onClick={onOpenProtectionModal}
                    className="text-xs font-medium text-[#4A4356] hover:text-[#7E4EF2] flex items-center gap-1 transition-colors"
                  >
                    <SculptedIconBadge kind="shieldCheck" size="xs" />
                    Buyer Protection
                  </button>
                </div>
              )}
            </nav>

            {/* Right Actions: Search (mobile) + Notifications Bell (when logged in) + Cart */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                aria-label="Open live search"
                onClick={() => onOpenSearchOverlay?.()}
                className="md:hidden relative p-2 rounded-xl text-[#4A4356] hover:bg-[#FAF9FC] hover:text-[#A981FF] transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                <Search className="w-5 h-5" />
              </button>

              {(currentRole === 'visitor' || currentRole === 'buyer') && onOpenWishlist && (
                <button
                  type="button"
                  aria-label={`Saved wishlist (${savedCount} saved)`}
                  onClick={() => {
                    setNotifOpen(false);
                    onOpenWishlist();
                  }}
                  data-testid="navbar-wishlist-btn"
                  className="relative p-2 rounded-xl text-[#4A4356] hover:bg-[#FAF9FC] hover:text-[#A981FF] transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
                >
                  <Heart className="w-5 h-5" />
                  {savedCount > 0 && (
                    <span
                      data-testid="navbar-wishlist-count"
                      className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#211B2B] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums"
                    >
                      {savedCount > 9 ? '9+' : savedCount}
                    </span>
                  )}
                  {wishlistAlertCount > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-[#238653] ring-2 ring-white"
                    />
                  )}
                </button>
              )}

              {currentRole !== 'visitor' && (
                <div ref={notifContainerRef} className="relative">
                  <button
                    type="button"
                    aria-label={`Notifications${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} unread)` : ''}`}
                    aria-expanded={notifOpen}
                    onClick={() => setNotifOpen((prev) => !prev)}
                    data-testid="notifications-bell-btn"
                    className="relative p-2 rounded-xl text-[#4A4356] hover:bg-[#FAF9FC] hover:text-[#A981FF] transition-colors min-w-[40px] min-h-[40px] flex items-center justify-center"
                  >
                    <Bell className="w-5 h-5" />
                    {unreadNotificationsCount > 0 && (
                      <span
                        data-testid="notifications-unread-badge"
                        className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#A981FF] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums"
                      >
                        {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                      </span>
                    )}
                  </button>

                  {notifOpen && (
                    <div
                      role="dialog"
                      aria-label="Account notifications"
                      className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-full sm:mt-2 sm:w-[400px] bg-white rounded-2xl border border-[#EAE6F0] shadow-2xl z-50 overflow-hidden"
                    >
                      <div className="px-4 py-3 border-b border-[#EAE6F0] bg-[#FAF9FC] flex items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[#211B2B] tabular-nums">
                            Notifications ({roleNotifications.length})
                          </div>
                          <div className="text-[11px] text-[#716B7B]">
                            {activeRoleScope === 'vendor'
                              ? 'Orders, anonymized wishlist demand & verification alerts'
                              : activeRoleScope === 'admin'
                              ? 'Disputes, verification queue & platform alerts'
                              : 'Price drops, restocks, delivery codes & order updates'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {unreadNotificationsCount > 0 && onMarkAllNotificationsRead && (
                            <button
                              type="button"
                              onClick={() => onMarkAllNotificationsRead()}
                              data-testid="notifications-mark-all-read"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A981FF] hover:underline whitespace-nowrap shrink-0"
                            >
                              <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                              Mark all read
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setNotifOpen(false)}
                            aria-label="Close notifications"
                            className="p-1 rounded-lg text-[#716B7B] hover:bg-white"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Category Filter Tabs */}
                      <div className="px-3 py-2 border-b border-[#EAE6F0] bg-white flex items-center gap-1 overflow-x-auto">
                        {(
                          activeRoleScope === 'vendor'
                            ? ([
                                { key: 'all', label: 'All' },
                                { key: 'orders', label: 'Orders' },
                                { key: 'deals', label: 'Demand' },
                                { key: 'messages', label: 'Alerts' },
                              ] as const)
                            : ([
                                { key: 'all', label: 'All' },
                                { key: 'deals', label: activeRoleScope === 'admin' ? 'Catalogue' : 'Deals & Stock' },
                                { key: 'orders', label: 'Orders' },
                                { key: 'messages', label: activeRoleScope === 'admin' ? 'System' : 'Messages' },
                              ] as const)
                        ).map((tab) => (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setNotifFilter(tab.key)}
                            data-testid={`notif-filter-${tab.key}`}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                              notifFilter === tab.key
                                ? 'bg-[#F5F0FF] text-[#30102F] border border-[#D0BCFC]'
                                : 'text-[#716B7B] hover:bg-[#FAF9FC]'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      <div className="max-h-80 overflow-y-auto divide-y divide-[#EAE6F0]">
                        {filteredRoleNotifications.length === 0 ? (
                          <div className="p-6 text-center text-xs text-[#716B7B]">
                            No notifications in this filter yet. Important price drops, restocks, and order alerts appear here.
                          </div>
                        ) : (
                          filteredRoleNotifications.slice(0, 15).map((notif) => (
                            <button
                              key={notif.id}
                              type="button"
                              data-testid={`notification-item-${notif.id}`}
                              onClick={() => {
                                onMarkNotificationRead?.(notif.id);
                                onNotificationClick?.(notif);
                                setNotifOpen(false);
                              }}
                              className={`w-full text-left px-4 py-3 transition-colors flex items-start gap-2.5 ${
                                notif.read ? 'bg-white hover:bg-[#FAF9FC]' : 'bg-[#F5F0FF]/55 hover:bg-[#F5F0FF]'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                                  notif.read ? 'bg-[#EAE6F0]' : 'bg-[#A981FF]'
                                }`}
                              />
                              {renderNotifIcon(notif)}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[#211B2B] truncate">
                                    {notif.title}
                                  </span>
                                  <span className="text-[10px] text-[#716B7B] shrink-0">{notif.time}</span>
                                </div>
                                <p className="text-[11px] text-[#4A4356] leading-relaxed">
                                  {notif.message}
                                </p>
                                {notif.actionLabel && (
                                  <span className="inline-flex items-center text-[10px] font-semibold text-[#6B3FA0]">
                                    {notif.actionLabel} →
                                  </span>
                                )}
                              </div>
                            </button>
                          ))
                        )}
                      </div>

                      <div className="px-4 py-2.5 border-t border-[#EAE6F0] bg-[#FAF9FC] flex items-center justify-between gap-2 text-[11px]">
                        {currentRole === 'buyer' && onOpenWishlist ? (
                          <button
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              onOpenWishlist();
                            }}
                            className="font-semibold text-[#A981FF] hover:underline"
                          >
                            Open Saved Watchlist ({savedCount}) →
                          </button>
                        ) : (
                          <span className="text-[#716B7B]">Real-time platform updates</span>
                        )}
                        {onRefreshNotifications && (
                          <button
                            type="button"
                            onClick={() => onRefreshNotifications()}
                            className="inline-flex items-center gap-1 text-[#4A4356] hover:text-[#211B2B] font-medium"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Check alerts
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!isApprovedVendor && currentRole !== 'admin' && (
                <button
                  type="button"
                  aria-label="Open cart"
                  onClick={onOpenCart}
                  className="hidden md:flex relative p-2 rounded-xl text-[#4A4356] hover:bg-[#FAF9FC] hover:text-[#A981FF] transition-colors min-w-[44px] min-h-[44px] items-center justify-center"
                >
                  <ShoppingCart className="w-5 h-5" />
                  {cartCount > 0 && (
                    <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#A981FF] text-white text-[10px] font-medium flex items-center justify-center tabular-nums">
                      {cartCount}
                    </span>
                  )}
                </button>
              )}

              {currentRole === 'visitor' && (
                <button
                  type="button"
                  data-testid="navbar-signin-btn"
                  onClick={() => onOpenAuthModal('login')}
                  className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#A981FF] hover:bg-[#9366FA] text-white text-xs font-semibold transition-colors min-h-[38px] whitespace-nowrap shrink-0"
                >
                  <User className="w-3.5 h-3.5" />
                  Sign In
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Upper Mobile Storefront Strip: keeps How It Works, Protection, and Guides one tap away */}
        {(currentRole === 'visitor' || currentRole === 'buyer') && (
          <div className="relative lg:hidden border-t border-[#EAE6F0] bg-[#FAF8F4]">
            <nav
              aria-label="Upper marketplace quick links"
              className="pl-3 pr-8 py-1.5 flex items-center gap-2.5 overflow-x-auto no-scrollbar text-[11px] font-medium text-[#30102F]"
            >
              <button
                type="button"
                onClick={onOpenHowItWorksModal}
                className="whitespace-nowrap shrink-0 py-1 hover:text-[#7E4EF2] transition-colors"
              >
                How It Works
              </button>
              <span className="text-[#D0BCFC]" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenProtectionModal}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 py-1 hover:text-[#7E4EF2] transition-colors"
              >
                <SculptedIconBadge kind="shieldCheck" size="xs" />
                Buyer Protection
              </button>
              <span className="text-[#D0BCFC]" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('resources')}
                className="whitespace-nowrap shrink-0 py-1 hover:text-[#7E4EF2] transition-colors"
              >
                Buyer Guides
              </button>
              <span className="text-[#D0BCFC]" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('vendors')}
                className="whitespace-nowrap shrink-0 py-1 hover:text-[#7E4EF2] transition-colors"
              >
                Verified Vendors
              </button>
            </nav>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-0 inset-y-0 w-8 bg-gradient-to-l from-[#FAF8F4] via-[#FAF8F4]/85 to-transparent"
            />
          </div>
        )}
      </header>

      {/* FLOATING PILL MOBILE BOTTOM NAVIGATION */}
      {isApprovedVendor ? (
        !hideVendorMobileNav ? (
        <nav
          aria-label="Vendor mobile navigation"
          className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-4 right-4 z-[60] rounded-full bg-white/95 backdrop-blur-md shadow-2xl border border-[#EAE6F0] py-2 px-4 flex items-center justify-around"
        >
          <button
            type="button"
            onClick={() => handleVendorTab('overview')}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeView === 'seller_dashboard' && vendorTab === 'overview'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <rect
                x="4"
                y="4"
                width="7"
                height="7"
                rx="2"
                fill={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
              />
              <rect
                x="13"
                y="4"
                width="7"
                height="7"
                rx="2"
                fill={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#A981FF' : '#FFFFFF'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
              />
              <rect
                x="4"
                y="13"
                width="7"
                height="7"
                rx="2"
                fill={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#A981FF' : '#FFFFFF'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
              />
              <rect
                x="13"
                y="13"
                width="7"
                height="7"
                rx="2"
                fill={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'overview' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
              />
            </svg>
            <span>Overview</span>
          </button>
          <button
            type="button"
            onClick={() => handleVendorTab('products')}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeView === 'seller_dashboard' && vendorTab === 'products'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <path
                d="M12 3.5L19.5 7.5v9L12 20.5 4.5 16.5v-9L12 3.5z"
                fill={activeView === 'seller_dashboard' && vendorTab === 'products' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'products' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M4.5 7.5L12 11.5l7.5-4M12 11.5v9"
                stroke={activeView === 'seller_dashboard' && vendorTab === 'products' ? '#7E4EF2' : '#716B7B'}
                strokeWidth="1.4"
              />
            </svg>
            <span>Products</span>
          </button>
          <button
            type="button"
            onClick={() => handleVendorTab('orders')}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeView === 'seller_dashboard' && vendorTab === 'orders'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <rect
                x="5"
                y="4"
                width="14"
                height="16"
                rx="2.5"
                fill={activeView === 'seller_dashboard' && vendorTab === 'orders' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'orders' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
              />
              <path
                d="M8.5 9.5h7M8.5 13h7M8.5 16.5h4.5"
                stroke={activeView === 'seller_dashboard' && vendorTab === 'orders' ? '#7E4EF2' : '#716B7B'}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span>Orders</span>
          </button>
          <button
            type="button"
            onClick={() => handleVendorTab('messages')}
            className={`relative flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeView === 'seller_dashboard' && vendorTab === 'messages'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <path
                d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 16H9.5L5 19.5V6.5z"
                fill={activeView === 'seller_dashboard' && vendorTab === 'messages' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'messages' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <circle cx="9.5" cy="10" r="1" fill={activeView === 'seller_dashboard' && vendorTab === 'messages' ? '#7E4EF2' : '#716B7B'} />
              <circle cx="12.5" cy="10" r="1" fill={activeView === 'seller_dashboard' && vendorTab === 'messages' ? '#7E4EF2' : '#716B7B'} />
              <circle cx="15.5" cy="10" r="1" fill={activeView === 'seller_dashboard' && vendorTab === 'messages' ? '#7E4EF2' : '#716B7B'} />
            </svg>
            <span>Messages</span>
            {unreadMessagesCount > 0 && (
              <span className="absolute top-0.5 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#A981FF] text-white text-[9px] font-semibold flex items-center justify-center shadow-sm">
                {unreadMessagesCount}
              </span>
            )}
          </button>
          <button
            type="button"
            data-testid="vendor-mobile-tools-tab"
            onClick={() => handleVendorTab('tools')}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeView === 'seller_dashboard' && vendorTab === 'tools'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r="8.5"
                fill={activeView === 'seller_dashboard' && vendorTab === 'tools' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeView === 'seller_dashboard' && vendorTab === 'tools' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
              />
              <circle cx="8.5" cy="12" r="1.2" fill={activeView === 'seller_dashboard' && vendorTab === 'tools' ? '#7E4EF2' : '#716B7B'} />
              <circle cx="12" cy="12" r="1.2" fill={activeView === 'seller_dashboard' && vendorTab === 'tools' ? '#7E4EF2' : '#716B7B'} />
              <circle cx="15.5" cy="12" r="1.2" fill={activeView === 'seller_dashboard' && vendorTab === 'tools' ? '#7E4EF2' : '#716B7B'} />
            </svg>
            <span>Tools</span>
          </button>
        </nav>
        ) : null
      ) : currentRole !== 'admin' && activeView !== 'product_details' ? (
        <nav
          aria-label="Customer mobile navigation"
          className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-4 right-4 z-[60] rounded-full bg-white/95 backdrop-blur-md shadow-2xl border border-[#EAE6F0] py-2 px-4 flex items-center justify-around"
        >
          {/* 1. Home */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeMobileTab === 'home'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <path
                d="M4 10.5L12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.5z"
                fill={activeMobileTab === 'home' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeMobileTab === 'home' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <rect
                x="9.5"
                y="13"
                width="5"
                height="7.5"
                rx="1.2"
                fill={activeMobileTab === 'home' ? '#A981FF' : '#FFFFFF'}
                stroke={activeMobileTab === 'home' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.3"
              />
            </svg>
            <span>Home</span>
          </button>

          {/* 2. Explore */}
          <button
            type="button"
            onClick={() => onNavigate('explore')}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeMobileTab === 'explore'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r="8.5"
                fill={activeMobileTab === 'explore' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeMobileTab === 'explore' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.6"
              />
              <polygon
                points="15.5,8.5 13.4,13.4 8.5,15.5 10.6,10.6"
                fill={activeMobileTab === 'explore' ? '#A981FF' : '#FFFFFF'}
                stroke={activeMobileTab === 'explore' ? '#7E4EF2' : '#716B7B'}
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
            <span>Explore</span>
          </button>

          {/* 3. Cart */}
          <button
            type="button"
            onClick={onOpenCart}
            className={`relative flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeMobileTab === 'cart'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <path
                d="M4 5h2.2l1.6 8.2a1.5 1.5 0 0 0 1.5 1.2h7.6a1.5 1.5 0 0 0 1.4-1l1.7-5.4H7.1"
                fill={activeMobileTab === 'cart' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeMobileTab === 'cart' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="10" cy="18.5" r="1.4" fill={activeMobileTab === 'cart' ? '#A981FF' : '#716B7B'} />
              <circle cx="16.5" cy="18.5" r="1.4" fill={activeMobileTab === 'cart' ? '#A981FF' : '#716B7B'} />
            </svg>
            <span>Cart</span>
            {cartCount > 0 && (
              <span className="absolute top-0.5 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#A981FF] text-white text-[9px] font-semibold flex items-center justify-center shadow-sm">
                {cartCount}
              </span>
            )}
          </button>

          {/* 4. Orders */}
          <button
            type="button"
            onClick={() => onNavigate('profile', { subScreen: 'orders' })}
            className={`relative flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeMobileTab === 'orders'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <path
                d="M12 3.5L19.5 7.5v9L12 20.5 4.5 16.5v-9L12 3.5z"
                fill={activeMobileTab === 'orders' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeMobileTab === 'orders' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M4.5 7.5L12 11.5l7.5-4M12 11.5v9"
                stroke={activeMobileTab === 'orders' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              <circle
                cx="18.5"
                cy="6.5"
                r="2.4"
                fill="#238653"
                stroke="#FFFFFF"
                strokeWidth="1"
              />
            </svg>
            <span>Orders</span>
          </button>

          {/* 5. Profile */}
          <button
            type="button"
            onClick={() => {
              if (currentRole === 'visitor') onOpenAuthModal('login');
              else if (currentRole === 'seller_pending') onNavigate('seller_dashboard');
              else onNavigate('profile', { subScreen: 'overview' });
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-full text-[10px] font-medium transition-all ${
              activeMobileTab === 'profile'
                ? 'text-[#A981FF] bg-[#F5F0FF]'
                : 'text-[#716B7B]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 mb-0.5" fill="none" aria-hidden="true">
              <circle
                cx="12"
                cy="12"
                r="8.5"
                fill={activeMobileTab === 'profile' ? '#D0BCFC' : '#F2EFF7'}
                stroke={activeMobileTab === 'profile' ? '#A981FF' : '#716B7B'}
                strokeWidth="1.5"
              />
              <circle
                cx="12"
                cy="9.5"
                r="2.8"
                fill={activeMobileTab === 'profile' ? '#A981FF' : '#FFFFFF'}
                stroke={activeMobileTab === 'profile' ? '#7E4EF2' : '#716B7B'}
                strokeWidth="1.2"
              />
              <path
                d="M7.5 17.5c.9-2.2 2.5-3.2 4.5-3.2s3.6 1 4.5 3.2"
                stroke={activeMobileTab === 'profile' ? '#7E4EF2' : '#716B7B'}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <span>Profile</span>
          </button>
        </nav>
      ) : null}
    </>
  );
};

export default Navbar;
