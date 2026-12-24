import React, { useState, useEffect, useRef, useCallback } from 'react';
import EmployeeLogin from './pages/employee/EmployeeLogin';
import EmployeeDashboard from './pages/employee/EmployeeDashboard';
import EmployeeRegister from './pages/employee/EmployeeRegister';
import AdminLogin from './pages/admin/AdminLogin';
import AdminDashboard from './pages/admin/AdminDashboard';
import BranchSelect from './pages/BranchSelect';
import SuperAdminDashboard from './pages/SuperAdminDashboard';
import {
  supabase,
  setActiveShopId,
  getSessionToken,
  revokeAndClearSession
} from './services/supabaseClient';
import {
  Lock, PhoneCall, RefreshCw, LogOut,
  Sparkles, Crown, Clock, AlertTriangle, AlertCircle, X, Copy, Check, ArrowLeftRight
} from 'lucide-react';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const safeGetLocalStorage = (key) => {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};

const getUrlParams = () => {
  try {
    return typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  } catch {
    return new URLSearchParams();
  }
};

// แปลงวันที่ YYYY-MM-DD แบบ Local Time และตรวจความถูกต้องจริง (กันเคสอย่าง 2026-02-31)
const parseDateOnly = (dateStr) => {
  if (!dateStr) return null;
  const match = String(dateStr).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(y, m - 1, d);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
};

// คำนวณจำนวนวันที่เหลือก่อนหมดอายุ (0 = วันนี้, ติดลบ = เลยกำหนดแล้ว)
const getDaysRemaining = (dateStr) => {
  const target = parseDateOnly(dateStr);
  if (!target) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
};

