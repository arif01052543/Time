import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import AdminAdvances from './AdminAdvances';
import AdminEmployees from './AdminEmployees';
import AdminPayroll from './AdminPayroll';
import AdminSettings from './AdminSettings';
import AdminLeaves from './AdminLeaves';
import AdminAttendanceDetails from './AdminAttendanceDetails';
import AdminSchedules from './AdminSchedules';
import { calculateLateMinutes } from './payroll/payrollHelpers';
import {
  Store, LogOut, CheckCircle2, Clock,
  Banknote, Calendar, ChevronRight,
  Home, Users, Calculator, Settings, Bell, BellOff, ArrowLeftRight, CalendarClock, AlertTriangle
} from 'lucide-react';

// แคชตัวเลขสรุปหน้าแรกตามรหัสร้าน + วันที่ เพื่อให้สลับแท็บกลับมาแสดงผลได้ทันที
const dashboardStatsCache = {};
const NOTIF_MUTED_KEY = 'admin_notif_muted';

const getLocalTodayStr = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().split('T')[0];
};

const EMPTY_STATS = {
  totalEmployees: 0,
  presentToday: 0,
  lateToday: 0,
  pendingAdvances: 0,
  pendingLeaves: 0,
  pendingTransfers: 0,
};

export default function AdminDashboard({ currentUser, selectedBranch, onSwitchBranch, onLogout }) {
  const [activeTab, setActiveTab] = useState('home'); // 'home', 'employees', 'payroll', 'settings'
  const [subView, setSubView] = useState(null); // null, 'advances', 'leaves', 'attendance', 'schedules'
  const [attendanceInitialFilter, setAttendanceInitialFilter] = useState('all');
  const [branchInfo, setBranchInfo] = useState(selectedBranch);
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [isTogglingNotif, setIsTogglingNotif] = useState(false);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  const initialShopId = selectedBranch?.id || currentUser?.shop_id;
  const initialCacheKey = initialShopId ? `${initialShopId}_${getLocalTodayStr()}` : null;
  const [stats, setStats] = useState(() =>
    initialCacheKey && dashboardStatsCache[initialCacheKey]
      ? dashboardStatsCache[initialCacheKey]
      : EMPTY_STATS
  );

  const realtimeTimerRef = useRef(null);
  const statsReqIdRef = useRef(0);
  const isFirstHomeEffectRef = useRef(true);
  const toastTimerRef = useRef(null);

  const showToast = (message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ show: true, message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast({ show: false, message: '', type: 'success' });
    }, 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ตรวจสอบสถานะการเปิดแจ้งเตือนบนเครื่องนี้ (เช็กทั้งสิทธิ์เบราว์เซอร์และการกดปิดในแอป)
  useEffect(() => {
    const isMutedLocally = localStorage.getItem(NOTIF_MUTED_KEY) === 'true';
    if (isMutedLocally) {
      setNotifEnabled(false);
      return;
    }

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(function (OneSignal) {
      const hasPermission = Boolean(OneSignal.Notifications?.permission);
      const isOptedIn = OneSignal.User?.PushSubscription?.optedIn !== false;
      setNotifEnabled(hasPermission && isOptedIn);
    });
  }, []);

  // อัปเดตสาขาและผูก Realtime เฉพาะตอนเปลี่ยนสาขา (ไม่สร้าง Channel ใหม่ทุกครั้งที่สลับแท็บ)
  useEffect(() => {
    setBranchInfo(selectedBranch);
    const activeId = selectedBranch?.id || currentUser?.shop_id;
    const cacheKey = activeId ? `${activeId}_${getLocalTodayStr()}` : null;

    if (activeId) {
      setActiveShopId(activeId);
      setStats(cacheKey && dashboardStatsCache[cacheKey] ? dashboardStatsCache[cacheKey] : EMPTY_STATS);
    }
    fetchDashboardStats(activeId);

    const scheduleDebouncedFetch = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        fetchDashboardStats(activeId);
      }, 400);
    };

    const filterOpt = activeId ? { filter: `shop_id=eq.${activeId}` } : {};

    const channel = supabase
      .channel(`admin_realtime_badges_${activeId || 'all'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'advances', ...filterOpt },
        scheduleDebouncedFetch
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'leaves', ...filterOpt },
        scheduleDebouncedFetch
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'shift_transfers', ...filterOpt },
        scheduleDebouncedFetch
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'time_entries', ...filterOpt },
        scheduleDebouncedFetch
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'employee_schedules', ...filterOpt },
        scheduleDebouncedFetch
      )
      .subscribe();

    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [selectedBranch?.id, currentUser?.shop_id]);

  // รีเฟรชตัวเลขเมื่อกลับเข้ามาหน้าหลัก (ข้ามรอบ mount แรกเพื่อไม่ให้ยิงซ้ำ)
  useEffect(() => {
    if (isFirstHomeEffectRef.current) {
      isFirstHomeEffectRef.current = false;
      return;
    }
    if (activeTab === 'home' && !subView) {
      const activeId = branchInfo?.id || selectedBranch?.id || currentUser?.shop_id;
      fetchDashboardStats(activeId);
    }
  }, [activeTab, subView]);

  const fetchDashboardStats = async (overrideShopId = null) => {
    const reqId = ++statsReqIdRef.current;
    try {
      const shopId = overrideShopId || branchInfo?.id || selectedBranch?.id || currentUser?.shop_id;
      if (shopId) {
        setActiveShopId(shopId);
      }

      const todayStr = getLocalTodayStr();
      const [ty, tm, td] = todayStr.split('-').map(Number);
      const startOfDay = new Date(ty, tm - 1, td, 0, 0, 0, 0);
      const endOfDay = new Date(ty, tm - 1, td, 23, 59, 59, 999);
      const startIso = startOfDay.toISOString();
      const endIso = endOfDay.toISOString();

      let empQuery = supabase
        .from('users')
        .select('id, work_start, is_flexible_shift, shops(default_work_start)')
        .eq('role', 'employee')
        .eq('status', 'approved');
      if (shopId) empQuery = empQuery.eq('shop_id', shopId);

      let timeQuery = supabase
        .from('time_entries')
        .select('user_id, created_at, clock_in, clock_out, status')
        .gte('created_at', startIso)
        .lte('created_at', endIso);
      if (shopId) timeQuery = timeQuery.eq('shop_id', shopId);

      let schedQuery = supabase
        .from('employee_schedules')
        .select('employee_id, start_time, is_off_day')
        .eq('work_date', todayStr);
      if (shopId) schedQuery = schedQuery.eq('shop_id', shopId);

      let advQuery = supabase
        .from('advances')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (shopId) advQuery = advQuery.eq('shop_id', shopId);

      let leaveQuery = supabase
        .from('leaves')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (shopId) leaveQuery = leaveQuery.eq('shop_id', shopId);

      let transferQuery = supabase
        .from('shift_transfers')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (shopId) transferQuery = transferQuery.eq('shop_id', shopId);

      // ยิงทั้ง 6 คำสั่งพร้อมกันในรอบเดียว
      const [empRes, timeRes, schedRes, advRes, leaveRes, transferRes] = await Promise.all([
        empQuery,
        timeQuery,
        schedQuery,
        advQuery,
        leaveQuery,
        transferQuery,
      ]);

      if (reqId !== statsReqIdRef.current) return;
      if (empRes.error) throw empRes.error;
      if (timeRes.error) throw timeRes.error;

      const empList = empRes.data || [];
      const timeEntries = timeRes.data || [];
      const daySchedules = schedRes.data || [];

      let presentToday = 0;
      let lateToday = 0;

      empList.forEach((emp) => {
        const empEntries = timeEntries
          .filter((e) => e.user_id === emp.id)
          .sort(
            (a, b) =>
              new Date(b.created_at || b.clock_in || 0) -
              new Date(a.created_at || a.clock_in || 0)
          );
        const entry = empEntries.find((e) => e.clock_out) || empEntries[0];
        if (!entry) return;

        presentToday += 1;

        const customSched = daySchedules.find((s) => s.employee_id === emp.id);
        let effectiveStart = emp.work_start || emp.shops?.default_work_start || '16:00';
        if (customSched && !customSched.is_off_day && customSched.start_time) {
          effectiveStart = customSched.start_time;
        }

        const checkInTime = entry.created_at || entry.clock_in;
        if (checkInTime && effectiveStart && effectiveStart.includes(':')) {
          if (calculateLateMinutes(checkInTime, effectiveStart) > 0) {
            lateToday += 1;
          }
        } else if (entry.status === 'late') {
          lateToday += 1;
        }
      });

      const nextStats = {
        totalEmployees: empList.length,
        presentToday,
        lateToday,
        pendingAdvances: advRes.count || 0,
        pendingLeaves: leaveRes.count || 0,
        pendingTransfers: transferRes.count || 0,
      };

      if (shopId) {
        dashboardStatsCache[`${shopId}_${todayStr}`] = nextStats;
      }
      setStats(nextStats);
    } catch (err) {
      console.error('Error fetching stats:', err);
    }
  };

  // ยืนยันการเปิด / ปิดการแจ้งเตือนจากหน้าต่าง Modal
  const handleConfirmToggleNotifications = () => {
    if (isTogglingNotif) return;
    setIsTogglingNotif(true);

    // กรณีกำลังเปิดอยู่ -> ยืนยันปิดการแจ้งเตือน
    if (notifEnabled) {
      localStorage.setItem(NOTIF_MUTED_KEY, 'true');
      setNotifEnabled(false);
      setShowNotifModal(false);
      showToast('ปิดการแจ้งเตือนบนเครื่องนี้เรียบร้อยแล้ว', 'success');

      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async function (OneSignal) {
        try {
          if (typeof OneSignal.User?.removeTags === 'function') {
            await OneSignal.User.removeTags(['role', 'shop_id']);
          }
          if (typeof OneSignal.User?.PushSubscription?.optOut === 'function') {
            await OneSignal.User.PushSubscription.optOut();
          }
        } catch (err) {
          console.error('OneSignal optOut Error:', err);
        } finally {
          setIsTogglingNotif(false);
        }
      });

      setTimeout(() => setIsTogglingNotif(false), 800);
      return;
    }

    // กรณีกำลังปิดอยู่ -> ยืนยันเปิดการแจ้งเตือน
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal) {
      try {
        await OneSignal.Notifications.requestPermission();
        if (OneSignal.Notifications.permission) {
          if (typeof OneSignal.User?.PushSubscription?.optIn === 'function') {
            await OneSignal.User.PushSubscription.optIn();
          }
          await OneSignal.User.addTags({
            role: 'admin',
            shop_id: String(branchInfo?.id || selectedBranch?.id || 'all'),
          });
          localStorage.removeItem(NOTIF_MUTED_KEY);
          setNotifEnabled(true);
          setShowNotifModal(false);
          showToast('เปิดรับการแจ้งเตือนบนเครื่องนี้เรียบร้อยแล้ว', 'success');
        } else {
          setShowNotifModal(false);
          showToast('กรุณากด "อนุญาต (Allow)" ในการตั้งค่าเพื่อรับการแจ้งเตือน', 'error');
        }
      } catch (err) {
        console.error('OneSignal Error:', err);
        setShowNotifModal(false);
        showToast('ไม่สามารถเปิดแจ้งเตือนได้ กรุณาเปิดผ่านไอคอนแอปบนหน้าจอโฮม', 'error');
      } finally {
        setIsTogglingNotif(false);
      }
    });

    setTimeout(() => {
      setIsTogglingNotif(false);
      setShowNotifModal(false);
    }, 1500);
  };

  const shopName = branchInfo?.shop_name || selectedBranch?.shop_name || 'ร้านตัวอย่าง สาขา1';

  const today = new Date();
  const formattedDate = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;

  const handleOpenAttendance = (filter) => {
    setAttendanceInitialFilter(filter);
    setSubView('attendance');
  };

  const handleNavigateTab = (tab) => {
    setSubView(null);
    setActiveTab(tab);
  };

  const handleBackSubView = () => {
    setSubView(null);
  };

  // ==================== ROUTING / SUBVIEWS ====================
  if (activeTab === 'employees') {
    return (
      <AdminEmployees
        selectedBranch={branchInfo}
        onBack={() => handleNavigateTab('home')}
        onTabChange={handleNavigateTab}
        onOpenSchedules={() => {
          setActiveTab('home');
          setSubView('schedules');
        }}
      />
    );
  }

  if (activeTab === 'payroll') {
    return (
      <AdminPayroll
        selectedBranch={branchInfo}
        onBack={() => handleNavigateTab('home')}
        onTabChange={handleNavigateTab}
      />
    );
  }

  if (activeTab === 'settings') {
    return (
      <AdminSettings
        currentUser={currentUser}
        selectedBranch={branchInfo}
        onBack={() => handleNavigateTab('home')}
        onTabChange={handleNavigateTab}
        onBranchUpdated={(updated) => setBranchInfo(updated)}
      />
    );
  }

  if (subView === 'schedules') {
    return (
      <AdminSchedules
        selectedBranch={branchInfo}
        onBack={handleBackSubView}
        onBranchUpdated={(updated) => setBranchInfo(updated)}
      />
    );
  }

  if (subView === 'advances') {
    return (
      <AdminAdvances
        selectedBranch={branchInfo}
        onBack={handleBackSubView}
        onTabChange={handleNavigateTab}
      />
    );
  }

  if (subView === 'leaves') {
    return (
      <AdminLeaves
        selectedBranch={branchInfo}
        onBack={handleBackSubView}
        onTabChange={handleNavigateTab}
      />
    );
  }

  if (subView === 'attendance') {
    return (
      <AdminAttendanceDetails
        selectedBranch={branchInfo}
        onBack={handleBackSubView}
        onTabChange={handleNavigateTab}
        initialFilter={attendanceInitialFilter}
      />
    );
  }

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      {/* Toast Notification */}
      {toast.show && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs sm:text-sm font-bold flex items-center space-x-2 max-w-[92vw] animate-in fade-in zoom-in duration-150 ${
            toast.type === 'success' ? 'bg-emerald-900 text-white border border-emerald-500/40' : 'bg-red-600 text-white'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertTriangle size={16} className="shrink-0" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* MODAL ยืนยันเปิด / ปิดการแจ้งเตือน */}
      {showNotifModal && (
        <div
          onClick={() => !isTogglingNotif && setShowNotifModal(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center"
          >
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                notifEnabled
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-emerald-100 text-[#15803d]'
              }`}
            >
              {notifEnabled ? <BellOff size={24} /> : <Bell size={24} />}
            </div>

            <div className="space-y-1.5">
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-600">
                สถานะปัจจุบัน: {notifEnabled ? 'เปิดแจ้งเตือนอยู่' : 'ปิดแจ้งเตือนอยู่'}
              </div>
              <h3 className="font-extrabold text-gray-800 text-base">
                {notifEnabled
                  ? 'ต้องการปิดการแจ้งเตือนหรือไม่?'
                  : 'ต้องการเปิดการแจ้งเตือนหรือไม่?'}
              </h3>
              <p className="text-xs text-gray-500 leading-relaxed">
                {notifEnabled
                  ? 'หากปิด เครื่องนี้จะไม่ได้รับการแจ้งเตือนเมื่อพนักงานส่งคำขอเบิกเงิน ลางาน หรือสลับกะ'
                  : 'รับการแจ้งเตือนทันทีบนเครื่องนี้เมื่อพนักงานส่งคำขอเบิกเงินล่วงหน้า ลางาน หรือสลับกะ'}
              </p>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={isTogglingNotif}
                onClick={() => setShowNotifModal(false)}
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl text-xs cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isTogglingNotif}
                onClick={handleConfirmToggleNotifications}
                className={`flex-1 py-2.5 text-white font-bold rounded-2xl text-xs shadow-sm cursor-pointer disabled:bg-gray-400 ${
                  notifEnabled
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-[#15803d] hover:bg-emerald-800'
                }`}
              >
                {isTogglingNotif
                  ? 'กำลังดำเนินการ...'
                  : notifEnabled
                  ? 'ปิดการแจ้งเตือน'
                  : 'เปิดการแจ้งเตือน'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scrollable Main Content Area */}
      <div className="flex-1 pb-24 w-full">

        {/* Header สีเขียวทรงโค้ง ขยายเต็มหน้าจอ 100% */}
        <div className="bg-[#15803d] px-4 py-5 sm:px-6 sm:py-6 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full">
          <div className="w-full max-w-7xl mx-auto">
            <div className="flex justify-between items-center gap-3 mb-4">
              {/* ฝั่งซ้าย: ไอคอนร้าน + ชื่อร้าน + ยินดีต้อนรับ + สลับสาขา */}
              <div className="flex items-center space-x-3 min-w-0 flex-1 text-left">
                <div className="w-11 h-11 sm:w-12 sm:h-12 bg-white/20 rounded-2xl flex items-center justify-center backdrop-blur-sm shrink-0">
                  <Store size={22} className="text-white sm:w-6 sm:h-6" />
                </div>
                <div className="min-w-0 flex-1 text-left">
                  <h1 className="font-extrabold text-white text-base sm:text-lg lg:text-xl leading-tight truncate text-left">
                    ร้าน{shopName}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                    <p className="text-xs text-emerald-100 font-light whitespace-nowrap">
                      ยินดีต้อนรับ
                    </p>
                    {onSwitchBranch && (
                      <button
                        type="button"
                        onClick={onSwitchBranch}
                        className="text-[11px] bg-white/20 hover:bg-white/30 text-white px-2.5 py-0.5 rounded-lg font-semibold inline-flex items-center space-x-1 transition cursor-pointer shrink-0"
                      >
                        <ArrowLeftRight size={11} />
                        <span>สลับสาขา</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* ฝั่งขวา: ปุ่มเปิด/ปิดแจ้งเตือน + ปุ่มออกจากระบบ */}
              <div className="flex items-center space-x-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowNotifModal(true)}
                  title={notifEnabled ? 'แจ้งเตือนเปิดอยู่ (แตะเพื่อตั้งค่า)' : 'ปิดแจ้งเตือนอยู่ (แตะเพื่อตั้งค่า)'}
                  className={`relative w-10 h-10 sm:w-auto sm:h-11 sm:px-4 rounded-2xl flex items-center justify-center sm:space-x-2 text-xs font-bold transition backdrop-blur-sm cursor-pointer active:scale-95 ${
                    notifEnabled
                      ? 'bg-emerald-400/25 hover:bg-emerald-400/35 text-white border border-emerald-200/40'
                      : 'bg-white/15 hover:bg-white/25 text-white/80'
                  }`}
                >
                  {notifEnabled ? (
                    <Bell size={18} className="text-yellow-300 fill-yellow-300" />
                  ) : (
                    <BellOff size={18} className="text-white/80" />
                  )}
                  {notifEnabled && (
                    <span className="sm:hidden absolute top-2 right-2 w-2 h-2 bg-yellow-300 rounded-full ring-2 ring-[#15803d]" />
                  )}
                  <span className="hidden sm:inline">
                    {notifEnabled ? 'แจ้งเตือนเปิดอยู่' : 'ปิดแจ้งเตือนอยู่'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onLogout}
                  title="ออกจากระบบ"
                  className="w-10 h-10 sm:w-11 sm:h-11 bg-white/10 hover:bg-white/20 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
                >
                  <LogOut size={18} />
                </button>
              </div>
            </div>

            <div className="bg-[#0e5c2b]/80 backdrop-blur-md rounded-2xl px-4 py-3 flex justify-between items-center text-xs sm:text-sm">
              <span className="font-medium text-emerald-100">วันที่: {formattedDate}</span>
              <span className="bg-white text-[#15803d] font-bold px-3.5 py-1 rounded-full text-xs">
                พนักงานที่มา {stats.presentToday}/{stats.totalEmployees}
              </span>
            </div>
          </div>
        </div>

        {/* TAB 1: หน้าแรก (Dashboard Content เต็มพื้นที่ Responsive) */}
        {activeTab === 'home' && (
          <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">

            {/* การ์ดสรุปยอด 2 บล็อก */}
            <div className="grid grid-cols-2 gap-3.5 sm:gap-5 lg:gap-6">
              <button
                type="button"
                onClick={() => handleOpenAttendance('present')}
                className="bg-white rounded-3xl p-5 sm:p-6 lg:p-8 shadow-sm border border-gray-100 flex flex-col items-center justify-center text-center hover:bg-emerald-50/50 hover:border-emerald-200 transition group active:scale-95 cursor-pointer"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 bg-emerald-100/70 text-emerald-600 rounded-full flex items-center justify-center mb-2.5 group-hover:scale-110 transition">
                  <CheckCircle2 size={26} strokeWidth={2.5} className="sm:w-7 sm:h-7" />
                </div>
                <span className="text-2xl sm:text-3xl lg:text-4xl font-black text-gray-800">{stats.presentToday}</span>
                <span className="text-xs sm:text-sm text-gray-500 group-hover:text-emerald-700 font-medium mt-1">
                  มาทำงานวันนี้
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenAttendance('late')}
                className="bg-white rounded-3xl p-5 sm:p-6 lg:p-8 shadow-sm border border-gray-100 flex flex-col items-center justify-center text-center hover:bg-orange-50/50 hover:border-orange-200 transition group active:scale-95 cursor-pointer"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 bg-orange-100/80 text-orange-600 rounded-full flex items-center justify-center mb-2.5 group-hover:scale-110 transition">
                  <Clock size={26} strokeWidth={2.5} className="sm:w-7 sm:h-7" />
                </div>
                <span className="text-2xl sm:text-3xl lg:text-4xl font-black text-gray-800">{stats.lateToday}</span>
                <span className="text-xs sm:text-sm text-gray-500 group-hover:text-orange-700 font-medium mt-1">
                  มาสายวันนี้
                </span>
              </button>
            </div>

            {/* ส่วนจัดการตารางกะ & รายการรอตรวจสอบ (เรียง 1 คอลัมน์บนมือถือ / 2 คอลัมน์บนจอคอม) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* การจัดการตารางกะ & สลับกะ */}
              <div className="space-y-3">
                <h2 className="font-bold text-gray-800 text-sm sm:text-base text-left">ตารางกะการทำงาน</h2>
                <button
                  type="button"
                  onClick={() => setSubView('schedules')}
                  className="w-full bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-emerald-200/80 flex items-center justify-between hover:bg-emerald-50/50 transition group cursor-pointer"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 bg-emerald-100 text-[#15803d] rounded-2xl flex items-center justify-center shrink-0">
                      <CalendarClock size={22} />
                    </div>
                    <div className="text-left min-w-0">
                      <h3 className="font-bold text-gray-800 text-xs sm:text-sm group-hover:text-emerald-800 truncate">
                        จัดตารางกะ / โอนกะ / สลับกะ
                      </h3>
                      <p className="text-[11px] sm:text-xs text-gray-400 truncate mt-0.5">
                        กำหนดกะเช้า-บ่าย-ค่ำ และอนุมัติคำขอเปลี่ยนกะ
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0 ml-2">
                    {stats.pendingTransfers > 0 && (
                      <span className="bg-red-500 text-white text-xs font-black px-2.5 py-0.5 rounded-full shadow-sm animate-pulse">
                        {stats.pendingTransfers}
                      </span>
                    )}
                    <ChevronRight size={18} className="text-gray-300 group-hover:text-emerald-600 transition" />
                  </div>
                </button>
              </div>

              {/* รายการรอการตรวจสอบ */}
              <div className="space-y-3">
                <h2 className="font-bold text-gray-800 text-sm sm:text-base text-left">รายการรอการตรวจสอบ</h2>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setSubView('advances')}
                    className="w-full bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between hover:bg-emerald-50/50 transition group cursor-pointer"
                  >
                    <div className="flex items-center space-x-3.5 min-w-0">
                      <div className="w-11 h-11 sm:w-12 sm:h-12 bg-emerald-100/70 text-emerald-600 rounded-2xl flex items-center justify-center shrink-0">
                        <Banknote size={22} />
                      </div>
                      <div className="text-left min-w-0">
                        <h3 className="font-bold text-gray-800 text-xs sm:text-sm group-hover:text-emerald-800 truncate">
                          ขอเบิกเงินล่วงหน้า
                        </h3>
                        <p className="text-[11px] sm:text-xs text-gray-400 truncate mt-0.5">ตรวจสอบและโอนเงิน</p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0 ml-2">
                      {stats.pendingAdvances > 0 && (
                        <span className="bg-red-500 text-white text-xs font-black px-2.5 py-0.5 rounded-full shadow-sm animate-pulse">
                          {stats.pendingAdvances}
                        </span>
                      )}
                      <ChevronRight size={18} className="text-gray-300 group-hover:text-emerald-600 transition" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubView('leaves')}
                    className="w-full bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-gray-100 flex items-center justify-between hover:bg-purple-50/50 transition group cursor-pointer"
                  >
                    <div className="flex items-center space-x-3.5 min-w-0">
                      <div className="w-11 h-11 sm:w-12 sm:h-12 bg-purple-100/70 text-purple-600 rounded-2xl flex items-center justify-center shrink-0">
                        <Calendar size={22} />
                      </div>
                      <div className="text-left min-w-0">
                        <h3 className="font-bold text-gray-800 text-xs sm:text-sm group-hover:text-purple-800 truncate">
                          คำขอลางาน
                        </h3>
                        <p className="text-[11px] sm:text-xs text-gray-400 truncate mt-0.5">อนุมัติการลาพนักงาน</p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0 ml-2">
                      {stats.pendingLeaves > 0 && (
                        <span className="bg-red-500 text-white text-xs font-black px-2.5 py-0.5 rounded-full shadow-sm animate-pulse">
                          {stats.pendingLeaves}
                        </span>
                      )}
                      <ChevronRight size={18} className="text-gray-300 group-hover:text-purple-600 transition" />
                    </div>
                  </button>
                </div>
              </div>
            </div>

          </div>
        )}
      </div>

      {/* Bottom Navigation Bar จัดกลาง ปรับตามทุกขนาดหน้าจอ */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-white/95 backdrop-blur-md rounded-[28px] shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          type="button"
          onClick={() => handleNavigateTab('home')}
          className={`flex flex-col items-center py-1.5 px-3 rounded-2xl transition cursor-pointer ${
            activeTab === 'home' && !subView
              ? 'bg-emerald-50 text-[#15803d] font-bold'
              : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Home size={20} className={activeTab === 'home' && !subView ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavigateTab('employees')}
          className={`flex flex-col items-center py-1.5 px-3 rounded-2xl transition cursor-pointer ${
            activeTab === 'employees'
              ? 'bg-emerald-50 text-[#15803d] font-bold'
              : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Users size={20} className={activeTab === 'employees' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] mt-0.5">พนักงาน</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavigateTab('payroll')}
          className={`flex flex-col items-center py-1.5 px-3 rounded-2xl transition cursor-pointer ${
            activeTab === 'payroll'
              ? 'bg-emerald-50 text-[#15803d] font-bold'
              : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Calculator size={20} className={activeTab === 'payroll' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] mt-0.5">เงินเดือน</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavigateTab('settings')}
          className={`flex flex-col items-center py-1.5 px-3 rounded-2xl transition cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-emerald-50 text-[#15803d] font-bold'
              : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Settings size={20} className={activeTab === 'settings' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] mt-0.5">ตั้งค่า</span>
        </button>
      </div>

    </div>
  );
}