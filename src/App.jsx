import React, { useState, useEffect, useRef } from 'react';
import EmployeeLogin from './pages/employee/EmployeeLogin';
import EmployeeDashboard from './pages/employee/EmployeeDashboard';
import EmployeeRegister from './pages/employee/EmployeeRegister';
import AdminLogin from './pages/admin/AdminLogin';
import AdminDashboard from './pages/admin/AdminDashboard';
import BranchSelect from './pages/BranchSelect';
import SuperAdminDashboard from './pages/SuperAdminDashboard';
import { supabase, setActiveShopId } from './services/supabaseClient';
import {
  Lock, PhoneCall, RefreshCw, LogOut,
  Sparkles, Crown, Clock, AlertTriangle, X, Copy, Check
} from 'lucide-react';

// วันที่ปัจจุบันตามเวลาท้องถิ่น (YYYY-MM-DD) กันคลาดเคลื่อนช่วง 00:00-06:59 น. ของไทย
const getLocalTodayStr = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().split('T')[0];
};

// คำนวณจำนวนวันที่เหลือก่อนหมดอายุ (0 = วันนี้, ติดลบ = เลยกำหนดแล้ว)
const getDaysRemaining = (dateStr) => {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const [y, m, d] = parts;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(y, m - 1, d);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
};

