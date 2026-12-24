import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  Home, Users, Calculator, Settings, Bell, BellOff, ArrowLeftRight, CalendarClock,
  AlertTriangle, AlertCircle
} from 'lucide-react';

// แคชตัวเลขสรุปหน้าแรกตามรหัสร้าน + วันที่ เพื่อให้สลับแท็บกลับมาแสดงผลได้ทันที
const dashboardStatsCache = {};
const NOTIF_MUTED_KEY = 'admin_notif_muted';
const ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

const getLocalTodayStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const formatDisplayDate = (dateStr) => {
  const parts = String(dateStr || '').split('-');
  if (parts.length !== 3) return dateStr || '-';
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const safeGetNotifMuted = () => {
  try {
    return window.localStorage.getItem(NOTIF_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
};

const safeSetNotifMuted = (muted) => {
  try {
    if (muted) window.localStorage.setItem(NOTIF_MUTED_KEY, 'true');
    else window.localStorage.removeItem(NOTIF_MUTED_KEY);
  } catch {}
};

// หาก clock_in เป็น ISO timestamp (เช่น กรณีแอดมินแก้เวลาย้อนหลัง) ให้ใช้ก่อน มิฉะนั้น fallback ไป created_at
const resolveCheckInTime = (entry) => {
  if (
    entry?.clock_in &&
    ISO_TIMESTAMP_REGEX.test(String(entry.clock_in)) &&
    !Number.isNaN(new Date(entry.clock_in).getTime())
  ) {
    return entry.clock_in;
  }
  return entry?.created_at || entry?.clock_in || null;
};

const getEntryTimestamp = (entry) => {
  const raw = resolveCheckInTime(entry);
  if (!raw) return 0;
  const t = new Date(raw).getTime();
  return Number.isNaN(t) ? 0 : t;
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
  const routeShopId = selectedBranch?.id || currentUser?.shop_id || '';

  const [activeTab, setActiveTab] = useState('home'); // 'home', 'employees', 'payroll', 'settings'
  const [subView, setSubView] = useState(null); // null, 'advances', 'leaves', 'attendance', 'schedules'
  const [attendanceInitialFilter, setAttendanceInitialFilter] = useState('all');
  const [branchInfo, setBranchInfo] = useState(selectedBranch);
  const [dashboardDate, setDashboardDate] = useState(getLocalTodayStr);
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [isTogglingNotif, setIsTogglingNotif] = useState(false);
  const [statsError, setStatsError] = useState('');
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  const initialCacheKey = routeShopId ? `${routeShopId}_${getLocalTodayStr()}` : null;
  const initialStats =
    initialCacheKey && dashboardStatsCache[initialCacheKey]
      ? dashboardStatsCache[initialCacheKey]
      : EMPTY_STATS;

  const [stats, setStats] = useState(initialStats);

  const statsRef = useRef(initialStats);
  const realtimeTimerRef = useRef(null);
  const statsReqIdRef = useRef(0);
  const isFirstHomeEffectRef = useRef(true);
  const toastTimerRef = useRef(null);
  const notifTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  const activeShopId = branchInfo?.id || routeShopId;

  const clearNotifTimer = useCallback(() => {
    if (notifTimerRef.current) {
      clearTimeout(notifTimerRef.current);
      notifTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback((message, type = 'success') => {
    if (!isMountedRef.current) return;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ show: true, message, type });
    toastTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setToast({ show: false, message: '', type: 'success' });
      }
    }, 3200);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      clearNotifTimer();
    };
  }, [clearNotifTimer]);

  useEffect(() => {
    setBranchInfo(selectedBranch);
  }, [selectedBranch]);

  // รองรับปุ่ม Escape เพื่อปิดหน้าต่างแจ้งเตือน
  useEffect(() => {
    if (!showNotifModal) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isTogglingNotif) {
        setShowNotifModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showNotifModal, isTogglingNotif]);

  // ตรวจสอบสถานะการเปิดแจ้งเตือนบนเครื่องนี้ (เช็กทั้งสิทธิ์เบราว์เซอร์และการกดปิดในแอป)
  useEffect(() => {
    if (safeGetNotifMuted()) {
      setNotifEnabled(false);
      return;
    }

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(function (OneSignal) {
      if (!isMountedRef.current) return;
      const hasPermission = Boolean(OneSignal?.Notifications?.permission);
      const isOptedIn = OneSignal?.User?.PushSubscription?.optedIn !== false;
      setNotifEnabled(hasPermission && isOptedIn);
    });
  }, []);

  // อัปเดต tag shop_id ใน OneSignal เมื่อสลับสาขาขณะเปิดแจ้งเตือนอยู่
  useEffect(() => {
    if (!notifEnabled || !activeShopId || safeGetNotifMuted()) return;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal) {
      if (!isMountedRef.current) return;
      try {
        if (typeof OneSignal?.User?.addTags === 'function') {
          await OneSignal.User.addTags({
            role: 'admin',
            shop_id: String(activeShopId),
          });
        }
      } catch (err) {
        console.error('OneSignal tag sync Error:', err);
      }
    });
  }, [notifEnabled, activeShopId]);

  const fetchDashboardStats = useCallback(async (shopId) => {
    const reqId = ++statsReqIdRef.current;

    if (!shopId) {
      statsRef.current = EMPTY_STATS;
      if (isMountedRef.current) {
        setStats(EMPTY_STATS);
        setStatsError('');
      }
      return;
    }

    try {
      setActiveShopId(shopId);

      const todayStr = getLocalTodayStr();
      const [ty, tm, td] = todayStr.split('-').map(Number);
      const startIso = new Date(ty, tm - 1, td, 0, 0, 0, 0).toISOString();
      const endIso = new Date(ty, tm - 1, td, 23, 59, 59, 999).toISOString();

      const empQuery = supabase
        .from('users')
        .select('id, work_start, is_flexible_shift, shops(default_work_start)')
        .eq('role', 'employee')
        .eq('status', 'approved')
        .eq('shop_id', shopId);

      const timeQuery = supabase
        .from('time_entries')
        .select('user_id, created_at, clock_in, clock_out, status')
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .eq('shop_id', shopId);

      const schedQuery = supabase
        .from('employee_schedules')
        .select('employee_id, start_time, is_off_day')
        .eq('work_date', todayStr)
        .eq('shop_id', shopId);

      const advQuery = supabase
        .from('advances')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending')
        .eq('shop_id', shopId);

      const leaveQuery = supabase
        .from('leaves')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending')
        .eq('shop_id', shopId);

      const transferQuery = supabase
        .from('shift_transfers')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending')
        .eq('shop_id', shopId);

      // ยิงทั้ง 6 คำสั่งพร้อมกันในรอบเดียว
      const [empRes, timeRes, schedRes, advRes, leaveRes, transferRes] = await Promise.all([
        empQuery,
        timeQuery,
        schedQuery,
        advQuery,
        leaveQuery,
        transferQuery,
      ]);

      if (!isMountedRef.current || reqId !== statsReqIdRef.current) return;
      if (empRes.error) throw empRes.error;
      if (timeRes.error) throw timeRes.error;

      const partialErrors = [];
      if (schedRes.error) partialErrors.push('ตารางกะ');
      if (advRes.error) partialErrors.push('คำขอเบิกเงิน');
      if (leaveRes.error) partialErrors.push('คำขอลางาน');
      if (transferRes.error) partialErrors.push('คำขอสลับกะ');

      if (partialErrors.length > 0) {
        console.error('Partial dashboard stats errors:', {
          sched: schedRes.error,
          adv: advRes.error,
          leave: leaveRes.error,
          transfer: transferRes.error,
        });
      }

      const empList = empRes.data || [];
      const timeEntries = timeRes.data || [];
      const daySchedules = schedRes.data || [];

      // จัดกลุ่มด้วย Map เพื่อความแม่นยำและไม่ต้องค้นหาซ้ำแบบ O(n*m)
      const entriesByEmp = new Map();
      timeEntries.forEach((entry) => {
        if (!entry?.user_id) return;
        const list = entriesByEmp.get(entry.user_id);
        if (list) list.push(entry);
        else entriesByEmp.set(entry.user_id, [entry]);
      });

      const schedByEmp = new Map();
      daySchedules.forEach((sched) => {
        if (sched?.employee_id) schedByEmp.set(sched.employee_id, sched);
      });

      let presentToday = 0;
      let computedLateToday = 0;

      empList.forEach((emp) => {
        const empEntries = entriesByEmp.get(emp.id);
        if (!empEntries || empEntries.length === 0) return;

        empEntries.sort((a, b) => getEntryTimestamp(b) - getEntryTimestamp(a));
        const entry = empEntries.find((e) => e.clock_out) || empEntries[0];
        if (!entry) return;

        presentToday += 1;

        if (schedRes.error) return;

        const customSched = schedByEmp.get(emp.id);
        // มาช่วยงานวันหยุดไม่นับว่ามาสาย
        if (customSched?.is_off_day) return;

        const shopObj = Array.isArray(emp.shops) ? emp.shops[0] : emp.shops;
        let effectiveStart = null;
        if (customSched?.start_time) {
          effectiveStart = customSched.start_time;
        } else if (!emp.is_flexible_shift) {
          effectiveStart = emp.work_start || shopObj?.default_work_start || '16:00';
        }

        // พนักงานกะยืดหยุ่นที่ไม่มีตารางกะกำหนดเวลาของวันนี้ ไม่นับว่ามาสาย
        if (!effectiveStart) return;

        const checkInTime = resolveCheckInTime(entry);
        if (checkInTime && typeof effectiveStart === 'string' && effectiveStart.includes(':')) {
          if (Number(calculateLateMinutes(checkInTime, effectiveStart)) > 0) {
            computedLateToday += 1;
          }
        } else if (entry.status === 'late') {
          computedLateToday += 1;
        }
      });

      const prev = statsRef.current || EMPTY_STATS;
      const nextStats = {
        totalEmployees: empList.length,
        presentToday,
        lateToday: schedRes.error ? prev.lateToday : computedLateToday,
        pendingAdvances: advRes.error ? prev.pendingAdvances : advRes.count || 0,
        pendingLeaves: leaveRes.error ? prev.pendingLeaves : leaveRes.count || 0,
        pendingTransfers: transferRes.error ? prev.pendingTransfers : transferRes.count || 0,
      };

      statsRef.current = nextStats;
      setDashboardDate(todayStr);
      setStats(nextStats);

      if (partialErrors.length === 0) {
        dashboardStatsCache[`${shopId}_${todayStr}`] = nextStats;
        setStatsError('');
      } else {
        setStatsError(`อัปเดตข้อมูลบางส่วนไม่สำเร็จ (${partialErrors.join(', ')}) แสดงค่าล่าสุดที่มีอยู่`);
      }
    } catch (err) {
      if (!isMountedRef.current || reqId !== statsReqIdRef.current) return;
      console.error('Error fetching stats:', err);
      setStatsError(
        `โหลดสรุปข้อมูลหน้าแรกไม่สำเร็จ (${err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'})`
      );
    }
  }, []);

  // อัปเดตสาขาและผูก Realtime เฉพาะตอนเปลี่ยนสาขา (ไม่สร้าง Channel ใหม่ทุกครั้งที่สลับแท็บ)
  useEffect(() => {
    const todayStr = getLocalTodayStr();
    setDashboardDate(todayStr);
    setStatsError('');

    if (!routeShopId) {
      statsRef.current = EMPTY_STATS;
      setStats(EMPTY_STATS);
      return;
    }

    const cacheKey = `${routeShopId}_${todayStr}`;
    const cached = dashboardStatsCache[cacheKey] || EMPTY_STATS;
    statsRef.current = cached;
    setActiveShopId(routeShopId);
    setStats(cached);

    fetchDashboardStats(routeShopId);

    const scheduleDebouncedFetch = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        fetchDashboardStats(routeShopId);
      }, 400);
    };

    const filterOpt = { filter: `shop_id=eq.${routeShopId}` };

    const channel = supabase
      .channel(`admin_realtime_badges_${routeShopId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'advances', ...filterOpt }, scheduleDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leaves', ...filterOpt }, scheduleDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_transfers', ...filterOpt }, scheduleDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'time_entries', ...filterOpt }, scheduleDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'employee_schedules', ...filterOpt }, scheduleDebouncedFetch)
      .subscribe();

    return () => {
      statsReqIdRef.current += 1;
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [routeShopId, fetchDashboardStats]);

  // รีเฟรชตัวเลขเมื่อกลับเข้ามาหน้าหลัก (ข้ามรอบ mount แรกเพื่อไม่ให้ยิงซ้ำ)
  useEffect(() => {
    if (isFirstHomeEffectRef.current) {
      isFirstHomeEffectRef.current = false;
      return;
    }
    if (activeTab === 'home' && !subView && activeShopId) {
      fetchDashboardStats(activeShopId);
    }
  }, [activeTab, subView, activeShopId, fetchDashboardStats]);

  // ยืนยันการเปิด / ปิดการแจ้งเตือนจากหน้าต่าง Modal
  const handleConfirmToggleNotifications = () => {
    if (isTogglingNotif) return;
    setIsTogglingNotif(true);
    clearNotifTimer();

    // กรณีกำลังเปิดอยู่ -> ยืนยันปิดการแจ้งเตือน
    if (notifEnabled) {
      safeSetNotifMuted(true);
      setNotifEnabled(false);
      setShowNotifModal(false);
      showToast('ปิดการแจ้งเตือนบนเครื่องนี้เรียบร้อยแล้ว', 'success');

      // เผื่อกรณี OneSignal SDK ถูกบล็อกหรือไม่ตอบกลับ
      notifTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) setIsTogglingNotif(false);
      }, 4000);

      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async function (OneSignal) {
        clearNotifTimer();
        try {
          if (typeof OneSignal?.User?.removeTags === 'function') {
            await OneSignal.User.removeTags(['role', 'shop_id']);
          }
          if (typeof OneSignal?.User?.PushSubscription?.optOut === 'function') {
            await OneSignal.User.PushSubscription.optOut();
          }
        } catch (err) {
          console.error('OneSignal optOut Error:', err);
        } finally {
          if (isMountedRef.current) setIsTogglingNotif(false);
        }
      });
      return;
    }

    // กรณีกำลังปิดอยู่ -> ยืนยันเปิดการแจ้งเตือน
    // เผื่อกรณี OneSignal SDK โหลดไม่ขึ้น/ถูกบล็อก (จะถูกยกเลิกทันทีเมื่อ SDK ตอบกลับ)
    notifTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      setIsTogglingNotif(false);
      setShowNotifModal(false);
      showToast('ไม่สามารถเชื่อมต่อบริการแจ้งเตือนได้ กรุณาลองใหม่อีกครั้ง', 'error');
    }, 10000);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal) {
      clearNotifTimer();
      if (!isMountedRef.current) return;
      try {
        if (!OneSignal?.Notifications?.requestPermission) {
          throw new Error('OneSignal unavailable');
        }
        await OneSignal.Notifications.requestPermission();
        if (!isMountedRef.current) return;

        if (OneSignal.Notifications.permission) {
          if (typeof OneSignal.User?.PushSubscription?.optIn === 'function') {
            await OneSignal.User.PushSubscription.optIn();
          }
          if (typeof OneSignal.User?.addTags === 'function') {
            await OneSignal.User.addTags({
              role: 'admin',
              shop_id: String(activeShopId || 'all'),
            });
          }
          safeSetNotifMuted(false);
          if (isMountedRef.current) {
            setNotifEnabled(true);
            setShowNotifModal(false);
            showToast('เปิดรับการแจ้งเตือนบนเครื่องนี้เรียบร้อยแล้ว', 'success');
          }
        } else {
          setShowNotifModal(false);
          showToast('กรุณากด "อนุญาต (Allow)" ในการตั้งค่าเพื่อรับการแจ้งเตือน', 'error');
        }
      } catch (err) {
        console.error('OneSignal Error:', err);
        if (isMountedRef.current) {
          setShowNotifModal(false);
          showToast('ไม่สามารถเปิดแจ้งเตือนได้ กรุณาเปิดผ่านไอคอนแอปบนหน้าจอโฮม', 'error');
        }
      } finally {
        if (isMountedRef.current) setIsTogglingNotif(false);
      }
    });
  };

  const rawShopName = branchInfo?.shop_name || selectedBranch?.shop_name || 'สาขาหลัก';
  const shopDisplayName = rawShopName.startsWith('ร้าน') ? rawShopName : `ร้าน${rawShopName}`;
  const formattedDate = formatDisplayDate(dashboardDate);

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
          {toast.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0" />
          ) : (
            <AlertTriangle size={16} className="shrink-0" />
          )}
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
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 disabled:opacity-60 text-gray-700 font-bold rounded-2xl text-xs cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isTogglingNotif}
                onClick={handleConfirmToggleNotifications}
                className={`flex-1 py-2.5 text-white font-bold rounded-2xl text-xs shadow-sm cursor-pointer disabled:bg-gray-400 disabled:cursor-not-allowed ${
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
                    {shopDisplayName}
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
                  aria-label={notifEnabled ? 'ตั้งค่าการแจ้งเตือน (เปิดอยู่)' : 'ตั้งค่าการแจ้งเตือน (ปิดอยู่)'}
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
                  aria-label="ออกจากระบบ"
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
            {/* แจ้งเตือนเมื่อโหลดสถิติไม่ครบหรือล้มเหลว */}
            {statsError && (
              <div className="bg-red-50 border border-red-200 text-red-900 rounded-2xl p-3.5 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-left">
                <div className="flex items-start space-x-2">
                  <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" />
                  <p className="font-semibold leading-snug">{statsError}</p>
                </div>
                {activeShopId && (
                  <button
                    type="button"
                    onClick={() => fetchDashboardStats(activeShopId)}
                    className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs shrink-0 transition cursor-pointer"
                  >
                    ลองโหลดใหม่
                  </button>
                )}
              </div>
            )}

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