// แปลงวันที่ YYYY-MM-DD เป็นรูปแบบไทยสั้นๆ
const formatDateThai = (dateStr) => {
  const dt = parseDateOnly(dateStr);
  if (!dt) return dateStr ? String(dateStr).slice(0, 10) : '';
  return dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

const copyTextToClipboard = async (text) => {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
};

export default function App() {
  // ตรวจสอบว่าเข้าเว็บผ่านลิงก์สมัครพนักงานของร้าน (?shop=...) หรือไม่
  const [urlShopId, setUrlShopId] = useState(() => {
    const params = getUrlParams();
    if (params.get('super') === '1') return '';
    const shopParam = (params.get('shop') || '').trim();
    // ตั้งค่ารหัสร้านเฉพาะกรณีเป็น UUID ที่ถูกต้องเท่านั้น
    if (shopParam && UUID_REGEX.test(shopParam)) setActiveShopId(shopParam);
    return shopParam;
  });

  const [currentUser, setCurrentUser] = useState(null);
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [viewState, setViewState] = useState(() => {
    const params = getUrlParams();
    if (params.get('super') === '1') return 'super-admin';
    if ((params.get('shop') || '').trim()) return 'employee-register';
    // รองรับทั้ง token ใหม่ และ key เก่าชั่วคราวเพื่อให้ลูกค้าเดิมถูกพาไปหน้าแอดมินเพื่อล็อกอินรับ token ใหม่
    if (getSessionToken('admin') || safeGetLocalStorage('timetrack_admin_auto_login')) {
      return 'admin-login';
    }
    return 'employee-login';
  });

  // State สำหรับตรวจสอบการระงับการใช้งาน (Soft Lock) และประเภทบัญชี (trial / paid)
  const [suspendedShop, setSuspendedShop] = useState(null);
  const [shopPlanInfo, setShopPlanInfo] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [checkError, setCheckError] = useState('');

  // State สำหรับแถบแจ้งเตือนทดลองใช้ / ใกล้หมดอายุ และหน้าต่างติดต่อเปิดใช้งานจริง
  const [dismissedBannerKey, setDismissedBannerKey] = useState('');
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  const latestCheckIdRef = useRef(0);
  const prevCheckedShopIdRef = useRef('');
  const copyTimerRef = useRef(null);

  const activeShopId =
    viewState === 'super-admin' ||
    viewState === 'branch-select' ||
    viewState === 'admin-login' ||
    viewState === 'employee-login'
      ? ''
      : selectedBranch?.id || currentUser?.shop_id || urlShopId || '';

  // ตรวจ Soft Lock เฉพาะเมื่ออยู่ภายในร้านนั้นจริง และรหัสร้านเป็น UUID ที่ถูกต้อง
  const shouldCheckSubscription =
    Boolean(activeShopId) &&
    UUID_REGEX.test(activeShopId) &&
    (viewState === 'employee-register' ||
      viewState === 'employee-dashboard' ||
      viewState === 'admin-dashboard');

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showUpgradeModal) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowUpgradeModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showUpgradeModal]);

  const checkShopSubscription = useCallback(async (shopIdToCheck) => {
    if (!shopIdToCheck || !UUID_REGEX.test(shopIdToCheck)) return null;
    const reqId = ++latestCheckIdRef.current;
    setCheckingStatus(true);
    setCheckError('');

    try {
      setActiveShopId(shopIdToCheck);

      let { data, error } = await supabase
        .from('shops')
        .select('id, shop_name, subscription_status, expire_date, plan_type')
        .eq('id', shopIdToCheck)
        .single();

      if (reqId !== latestCheckIdRef.current) return null;

      // Fallback กรณีฐานข้อมูลไม่มีคอลัมน์ plan_type
      if (
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          String(error.message || '').toLowerCase().includes('plan_type'))
      ) {
        const retry = await supabase
          .from('shops')
          .select('id, shop_name, subscription_status, expire_date')
          .eq('id', shopIdToCheck)
          .single();
        data = retry.data ? { ...retry.data, plan_type: 'paid' } : null;
        error = retry.error;
      }

      if (reqId !== latestCheckIdRef.current) return null;

      if (error) throw error;
      if (!data) return null;

      const planType = data.plan_type === 'trial' ? 'trial' : 'paid';
      const validExpireDate = parseDateOnly(data.expire_date)
        ? String(data.expire_date).slice(0, 10)
        : null;
      const daysLeft = validExpireDate ? getDaysRemaining(validExpireDate) : null;
      const isExpired = daysLeft !== null && daysLeft < 0;
      const isManuallySuspended = data.subscription_status === 'suspended';
      const isLocked = isManuallySuspended || isExpired;

      const enriched = {
        ...data,
        plan_type: planType,
        expire_date: validExpireDate,
        daysLeft,
        isLocked
      };

      setShopPlanInfo(enriched);
      setCheckError('');

      if (isManuallySuspended) {
        setSuspendedShop({ ...enriched, lockReason: 'suspended' });
      } else if (isExpired) {
        setSuspendedShop({
          ...enriched,
          lockReason: planType === 'trial' ? 'trial_expired' : 'paid_expired'
        });
      } else {
        setSuspendedShop(null);
      }

      return enriched;
    } catch (err) {
      if (reqId !== latestCheckIdRef.current) return null;
      console.error('Error checking shop status:', err);
      setCheckError('ไม่สามารถเชื่อมต่อเพื่อตรวจสอบสถานะร้านได้ กรุณาลองใหม่อีกครั้ง');
      return null;
    } finally {
      if (reqId === latestCheckIdRef.current) {
        setCheckingStatus(false);
      }
    }
  }, []);

  // ซิงค์รหัสร้านเข้า Header และตรวจสอบสถานะการชำระเงิน/ประเภทบัญชีทุกครั้งที่เปลี่ยนหน้า/สาขา
  useEffect(() => {
    setActiveShopId(UUID_REGEX.test(activeShopId) ? activeShopId : '');

    if (!shouldCheckSubscription) {
      latestCheckIdRef.current += 1;
      prevCheckedShopIdRef.current = '';
      setSuspendedShop(null);
      setShopPlanInfo(null);
      setCheckError('');
      setCheckingStatus(false);
      setShowUpgradeModal(false);
      setCopiedContact(false);
      return;
    }

    // ล้างสถานะร้านเก่าทันทีเมื่อสลับสาขา กันหน้าล็อกหรือแถบเตือนของร้านเดิมแวบค้าง
    if (prevCheckedShopIdRef.current !== activeShopId) {
      prevCheckedShopIdRef.current = activeShopId;
      setSuspendedShop(null);
      setShopPlanInfo(null);
      setCheckError('');
      setShowUpgradeModal(false);
      setCopiedContact(false);
    }

    checkShopSubscription(activeShopId);

    return () => {
      latestCheckIdRef.current += 1;
    };
  }, [activeShopId, shouldCheckSubscription, checkShopSubscription]);

  const handleCopyUpgradeMessage = async () => {
    if (!shopPlanInfo) return;
    const isTrial = shopPlanInfo.plan_type === 'trial';
    const text = `สวัสดีครับ สนใจ${isTrial ? 'เปิดใช้งานจริง' : 'ต่ออายุการใช้งาน'}ระบบ TimeTrack\nร้าน: ${shopPlanInfo.shop_name}\nรหัสร้าน: ${shopPlanInfo.id}\nสถานะปัจจุบัน: ${isTrial ? 'ทดลองใช้' : 'ใช้งานจริง'}${shopPlanInfo.expire_date ? ` (หมดอายุ ${formatDateThai(shopPlanInfo.expire_date)})` : ''}`;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      setCopiedContact(true);
      copyTimerRef.current = setTimeout(() => setCopiedContact(false), 2000);
    } else {
      alert('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาแอด LINE: @arif_mrn');
    }
  };

  const clearShopUrlParam = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && window.location.search) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch {}
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setUrlShopId('');
    setActiveShopId('');
    setSuspendedShop(null);
    setShopPlanInfo(null);
    setCheckError('');
    setShowUpgradeModal(false);
    setCopiedContact(false);
  }, []);

  const handleSwitchBranchFromLock = () => {
    latestCheckIdRef.current += 1;
    prevCheckedShopIdRef.current = '';
    setSelectedBranch(null);
    setSuspendedShop(null);
    setShopPlanInfo(null);
    setCheckError('');
    setShowUpgradeModal(false);
    setActiveShopId('');
    setViewState('branch-select');
  };

  const handleFullLogout = () => {
    // ล้างค่าในเครื่องทันทีแบบ synchronous และเพิกถอน session token ฝั่งฐานข้อมูล
    void revokeAndClearSession('admin');
    void revokeAndClearSession('employee');

    latestCheckIdRef.current += 1;
    prevCheckedShopIdRef.current = '';
    setCurrentUser(null);
    setSelectedBranch(null);
    setSuspendedShop(null);
    setShopPlanInfo(null);
    setCheckError('');
    setDismissedBannerKey('');
    setShowUpgradeModal(false);
    clearShopUrlParam();
    setViewState('employee-login');
  };

  // 0. หน้าจัดการลูกค้าสำหรับเจ้าของระบบ (?super=1)
  if (viewState === 'super-admin') {
    return (
      <SuperAdminDashboard
        onBack={() => {
          clearShopUrlParam();
          setViewState('employee-login');
        }}
      />
    );
  }

  // หน้าจอแจ้งเตือนเต็มหน้าจอ (Soft Lock)
  if (suspendedShop) {
    const isTrialExpired = suspendedShop.lockReason === 'trial_expired';
    const isPaidExpired = suspendedShop.lockReason === 'paid_expired';
    const canSwitchBranch = viewState === 'admin-dashboard' && Boolean(currentUser);
    const isRegisterScreen = viewState === 'employee-register';

    const lockTheme = isTrialExpired
      ? {
          border: 'border-violet-100',
          iconBg: 'bg-violet-100 text-violet-700',
          badgeBg: 'bg-violet-100 text-violet-800',
          statusLabel: 'หมดช่วงทดลองใช้',
          title: 'หมดช่วงทดลองใช้งานแล้ว',
          desc: `ขอบคุณที่ทดลองใช้งาน TimeTrack ครับ${
            suspendedShop.expire_date ? ` (ครบกำหนดเมื่อ ${formatDateThai(suspendedShop.expire_date)})` : ''
          } ข้อมูลทั้งหมดของร้านยังอยู่ครบ หากต้องการเปิดใช้งานจริงต่อ กรุณาติดต่อผู้ดูแลระบบ`,
          retryText: 'ตรวจสอบสถานะอีกครั้ง (หลังเปิดใช้งานจริง)'
        }
      : isPaidExpired
      ? {
          border: 'border-amber-100',
          iconBg: 'bg-amber-100 text-amber-700',
          badgeBg: 'bg-amber-100 text-amber-800',
          statusLabel: 'ครบกำหนดรอบบิล',
          title: 'รอบการใช้งานหมดอายุแล้ว',
          desc: `รอบการใช้งานครบกำหนดเมื่อ ${formatDateThai(
            suspendedShop.expire_date
          )} กรุณาชำระค่าบริการเพื่อต่ออายุและเข้าใช้งานต่อ`,
          retryText: 'ตรวจสอบสถานะอีกครั้ง (หลังชำระเงิน)'
        }
      : {
          border: 'border-red-100',
          iconBg: 'bg-red-100 text-red-600',
          badgeBg: 'bg-red-100 text-red-700',
          statusLabel: 'ระงับชั่วคราว',
          title: 'ร้านนี้ถูกระงับการใช้งานชั่วคราว',
          desc: 'กรุณาติดต่อผู้ดูแลระบบ หรือชำระค่าบริการเพื่อปลดล็อกเข้าใช้งานต่อ',
          retryText: 'ตรวจสอบสถานะอีกครั้ง (หลังชำระเงิน)'
        };

    return (
      <div className="min-h-screen w-full bg-slate-900/95 backdrop-blur-md flex items-center justify-center p-4">
        <div
          className={`bg-white rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center space-y-5 shadow-2xl border ${lockTheme.border} animate-in fade-in zoom-in duration-200`}
        >
          <div
            className={`w-20 h-20 ${lockTheme.iconBg} rounded-full flex items-center justify-center mx-auto shadow-inner`}
          >
            {isTrialExpired ? (
              <Sparkles size={38} strokeWidth={2.3} />
            ) : isPaidExpired ? (
              <Clock size={38} strokeWidth={2.3} />
            ) : (
              <Lock size={38} strokeWidth={2.5} />
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="inline-block text-[11px] font-bold bg-gray-100 text-gray-700 px-3 py-1 rounded-full">
                {suspendedShop.shop_name}
              </span>
              <span className={`inline-block text-[11px] font-bold px-3 py-1 rounded-full ${lockTheme.badgeBg}`}>
                {lockTheme.statusLabel}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-gray-800 leading-snug">
              {lockTheme.title}
            </h2>
            <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
              {lockTheme.desc}
            </p>
          </div>

          <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200/80 text-left space-y-1.5">
            <p className="text-xs sm:text-sm font-bold text-gray-800 flex items-center space-x-1.5">
              <PhoneCall size={15} className="text-[#15803d]" />
              <span>ช่องทางติดต่อผู้ดูแลระบบ:</span>
            </p>
            <p className="text-xs sm:text-sm text-emerald-700 font-mono font-bold">LINE: @arif_mrn</p>
            <p className="text-xs sm:text-sm text-emerald-700 font-mono font-bold">โทร: 081-007-2917</p>
          </div>

          {checkError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-2xl text-xs font-semibold flex items-center space-x-2 text-left">
              <AlertCircle size={16} className="shrink-0" />
              <span>{checkError}</span>
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => checkShopSubscription(suspendedShop.id)}
              disabled={checkingStatus}
              className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 disabled:opacity-70 disabled:cursor-not-allowed text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-2 transition shadow-md active:scale-95 cursor-pointer"
            >
              <RefreshCw size={16} className={checkingStatus ? 'animate-spin' : ''} />
              <span>{checkingStatus ? 'กำลังตรวจสอบสถานะ...' : lockTheme.retryText}</span>
            </button>

            {canSwitchBranch && (
              <button
                type="button"
                onClick={handleSwitchBranchFromLock}
                className="w-full py-3 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 transition cursor-pointer"
              >
                <ArrowLeftRight size={15} />
                <span>สลับไปเลือกสาขาอื่น</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleFullLogout}
              className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 transition cursor-pointer"
            >
              <LogOut size={15} />
              <span>{isRegisterScreen ? 'กลับหน้าเข้าสู่ระบบ' : 'ออกจากระบบ'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 1. หน้าลงทะเบียนพนักงานใหม่ (เมื่อเปิดผ่านลิงก์เฉพาะร้าน ?shop=...)
  if (viewState === 'employee-register') {
    return (
      <EmployeeRegister
        initialShopId={urlShopId}
        onBack={() => {
          clearShopUrlParam();
          setViewState('employee-login');
        }}
        onRegisterSuccess={() => {
          clearShopUrlParam();
          setViewState('employee-login');
        }}
      />
    );
  }

  // 2. หน้าล็อกอินเจ้าของร้าน (Admin Login)
  if (viewState === 'admin-login') {
    return (
      <AdminLogin
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setActiveShopId('');
          setViewState('branch-select');
        }}
        onSwitchToEmployee={() => {
          void revokeAndClearSession('admin');
          setActiveShopId('');
          setViewState('employee-login');
        }}
      />
    );
  }

  // 3. หน้าเลือกสาขา (Branch Selection)
  if (viewState === 'branch-select') {
    return (
      <BranchSelect
        currentUser={currentUser}
        onSelectBranch={(branch) => {
          setSelectedBranch(branch);
          if (branch?.id) {
            setCurrentUser((prev) =>
              prev ? { ...prev, shop_id: branch.id, shops: branch } : prev
            );
            setActiveShopId(branch.id);
          }
          setViewState('admin-dashboard');
        }}
        onLogout={handleFullLogout}
      />
    );
  }

  // 4. หน้าแอดมิน Dashboard
  if (viewState === 'admin-dashboard') {
    const isCurrentPlan = Boolean(shopPlanInfo && shopPlanInfo.id === activeShopId);
    const planInfo = isCurrentPlan ? shopPlanInfo : null;
    const isTrial = planInfo?.plan_type === 'trial';
    const daysLeft = planInfo?.daysLeft ?? null;
    const isDueToday = daysLeft === 0;
    const isExpiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 3;
    const isPaidExpiringSoon = !isTrial && isExpiringSoon;
    const bannerKey = planInfo
      ? `${planInfo.id}_${planInfo.plan_type}_${planInfo.expire_date || 'none'}`
      : '';
    const shouldShowBanner = Boolean(
      planInfo && (isTrial || isPaidExpiringSoon) && dismissedBannerKey !== bannerKey
    );

    const bannerBg = isDueToday
      ? 'bg-red-600 text-white'
      : isExpiringSoon
      ? 'bg-amber-600 text-white'
      : 'bg-violet-700 text-white';

    return (
      <div className="min-h-screen w-full flex flex-col">
        {shouldShowBanner && (
          <div className={`${bannerBg} px-3 py-2 sm:px-6 text-[11px] sm:text-xs font-bold shadow-sm`}>
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5 min-w-0">
                {isExpiringSoon ? (
                  <AlertTriangle size={14} className="shrink-0" />
                ) : (
                  <Sparkles size={14} className="shrink-0" />
                )}
                <span className="truncate">
                  {isTrial ? 'บัญชีทดลองใช้' : 'รอบการใช้งานใกล้หมดอายุ'}
                  {daysLeft === null
                    ? ''
                    : isDueToday
                    ? ' • หมดอายุวันนี้'
                    : ` • เหลืออีก ${daysLeft} วัน`}
                  {planInfo.expire_date && daysLeft !== null && daysLeft > 0
                    ? ` (ถึง ${formatDateThai(planInfo.expire_date)})`
                    : ''}
                </span>
              </div>

              <div className="flex items-center space-x-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setCopiedContact(false);
                    setCheckError('');
                    setShowUpgradeModal(true);
                  }}
                  className="px-2.5 py-1 bg-white text-gray-900 hover:bg-gray-100 rounded-lg text-[10px] sm:text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
                >
                  {isTrial ? 'เปิดใช้งานจริง' : 'ต่ออายุ'}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedBannerKey(bannerKey)}
                  aria-label="ซ่อนแถบแจ้งเตือนชั่วคราว"
                  title="ซ่อนแถบแจ้งเตือนชั่วคราว"
                  className="p-1 hover:bg-white/20 rounded-md transition cursor-pointer shrink-0"
                >
                  <X size={13} />
                </button>
              </div>
            </div>
          </div>
        )}

        <AdminDashboard
          currentUser={currentUser}
          selectedBranch={selectedBranch}
          onSwitchBranch={() => {
            setSelectedBranch(null);
            setActiveShopId('');
            setViewState('branch-select');
          }}
          onLogout={handleFullLogout}
        />

        {/* Modal ติดต่อเปิดใช้งานจริง / ต่ออายุ */}
        {showUpgradeModal && planInfo && (
          <div
            onClick={() => setShowUpgradeModal(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[80] animate-in fade-in duration-150"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-center"
            >
              <div className="w-14 h-14 bg-emerald-100 text-[#15803d] rounded-2xl flex items-center justify-center mx-auto">
                <Crown size={28} />
              </div>

              <div className="space-y-1">
                <h3 className="font-extrabold text-gray-800 text-lg">
                  {isTrial ? 'อัปเกรดเป็นใช้งานจริง' : 'ต่ออายุรอบการใช้งาน'}
                </h3>
                <p className="text-xs text-gray-500">
                  ร้าน: <strong className="text-gray-800">{planInfo.shop_name}</strong>
                  {planInfo.expire_date && (
                    <>
                      <br />
                      ครบกำหนดวันที่ {formatDateThai(planInfo.expire_date)}
                    </>
                  )}
                </p>
              </div>

              <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200/80 text-left space-y-1.5">
                <p className="text-xs font-bold text-gray-800 flex items-center space-x-1.5">
                  <PhoneCall size={14} className="text-[#15803d]" />
                  <span>ติดต่อผู้ดูแลระบบเพื่อดำเนินการ:</span>
                </p>
                <p className="text-xs sm:text-sm text-emerald-700 font-mono font-bold">LINE: @arif_mrn</p>
                <p className="text-xs sm:text-sm text-emerald-700 font-mono font-bold">โทร: 081-007-2917</p>
                <p className="text-[11px] text-gray-400 pt-1">
                  ข้อมูลพนักงาน ตารางกะ และประวัติลงเวลาทั้งหมดจะถูกเก็บไว้ต่อเนื่องไม่ต้องตั้งค่าใหม่
                </p>
              </div>

              {checkError && (
                <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-xl text-[11px] font-semibold flex items-center space-x-1.5 text-left">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{checkError}</span>
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleCopyUpgradeMessage}
                  className={`w-full py-3 rounded-2xl text-xs font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                    copiedContact
                      ? 'bg-emerald-50 text-[#15803d] border border-emerald-300'
                      : 'bg-slate-800 hover:bg-slate-900 text-white'
                  }`}
                >
                  {copiedContact ? (
                    <>
                      <Check size={15} />
                      <span>คัดลอกข้อความแล้ว ส่งใน LINE ได้เลย</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>คัดลอกข้อมูลร้านส่งทาง LINE</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={checkingStatus}
                  onClick={async () => {
                    const updated = await checkShopSubscription(planInfo.id);
                    if (
                      updated &&
                      updated.plan_type === 'paid' &&
                      !updated.isLocked &&
                      (updated.daysLeft === null || updated.daysLeft > 3)
                    ) {
                      setShowUpgradeModal(false);
                    }
                  }}
                  className="w-full py-2.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 disabled:cursor-not-allowed text-[#15803d] font-bold rounded-2xl text-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
                >
                  <RefreshCw size={14} className={checkingStatus ? 'animate-spin' : ''} />
                  <span>{checkingStatus ? 'กำลังตรวจสอบ...' : 'อัปเดตสถานะล่าสุด'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowUpgradeModal(false)}
                  className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold rounded-2xl text-xs cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 5. ถ้าพนักงานล็อกอินแล้ว ให้แสดงหน้าลงเวลา
  if (currentUser && viewState === 'employee-dashboard') {
    return (
      <EmployeeDashboard
        currentUser={currentUser}
        onLogout={handleFullLogout}
      />
    );
  }

  // 6. หน้าล็อกอินพนักงาน (Default)
  return (
    <EmployeeLogin
      onLoginSuccess={(user) => {
        setCurrentUser(user);
        if (user?.shop_id) setActiveShopId(user.shop_id);
        setViewState('employee-dashboard');
      }}
      onSwitchToAdmin={() => {
        void revokeAndClearSession('employee');
        setActiveShopId('');
        setViewState('admin-login');
      }}
    />
  );
}