// แปลงวันที่ YYYY-MM-DD เป็นรูปแบบไทยสั้นๆ
const formatDateThai = (dateStr) => {
  if (!dateStr) return '';
  const clean = String(dateStr).slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return clean;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

export default function App() {
  // ตรวจสอบว่าเข้าเว็บผ่านลิงก์สมัครพนักงานของร้าน (?shop=...) หรือไม่
  const [urlShopId, setUrlShopId] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('shop') || '';
  });

  const [currentUser, setCurrentUser] = useState(null);
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [viewState, setViewState] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('super') === '1') return 'super-admin';
    if (params.get('shop')) return 'employee-register';
    // หากเจ้าของร้านเคยเปิด Auto-Login ไว้ ให้เปิดหน้า admin-login เพื่อตรวจ Session ทันที
    if (localStorage.getItem('timetrack_admin_auto_login')) return 'admin-login';
    return 'employee-login';
  });

  // State สำหรับตรวจสอบการระงับการใช้งาน (Soft Lock) และประเภทบัญชี (trial / paid)
  const [suspendedShop, setSuspendedShop] = useState(null);
  const [shopPlanInfo, setShopPlanInfo] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  // State สำหรับแถบแจ้งเตือนทดลองใช้ / ใกล้หมดอายุ และหน้าต่างติดต่อเปิดใช้งานจริง
  const [dismissedBannerKey, setDismissedBannerKey] = useState('');
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  const latestCheckIdRef = useRef(0);

  const activeShopId =
    viewState === 'super-admin'
      ? ''
      : selectedBranch?.id || currentUser?.shop_id || urlShopId || '';

  // ซิงค์รหัสร้านเข้า Header และตรวจสอบสถานะการชำระเงิน/ประเภทบัญชีทุกครั้งที่เปลี่ยนหน้า/รีเฟรช
  useEffect(() => {
    setActiveShopId(activeShopId);
    if (activeShopId && viewState !== 'super-admin') {
      checkShopSubscription(activeShopId);
    } else {
      setSuspendedShop(null);
      setShopPlanInfo(null);
    }
  }, [activeShopId, viewState]);

  const checkShopSubscription = async (shopIdToCheck) => {
    if (!shopIdToCheck) return null;
    const reqId = ++latestCheckIdRef.current;
    setCheckingStatus(true);
    try {
      let { data, error } = await supabase
        .from('shops')
        .select('id, shop_name, subscription_status, expire_date, plan_type')
        .eq('id', shopIdToCheck)
        .single();

      // Fallback กรณียังไม่ได้รัน SQL เพิ่มคอลัมน์ plan_type
      if (
        error &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          error.message?.includes('plan_type'))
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

      if (!error && data) {
        const planType = data.plan_type === 'trial' ? 'trial' : 'paid';
        const today = getLocalTodayStr();
        const expireStr = data.expire_date ? String(data.expire_date).slice(0, 10) : null;
        const daysLeft = expireStr ? getDaysRemaining(expireStr) : null;
        const isExpired = Boolean(expireStr && expireStr < today);
        const isManuallySuspended = data.subscription_status === 'suspended';
        const isLocked = isManuallySuspended || isExpired;

        const enriched = {
          ...data,
          plan_type: planType,
          expire_date: expireStr,
          daysLeft,
          isLocked
        };

        setShopPlanInfo(enriched);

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
      }
      return null;
    } catch (err) {
      console.error('Error checking shop status:', err);
      return null;
    } finally {
      if (reqId === latestCheckIdRef.current) {
        setCheckingStatus(false);
      }
    }
  };

  const handleCopyUpgradeMessage = async () => {
    if (!shopPlanInfo) return;
    const isTrial = shopPlanInfo.plan_type === 'trial';
    const text = `สวัสดีครับ สนใจ${isTrial ? 'เปิดใช้งานจริง' : 'ต่ออายุการใช้งาน'}ระบบ TimeTrack\nร้าน: ${shopPlanInfo.shop_name}\nรหัสร้าน: ${shopPlanInfo.id}\nสถานะปัจจุบัน: ${isTrial ? 'ทดลองใช้' : 'ใช้งานจริง'}${shopPlanInfo.expire_date ? ` (หมดอายุ ${formatDateThai(shopPlanInfo.expire_date)})` : ''}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedContact(true);
      setTimeout(() => setCopiedContact(false), 2000);
    } catch {
      alert('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาแอด LINE: @arif_mrn');
    }
  };

  const clearShopUrlParam = () => {
    if (window.location.search) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    setUrlShopId('');
    setActiveShopId('');
    setSuspendedShop(null);
    setShopPlanInfo(null);
    setShowUpgradeModal(false);
    setCopiedContact(false);
  };

  const handleFullLogout = () => {
    // ล้างค่า Auto-login ของทั้งพนักงานและแอดมินเมื่อกดปุ่มออกจากระบบ
    localStorage.removeItem('timetrack_emp_auto_login');
    localStorage.removeItem('timetrack_admin_auto_login');

    setCurrentUser(null);
    setSelectedBranch(null);
    setSuspendedShop(null);
    setShopPlanInfo(null);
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

  // 🚨 หน้าจอแจ้งเตือนเต็มหน้าจอ (Soft Lock) แยกตามกรณี: หมดช่วงทดลองใช้ / หมดอายุรอบบิล / ถูกระงับ
  if (suspendedShop) {
    const isTrialExpired = suspendedShop.lockReason === 'trial_expired';
    const isPaidExpired = suspendedShop.lockReason === 'paid_expired';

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
      <div className="min-h-screen w-full bg-slate-900/95 backdrop-blur-md flex items-center justify-center p-4 z-50">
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

          <div className="space-y-2.5 pt-1">
            <button
              onClick={() => checkShopSubscription(suspendedShop.id)}
              disabled={checkingStatus}
              className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-2 transition shadow-md active:scale-95 cursor-pointer"
            >
              <RefreshCw size={16} className={checkingStatus ? 'animate-spin' : ''} />
              <span>{checkingStatus ? 'กำลังตรวจสอบสถานะ...' : lockTheme.retryText}</span>
            </button>

            <button
              onClick={handleFullLogout}
              className="w-full py-3 bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 transition cursor-pointer"
            >
              <LogOut size={15} />
              <span>ออกจากระบบ</span>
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
          if (user?.shop_id) setActiveShopId(user.shop_id);
          setViewState('branch-select');
        }}
        onSwitchToEmployee={() => {
          localStorage.removeItem('timetrack_admin_auto_login');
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
          // ซิงค์ shop_id ใน currentUser ให้ตรงกับสาขาที่เลือกทุกหน้าย่อย
          setCurrentUser((prev) =>
            prev ? { ...prev, shop_id: branch.id, shops: branch } : prev
          );
          setActiveShopId(branch?.id || '');
          setViewState('admin-dashboard');
        }}
        onLogout={handleFullLogout}
      />
    );
  }

  // 4. หน้าแอดมิน Dashboard (พร้อมแถบแจ้งเตือนทดลองใช้ / ใกล้หมดอายุสำหรับเจ้าของร้าน)
  if (viewState === 'admin-dashboard') {
    const isTrial = shopPlanInfo?.plan_type === 'trial';
    const daysLeft = shopPlanInfo?.daysLeft ?? null;
    const isDueToday = daysLeft === 0;
    const isExpiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 3;
    const isPaidExpiringSoon = !isTrial && isExpiringSoon;
    const bannerKey = shopPlanInfo
      ? `${shopPlanInfo.id}_${shopPlanInfo.plan_type}_${shopPlanInfo.expire_date || 'none'}`
      : '';
    const shouldShowBanner = Boolean(
      shopPlanInfo && (isTrial || isPaidExpiringSoon) && dismissedBannerKey !== bannerKey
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
                  {shopPlanInfo.expire_date && daysLeft > 0
                    ? ` (ถึง ${formatDateThai(shopPlanInfo.expire_date)})`
                    : ''}
                </span>
              </div>

              <div className="flex items-center space-x-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setCopiedContact(false);
                    setShowUpgradeModal(true);
                  }}
                  className="px-2.5 py-1 bg-white text-gray-900 hover:bg-gray-100 rounded-lg text-[10px] sm:text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
                >
                  {isTrial ? 'เปิดใช้งานจริง' : 'ต่ออายุ'}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedBannerKey(bannerKey)}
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
            setViewState('branch-select');
          }}
          onLogout={handleFullLogout}
        />

        {/* Modal ติดต่อเปิดใช้งานจริง / ต่ออายุ */}
        {showUpgradeModal && shopPlanInfo && (
          <div
            onClick={() => setShowUpgradeModal(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-150"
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
                  ร้าน: <strong className="text-gray-800">{shopPlanInfo.shop_name}</strong>
                  {shopPlanInfo.expire_date && (
                    <>
                      <br />
                      ครบกำหนดวันที่ {formatDateThai(shopPlanInfo.expire_date)}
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
                    const updated = await checkShopSubscription(shopPlanInfo.id);
                    if (
                      updated &&
                      updated.plan_type === 'paid' &&
                      !updated.isLocked &&
                      (updated.daysLeft === null || updated.daysLeft > 3)
                    ) {
                      setShowUpgradeModal(false);
                    }
                  }}
                  className="w-full py-2.5 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold rounded-2xl text-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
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
        localStorage.removeItem('timetrack_emp_auto_login');
        setViewState('admin-login');
      }}
    />
  );
}