import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, CheckCircle2, Search, X, Calendar, Users,
  Home, Calculator, Settings, AlertTriangle, Plus, RefreshCw
} from 'lucide-react';
import {
  calculateLateMinutes,
  calculateEntryHours,
  toLocalDateStr
} from './payroll/payrollHelpers';
import {
  PAGE_SIZE,
  getLocalTodayStr,
  formatThaiDate,
  toInputTime,
  buildLocalDateTimeIso,
  filterDailyEmployees,
  filterMonthlyRecords
} from './attendance/attendanceHelpers';
import DailyAttendanceTab from './attendance/DailyAttendanceTab';
import MonthlyAttendanceTab from './attendance/MonthlyAttendanceTab';
import {
  PhotoPreviewModal,
  AttendanceEntryModal,
  DeleteAttendanceModal
} from './attendance/AttendanceModals';

// แคชข้อมูลชั่วคราวเพื่อให้สลับแท็บหรือเปลี่ยนวันที่กลับมาแสดงผลได้ทันที
const dailyAttendanceCache = {};
const monthlyHistoryCache = {};
const avatarCacheByShop = {};

const EMPLOYEE_SELECT_COLS =
  'id, name, position, work_start, work_end, off_day, is_flexible_shift, status, shops(default_work_start, default_work_end, default_off_day)';

const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

const normalizeTimeHHmm = (val, fallback) => {
  if (typeof val !== 'string' || !val.includes(':')) return fallback;
  return val.trim().slice(0, 5);
};

const normalizeOffDayName = (val) => {
  if (!val) return '';
  const clean = String(val).trim().replace(/^วัน/, '');
  if (!clean || clean === 'ไม่มีวันหยุด' || clean === 'ตามตารางกะ') return '';
  return clean;
};

// แปลงวันที่ใบลาเป็น YYYY-MM-DD ตามเวลาท้องถิ่น (รองรับทั้งคอลัมน์ DATE และ TIMESTAMPTZ)
const toDateKey = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return toLocalDateStr(s);
};

export default function AdminAttendanceDetails({ selectedBranch, onBack, onTabChange }) {
  const [viewMode, setViewMode] = useState('daily'); // 'daily' | 'monthly'
  const [selectedDate, setSelectedDate] = useState(getLocalTodayStr);
  const [selectedMonth, setSelectedMonth] = useState(() => getLocalTodayStr().slice(0, 7));
  const [selectedEmpFilter, setSelectedEmpFilter] = useState('all');

  const [dailyEmployees, setDailyEmployees] = useState([]);
  const [employeeOptions, setEmployeeOptions] = useState([]);
  const [monthlyRecords, setMonthlyRecords] = useState([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  const [entryModal, setEntryModal] = useState({
    open: false,
    mode: 'edit', // 'edit' | 'create'
    entryId: null,
    userId: '',
    empName: '',
    originalWorkDate: '',
    workDate: '',
    checkInTime: '16:00',
    checkOutTime: '',
    shiftHint: '',
    status: 'on_time',
    adminNote: ''
  });
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeletingEntry, setIsDeletingEntry] = useState(false);

  // ตัวนับกันข้อมูลเก่าเขียนทับตอนสลับวัน/เดือน/สาขาหรือพนักงานเร็ว ๆ
  const dailyReqIdRef = useRef(0);
  const monthlyReqIdRef = useRef(0);
  const shiftReqIdRef = useRef(0);
  const toastTimerRef = useRef(null);
  const prevShopIdRef = useRef(null);
  const avatarRefreshedShopRef = useRef(null);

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

  useEffect(() => {
    const shopId = selectedBranch?.id || null;

    if (!shopId) {
      prevShopIdRef.current = null;
      avatarRefreshedShopRef.current = null;
      setDailyEmployees([]);
      setEmployeeOptions([]);
      setMonthlyRecords([]);
      setLoadError('');
      setLoading(false);
      return;
    }

    // เคลียร์ state และปิด Modal เดิมเมื่อสลับสาขา
    if (prevShopIdRef.current !== shopId) {
      prevShopIdRef.current = shopId;
      avatarRefreshedShopRef.current = null;
      setSelectedEmpFilter('all');
      setSearchQuery('');
      setDailyEmployees([]);
      setEmployeeOptions([]);
      setMonthlyRecords([]);
      setPreviewPhoto(null);
      setDeleteTarget(null);
      setEntryModal((prev) => ({ ...prev, open: false }));
      setLoadError('');
    }

    setActiveShopId(shopId);
    setFilterStatus('all');
    setVisibleCount(PAGE_SIZE);

    if (viewMode === 'daily') {
      fetchDailyAttendance(false);
    } else {
      fetchMonthlyHistory(false);
    }
  }, [selectedBranch?.id, viewMode, selectedDate, selectedMonth]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedEmpFilter, filterStatus, searchQuery]);

  // ดึง time_entries แบบไม่ดึงรูป Base64 ขนาดใหญ่
  const fetchTimeEntriesLight = async (shopId, startIso, endIso, orderDesc = false) => {
    if (!shopId) return { data: [], error: new Error('ไม่พบรหัสสาขา') };

    const buildQuery = (cols) => {
      let q = supabase
        .from('time_entries')
        .select(cols)
        .eq('shop_id', shopId)
        .gte('created_at', startIso)
        .lte('created_at', endIso);
      if (orderDesc) q = q.order('created_at', { ascending: false });
      return q;
    };

    let res = await buildQuery(
      'id, user_id, created_at, clock_in, clock_out, status, edited_by_admin, admin_note'
    );
    if (
      res.error &&
      (res.error.message?.includes('edited_by_admin') || res.error.message?.includes('admin_note'))
    ) {
      res = await buildQuery('id, user_id, created_at, clock_in, clock_out, status');
    }
    return res;
  };

  // โหลดรูปโปรไฟล์ + รูปถ่ายเข้า-ออกเบื้องหลัง (ใช้ร่วมกันทั้ง 2 โหมด)
  const fetchMediaBackground = (shopId, startIso, endIso, hasEntries, forceRefreshAvatars = false) => {
    const shouldFetchAvatars = forceRefreshAvatars || avatarRefreshedShopRef.current !== shopId;
    if (shouldFetchAvatars) {
      avatarRefreshedShopRef.current = shopId;
    }

    const avatarPromise = shouldFetchAvatars
      ? supabase
          .from('users')
          .select('id, avatar_url')
          .eq('role', 'employee')
          .eq('shop_id', shopId)
          .not('avatar_url', 'is', null)
          .then(({ data, error }) => {
            if (error) {
              avatarRefreshedShopRef.current = null;
              return null;
            }
            const map = {};
            (data || []).forEach((r) => {
              map[r.id] = r.avatar_url;
            });
            avatarCacheByShop[shopId] = map;
            return map;
          })
      : Promise.resolve(avatarCacheByShop[shopId] || null);

    const photoPromise = hasEntries
      ? supabase
          .from('time_entries')
          .select('id, check_in_photo, check_out_photo')
          .eq('shop_id', shopId)
          .gte('created_at', startIso)
          .lte('created_at', endIso)
          .then(({ data, error }) => {
            if (error) return null;
            const photoMap = {};
            (data || []).forEach((p) => {
              photoMap[p.id] = {
                checkInPhoto: p.check_in_photo || null,
                checkOutPhoto: p.check_out_photo || null
              };
            });
            return photoMap;
          })
      : Promise.resolve({});

    return Promise.all([avatarPromise, photoPromise]);
  };

  // 1. ดึงข้อมูลแบบรายวัน
  const fetchDailyAttendance = async (forceRefresh = false) => {
    const shopId = selectedBranch?.id;
    if (!shopId) return;

    const reqId = ++dailyReqIdRef.current;
    const targetDateStr =
      typeof selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate)
        ? selectedDate
        : getLocalTodayStr();
    const cacheKey = `${shopId}_${targetDateStr}`;
    const hasCache = Boolean(dailyAttendanceCache[cacheKey]);

    if (!forceRefresh && hasCache) {
      const cached = dailyAttendanceCache[cacheKey];
      setDailyEmployees(cached);
      setEmployeeOptions(cached.filter((e) => e.status === 'approved'));
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadError('');
    setActiveShopId(shopId);

    try {
      const [ty, tm, td] = targetDateStr.split('-').map(Number);
      const startOfDay = new Date(ty, tm - 1, td, 0, 0, 0, 0);
      const endOfDay = new Date(ty, tm - 1, td, 23, 59, 59, 999);
      const startIso = startOfDay.toISOString();
      const endIso = endOfDay.toISOString();
      const targetThaiDay = THAI_DAYS[startOfDay.getDay()];

      const [empRes, timeRes, schedRes, leaveRes] = await Promise.all([
        supabase
          .from('users')
          .select(EMPLOYEE_SELECT_COLS)
          .eq('role', 'employee')
          .eq('shop_id', shopId),
        fetchTimeEntriesLight(shopId, startIso, endIso, false),
        supabase
          .from('employee_schedules')
          .select('employee_id, start_time, end_time, shift_name, is_off_day')
          .eq('shop_id', shopId)
          .eq('work_date', targetDateStr),
        supabase
          .from('leaves')
          .select('user_id, leave_type, reason, start_date, end_date')
          .eq('shop_id', shopId)
          .eq('status', 'approved')
          .lte('start_date', endIso)
          .gte('end_date', startIso)
      ]);

      if (reqId !== dailyReqIdRef.current) return;
      if (empRes.error) throw empRes.error;
      if (timeRes.error) throw timeRes.error;
      if (schedRes.error) throw schedRes.error;
      if (leaveRes.error) throw leaveRes.error;

      const allEmps = empRes.data || [];
      const approvedEmps = allEmps.filter((e) => e.status === 'approved');
      const timeEntries = timeRes.data || [];
      const daySchedules = schedRes.data || [];

      // กรองช่วงวันลาซ้ำด้วยวันที่ท้องถิ่น YYYY-MM-DD กันเหลื่อมวันจาก UTC+7 กับคอลัมน์ DATE
      const leaveEntries = (leaveRes.data || []).filter((l) => {
        const sKey = toDateKey(l.start_date);
        const eKey = toDateKey(l.end_date);
        return sKey && eKey && sKey <= targetDateStr && eKey >= targetDateStr;
      });

      const entryUserIds = new Set(timeEntries.map((t) => t.user_id));
      // แสดงเฉพาะพนักงานที่ยัง approved หรือมีรายการลงเวลาจริงในวันนั้น (กันคนลาออกถูกนับขาดงาน)
      const displayEmps = allEmps.filter(
        (e) => e.status === 'approved' || entryUserIds.has(e.id)
      );

      const cachedAvatars = avatarCacheByShop[shopId] || {};
      const prevPhotoMap = new Map();
      (dailyAttendanceCache[cacheKey] || []).forEach((e) => {
        if (e.entry?.id) {
          prevPhotoMap.set(e.entry.id, {
            checkInPhoto: e.checkInPhoto,
            checkOutPhoto: e.checkOutPhoto
          });
        }
      });

      const branchDefaultStart = normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00');
      const branchDefaultEnd = normalizeTimeHHmm(selectedBranch?.default_work_end, '00:00');

      const combined = displayEmps.map((emp) => {
        const empEntries = timeEntries
          .filter((e) => e.user_id === emp.id)
          .sort(
            (a, b) =>
              new Date(b.created_at || b.clock_in || 0) -
              new Date(a.created_at || a.clock_in || 0)
          );
        const entry = empEntries.find((e) => e.clock_out) || empEntries[0];
        const approvedLeave = leaveEntries.find((l) => l.user_id === emp.id);
        const customSched = daySchedules.find((s) => s.employee_id === emp.id);

        const defaultStart = normalizeTimeHHmm(emp.shops?.default_work_start, branchDefaultStart);
        const defaultEnd = normalizeTimeHHmm(emp.shops?.default_work_end, branchDefaultEnd);
        let effectiveStart = normalizeTimeHHmm(emp.work_start, defaultStart);
        let effectiveEnd = normalizeTimeHHmm(emp.work_end, defaultEnd);
        const isFlexible = emp.is_flexible_shift === true;
        let shiftName = isFlexible ? 'ตามตารางกะ' : 'กะคงที่';
        let isOffToday = false;

        if (customSched) {
          if (customSched.is_off_day === true) {
            isOffToday = true;
            shiftName = customSched.shift_name || 'วันหยุดตามตารางกะ';
          } else {
            effectiveStart = normalizeTimeHHmm(customSched.start_time, effectiveStart);
            effectiveEnd = normalizeTimeHHmm(customSched.end_time, effectiveEnd);
            shiftName = customSched.shift_name || 'กะพิเศษ';
          }
        } else if (!isFlexible) {
          const cleanOffDay = normalizeOffDayName(
            emp.off_day || emp.shops?.default_off_day || selectedBranch?.default_off_day
          );
          if (cleanOffDay && cleanOffDay === targetThaiDay) {
            isOffToday = true;
            shiftName = 'วันหยุดประจำสัปดาห์';
          }
        }

        let attendanceStatus = 'absent';
        let checkInTime = null;
        let checkOutTime = null;
        let lateMinutes = 0;
        let leaveReason = null;

        if (entry) {
          checkInTime = entry.created_at || entry.clock_in;
          checkOutTime = entry.clock_out || null;

          if (checkInTime && effectiveStart && effectiveStart.includes(':')) {
            const diffMin = calculateLateMinutes(checkInTime, effectiveStart);
            if (diffMin > 0) {
              lateMinutes = diffMin;
              attendanceStatus = 'late';
            } else {
              attendanceStatus = 'present';
            }
          } else {
            attendanceStatus = entry.status === 'late' ? 'late' : 'present';
          }
        } else if (approvedLeave) {
          attendanceStatus = 'on_leave';
          leaveReason = approvedLeave.reason || approvedLeave.leave_type || 'ลาหยุด';
        } else if (isOffToday) {
          attendanceStatus = 'on_leave';
          leaveReason = shiftName;
        }

        const prevPhotos = entry?.id ? prevPhotoMap.get(entry.id) || {} : {};

        return {
          ...emp,
          avatar_url: cachedAvatars[emp.id] || '',
          entry,
          approvedLeave,
          leaveReason,
          isOffToday,
          shiftName,
          effectiveStart,
          effectiveEnd,
          attendanceStatus,
          checkInTime,
          checkOutTime,
          checkInPhoto: prevPhotos.checkInPhoto || null,
          checkOutPhoto: prevPhotos.checkOutPhoto || null,
          lateMinutes
        };
      });

      dailyAttendanceCache[cacheKey] = combined;
      setDailyEmployees(combined);
      setEmployeeOptions(approvedEmps);
      setLoading(false);

      fetchMediaBackground(shopId, startIso, endIso, timeEntries.length > 0, forceRefresh)
        .then(([avatarMap, photoMap]) => {
          if (reqId !== dailyReqIdRef.current) return;
          if (!avatarMap && !photoMap) return;

          setDailyEmployees((prev) => {
            const merged = prev.map((emp) => {
              const photos = photoMap && emp.entry ? photoMap[emp.entry.id] : null;
              return {
                ...emp,
                avatar_url: avatarMap ? avatarMap[emp.id] || '' : emp.avatar_url || '',
                checkInPhoto: photos ? photos.checkInPhoto : emp.checkInPhoto,
                checkOutPhoto: photos ? photos.checkOutPhoto : emp.checkOutPhoto
              };
            });
            dailyAttendanceCache[cacheKey] = merged;
            return merged;
          });
        })
        .catch(() => {});
    } catch (err) {
      console.error('Error fetching daily attendance:', err);
      if (reqId !== dailyReqIdRef.current) return;
      setLoadError(
        hasCache
          ? `อัปเดตข้อมูลล่าสุดไม่สำเร็จ (แสดงข้อมูลแคชเดิม): ${err.message}`
          : `โหลดข้อมูลการลงเวลารายวันไม่สำเร็จ: ${err.message}`
      );
      setLoading(false);
    }
  };

  // 2. ดึงประวัติการเข้า-ออกงานย้อนหลังทั้งเดือน
  const fetchMonthlyHistory = async (forceRefresh = false) => {
    const shopId = selectedBranch?.id;
    if (!shopId) return;

    const reqId = ++monthlyReqIdRef.current;
    const monthKey =
      typeof selectedMonth === 'string' && /^\d{4}-\d{2}$/.test(selectedMonth)
        ? selectedMonth
        : getLocalTodayStr().slice(0, 7);
    const cacheKey = `${shopId}_${monthKey}`;
    const hasCache = Boolean(monthlyHistoryCache[cacheKey]);

    if (!forceRefresh && hasCache) {
      setEmployeeOptions(monthlyHistoryCache[cacheKey].employees);
      setMonthlyRecords(monthlyHistoryCache[cacheKey].records);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadError('');
    setActiveShopId(shopId);

    try {
      const [y, m] = monthKey.split('-').map(Number);
      const startOfMonth = new Date(y, m - 1, 1, 0, 0, 0, 0);
      const endOfMonth = new Date(y, m, 0, 23, 59, 59, 999);
      const startIso = startOfMonth.toISOString();
      const endIso = endOfMonth.toISOString();
      const lastDay = new Date(y, m, 0).getDate();
      const monthStartStr = `${monthKey}-01`;
      const monthEndStr = `${monthKey}-${String(lastDay).padStart(2, '0')}`;

      const [empRes, schedRes, timeRes] = await Promise.all([
        supabase
          .from('users')
          .select(EMPLOYEE_SELECT_COLS)
          .eq('role', 'employee')
          .eq('shop_id', shopId),
        supabase
          .from('employee_schedules')
          .select('employee_id, work_date, start_time, end_time, shift_name, is_off_day')
          .eq('shop_id', shopId)
          .gte('work_date', monthStartStr)
          .lte('work_date', monthEndStr),
        fetchTimeEntriesLight(shopId, startIso, endIso, true)
      ]);

      if (reqId !== monthlyReqIdRef.current) return;
      if (empRes.error) throw empRes.error;
      if (schedRes.error) throw schedRes.error;
      if (timeRes.error) throw timeRes.error;

      const allEmps = empRes.data || [];
      const approvedEmps = allEmps.filter((e) => e.status === 'approved');
      setEmployeeOptions(approvedEmps);

      // จับคู่ชื่อและกะจากพนักงานทุกคนในร้าน (รวมคนที่พ้นสภาพไปแล้ว กันขึ้น "ไม่ระบุชื่อ")
      const empMap = {};
      allEmps.forEach((e) => {
        empMap[e.id] = e;
      });

      const schedMap = {};
      (schedRes.data || []).forEach((s) => {
        schedMap[`${s.employee_id}_${s.work_date}`] = s;
      });

      const cachedAvatars = avatarCacheByShop[shopId] || {};
      const prevPhotoMap = new Map(
        (monthlyHistoryCache[cacheKey]?.records || []).map((r) => [
          r.id,
          { checkInPhoto: r.checkInPhoto, checkOutPhoto: r.checkOutPhoto }
        ])
      );

      const branchDefaultStart = normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00');

      const mappedRecords = (timeRes.data || []).map((entry) => {
        const emp = empMap[entry.user_id] || {};
        const checkInTime = entry.created_at || entry.clock_in;
        const checkOutTime = entry.clock_out || null;
        const workDate = toLocalDateStr(checkInTime);
        const daySched = schedMap[`${entry.user_id}_${workDate}`];

        const fallbackStart = normalizeTimeHHmm(
          emp.work_start,
          normalizeTimeHHmm(emp.shops?.default_work_start, branchDefaultStart)
        );
        const effectiveStart =
          daySched && daySched.is_off_day !== true
            ? normalizeTimeHHmm(daySched.start_time, fallbackStart)
            : fallbackStart;

        const lateMinutes = calculateLateMinutes(checkInTime, effectiveStart);
        const { hours, isIncomplete } = calculateEntryHours(entry);
        const prevPhotos = prevPhotoMap.get(entry.id) || {};

        return {
          ...entry,
          empName: emp.name || 'ไม่ระบุชื่อ',
          empPosition: emp.position || 'พนักงาน',
          empAvatar: cachedAvatars[entry.user_id] || null,
          workDate,
          shiftStart: effectiveStart,
          checkInTime,
          checkOutTime,
          checkInPhoto: prevPhotos.checkInPhoto || null,
          checkOutPhoto: prevPhotos.checkOutPhoto || null,
          lateMinutes,
          hoursWorked: Number(hours.toFixed(2)),
          isIncomplete,
          attendanceStatus: lateMinutes > 0 ? 'late' : 'present'
        };
      });

      monthlyHistoryCache[cacheKey] = {
        employees: approvedEmps,
        records: mappedRecords
      };

      setMonthlyRecords(mappedRecords);
      setLoading(false);

      fetchMediaBackground(shopId, startIso, endIso, mappedRecords.length > 0, forceRefresh)
        .then(([avatarMap, photoMap]) => {
          if (reqId !== monthlyReqIdRef.current) return;
          if (!avatarMap && !photoMap) return;

          setMonthlyRecords((prev) => {
            const merged = prev.map((rec) => {
              const photos = photoMap ? photoMap[rec.id] : null;
              return {
                ...rec,
                empAvatar: avatarMap ? avatarMap[rec.user_id] || null : rec.empAvatar || null,
                checkInPhoto: photos ? photos.checkInPhoto : rec.checkInPhoto,
                checkOutPhoto: photos ? photos.checkOutPhoto : rec.checkOutPhoto
              };
            });
            if (monthlyHistoryCache[cacheKey]) {
              monthlyHistoryCache[cacheKey].records = merged;
            }
            return merged;
          });
        })
        .catch(() => {});
    } catch (err) {
      console.error('Error fetching monthly attendance history:', err);
      if (reqId !== monthlyReqIdRef.current) return;
      setLoadError(
        hasCache
          ? `อัปเดตประวัติล่าสุดไม่สำเร็จ (แสดงข้อมูลแคชเดิม): ${err.message}`
          : `โหลดประวัติการลงเวลาย้อนหลังไม่สำเร็จ: ${err.message}`
      );
      setLoading(false);
    }
  };

  // ดึงเวลากะจริงของพนักงานในวันที่ระบุ
  const resolveEmployeeShiftForDate = async (userId, dateStr) => {
    const shopId = selectedBranch?.id;
    const emp =
      employeeOptions.find((item) => item.id === userId) ||
      dailyEmployees.find((item) => item.id === userId);
    const branchStart = normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00');
    const branchEnd = normalizeTimeHHmm(selectedBranch?.default_work_end, '00:00');
    const fallbackStart = normalizeTimeHHmm(
      emp?.work_start,
      normalizeTimeHHmm(emp?.shops?.default_work_start, branchStart)
    );
    const fallbackEnd = normalizeTimeHHmm(
      emp?.work_end,
      normalizeTimeHHmm(emp?.shops?.default_work_end, branchEnd)
    );

    if (!shopId || !userId || !dateStr) {
      return {
        startTime: fallbackStart,
        endTime: fallbackEnd,
        shiftHint: `กะประจำ (${fallbackStart} - ${fallbackEnd} น.)`
      };
    }

    setActiveShopId(shopId);
    const { data: dateSched, error } = await supabase
      .from('employee_schedules')
      .select('start_time, end_time, shift_name, is_off_day')
      .eq('shop_id', shopId)
      .eq('employee_id', userId)
      .eq('work_date', dateStr)
      .maybeSingle();

    if (error) {
      return {
        startTime: fallbackStart,
        endTime: fallbackEnd,
        shiftHint: `กะประจำ (${fallbackStart} - ${fallbackEnd} น.) • โหลดตารางกะไม่สำเร็จ`
      };
    }

    if (dateSched) {
      if (dateSched.is_off_day === true) {
        return {
          startTime: fallbackStart,
          endTime: fallbackEnd,
          shiftHint: `หมายเหตุ: วันที่เลือกตรงกับ "${dateSched.shift_name || 'วันหยุดตามตารางกะ'}"`
        };
      }
      const sStart = normalizeTimeHHmm(dateSched.start_time, fallbackStart);
      const sEnd = normalizeTimeHHmm(dateSched.end_time, fallbackEnd);
      return {
        startTime: sStart,
        endTime: sEnd,
        shiftHint: `กะตามตาราง: ${dateSched.shift_name || 'กะงาน'} (${sStart} - ${sEnd} น.)`
      };
    }

    return {
      startTime: fallbackStart,
      endTime: fallbackEnd,
      shiftHint: `กะประจำ (${fallbackStart} - ${fallbackEnd} น.)`
    };
  };

  const handleShiftLookup = async (userId, dateStr, updateTimes = false) => {
    const reqId = ++shiftReqIdRef.current;
    const shiftInfo = await resolveEmployeeShiftForDate(userId, dateStr);
    if (reqId !== shiftReqIdRef.current) return;
    setEntryModal((prev) => ({
      ...prev,
      ...(updateTimes ? { checkInTime: shiftInfo.startTime, checkOutTime: shiftInfo.endTime } : {}),
      shiftHint: shiftInfo.shiftHint
    }));
  };

  const openCreateModal = async (presetEmp = null) => {
    const filteredEmp =
      viewMode === 'monthly' && selectedEmpFilter !== 'all'
        ? employeeOptions.find((e) => e.id === selectedEmpFilter)
        : null;
    const targetEmp = presetEmp || filteredEmp || employeeOptions[0] || null;
    const todayStr = getLocalTodayStr();
    const defaultDate =
      viewMode === 'daily'
        ? selectedDate
        : selectedMonth === todayStr.slice(0, 7)
          ? todayStr
          : `${selectedMonth}-01`;
    const branchStart = normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00');
    const branchEnd = normalizeTimeHHmm(selectedBranch?.default_work_end, '00:00');
    const initialStart = normalizeTimeHHmm(
      targetEmp?.effectiveStart || targetEmp?.work_start || targetEmp?.shops?.default_work_start,
      branchStart
    );
    const initialEnd = normalizeTimeHHmm(
      targetEmp?.effectiveEnd || targetEmp?.work_end || targetEmp?.shops?.default_work_end,
      branchEnd
    );

    setEntryModal({
      open: true,
      mode: 'create',
      entryId: null,
      userId: targetEmp?.id || '',
      empName: targetEmp?.name || '',
      originalWorkDate: defaultDate,
      workDate: defaultDate,
      checkInTime: initialStart,
      checkOutTime: initialEnd,
      shiftHint: '',
      status: 'on_time',
      adminNote: 'เจ้าของร้านลงเวลาให้ย้อนหลัง'
    });

    if (targetEmp?.id) {
      await handleShiftLookup(targetEmp.id, defaultDate, true);
    }
  };

  const openEditModal = async ({ entry, userId, empName, workDate, defaultStart }) => {
    const inIso = entry.created_at || entry.clock_in;
    const outIso = entry.clock_out;
    const targetDate = workDate || toLocalDateStr(inIso) || selectedDate;
    const branchStart = normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00');

    setEntryModal({
      open: true,
      mode: 'edit',
      entryId: entry.id,
      userId,
      empName,
      originalWorkDate: targetDate,
      workDate: targetDate,
      checkInTime: normalizeTimeHHmm(toInputTime(inIso), normalizeTimeHHmm(defaultStart, branchStart)),
      checkOutTime: outIso ? normalizeTimeHHmm(toInputTime(outIso), '') : '',
      shiftHint: '',
      status: entry.status === 'late' ? 'late' : 'on_time',
      adminNote: entry.admin_note || ''
    });

    await handleShiftLookup(userId, targetDate, false);
  };

  const invalidateCachesForDate = (...dateStrs) => {
    const shopId = selectedBranch?.id || 'default';
    dateStrs.forEach((d) => {
      if (d) {
        delete dailyAttendanceCache[`${shopId}_${d}`];
        delete monthlyHistoryCache[`${shopId}_${d.slice(0, 7)}`];
      }
    });
    delete dailyAttendanceCache[`${shopId}_${selectedDate}`];
    delete monthlyHistoryCache[`${shopId}_${selectedMonth}`];
  };

  const handleSaveEntry = async (e) => {
    e.preventDefault();
    if (isSavingEntry) return;

    const shopId = selectedBranch?.id;
    if (!shopId) {
      showToast('ไม่พบรหัสสาขา กรุณาเลือกสาขาใหม่', 'error');
      return;
    }
    if (!entryModal.userId || !entryModal.workDate || !entryModal.checkInTime) {
      showToast('กรุณาระบุพนักงาน วันที่ และเวลาเข้างานให้ครบถ้วน', 'error');
      return;
    }

    const cleanInTime = normalizeTimeHHmm(entryModal.checkInTime, '');
    const cleanOutTime = entryModal.checkOutTime
      ? normalizeTimeHHmm(entryModal.checkOutTime, '')
      : '';

    if (!cleanInTime) {
      showToast('รูปแบบเวลาเข้างานไม่ถูกต้อง', 'error');
      return;
    }

    setIsSavingEntry(true);
    setActiveShopId(shopId);
    try {
      const checkInIso = buildLocalDateTimeIso(entryModal.workDate, cleanInTime);
      const checkOutIso = cleanOutTime
        ? buildLocalDateTimeIso(entryModal.workDate, cleanOutTime, cleanInTime)
        : null;

      const shiftInfo = await resolveEmployeeShiftForDate(entryModal.userId, entryModal.workDate);
      const lateMins = calculateLateMinutes(checkInIso, shiftInfo.startTime);
      const computedStatus = lateMins > 0 ? 'late' : 'on_time';

      const basePayload = {
        created_at: checkInIso,
        clock_in: checkInIso,
        clock_out: checkOutIso,
        status: computedStatus
      };

      const auditPayload = {
        ...basePayload,
        edited_by_admin: true,
        admin_note: entryModal.adminNote.trim() || null,
        updated_at: new Date().toISOString()
      };

      const isMissingAuditCol = (msg) =>
        Boolean(
          msg &&
            (msg.includes('edited_by_admin') ||
              msg.includes('admin_note') ||
              msg.includes('updated_at'))
        );

      if (entryModal.mode === 'create') {
        const insertWithAudit = {
          ...auditPayload,
          user_id: entryModal.userId,
          shop_id: shopId,
          is_within_bounds: true
        };

        let { error } = await supabase.from('time_entries').insert([insertWithAudit]);
        if (error && isMissingAuditCol(error.message)) {
          const retry = await supabase.from('time_entries').insert([
            {
              ...basePayload,
              user_id: entryModal.userId,
              shop_id: shopId,
              is_within_bounds: true
            }
          ]);
          error = retry.error;
        }
        if (error) throw error;
        showToast('เพิ่มข้อมูลการลงเวลาย้อนหลังเรียบร้อย');
      } else {
        let { error } = await supabase
          .from('time_entries')
          .update(auditPayload)
          .eq('id', entryModal.entryId)
          .eq('shop_id', shopId);

        if (error && isMissingAuditCol(error.message)) {
          const retry = await supabase
            .from('time_entries')
            .update(basePayload)
            .eq('id', entryModal.entryId)
            .eq('shop_id', shopId);
          error = retry.error;
        }
        if (error) throw error;
        showToast('บันทึกการแก้ไขเวลาทำงานเรียบร้อย');
      }

      invalidateCachesForDate(entryModal.originalWorkDate, entryModal.workDate);
      setEntryModal((prev) => ({ ...prev, open: false }));
      if (viewMode === 'daily') {
        await fetchDailyAttendance(true);
      } else {
        await fetchMonthlyHistory(true);
      }
    } catch (err) {
      showToast('เกิดข้อผิดพลาดในการบันทึก: ' + err.message, 'error');
    } finally {
      setIsSavingEntry(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?.id || isDeletingEntry) return;
    const shopId = selectedBranch?.id;
    if (!shopId) return;

    setIsDeletingEntry(true);
    setActiveShopId(shopId);
    try {
      const { error } = await supabase
        .from('time_entries')
        .delete()
        .eq('id', deleteTarget.id)
        .eq('shop_id', shopId);

      if (error) throw error;

      invalidateCachesForDate(deleteTarget.workDate);
      setDeleteTarget(null);
      showToast('ลบรายการลงเวลาเรียบร้อยแล้ว');
      if (viewMode === 'daily') {
        await fetchDailyAttendance(true);
      } else {
        await fetchMonthlyHistory(true);
      }
    } catch (err) {
      showToast('ไม่สามารถลบข้อมูลได้: ' + err.message, 'error');
    } finally {
      setIsDeletingEntry(false);
    }
  };

  // รายชื่อพนักงานสำหรับตัวกรองประวัติรายเดือน (รวมพนักงานที่พ้นสภาพแต่ยังมีประวัติในเดือนนั้น)
  const monthlyEmpFilterOptions = useMemo(() => {
    const map = new Map();
    employeeOptions.forEach((e) => {
      map.set(e.id, { id: e.id, name: e.name });
    });
    monthlyRecords.forEach((r) => {
      if (r.user_id && !map.has(r.user_id)) {
        map.set(r.user_id, { id: r.user_id, name: r.empName || 'ไม่ระบุชื่อ' });
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'th')
    );
  }, [employeeOptions, monthlyRecords]);

  // กรองและนับตัวเลขแท็บแยกตามโหมด
  const dailyFiltered = useMemo(
    () => filterDailyEmployees(dailyEmployees, searchQuery, filterStatus),
    [dailyEmployees, searchQuery, filterStatus]
  );

  const monthlyFiltered = useMemo(
    () => filterMonthlyRecords(monthlyRecords, selectedEmpFilter, searchQuery, filterStatus),
    [monthlyRecords, selectedEmpFilter, searchQuery, filterStatus]
  );

  const visibleMonthlyRecords = monthlyFiltered.filteredRecords.slice(0, visibleCount);
  const remainingMonthlyCount = Math.max(0, monthlyFiltered.filteredRecords.length - visibleCount);
  const isTodaySelected = selectedDate === getLocalTodayStr();

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      {/* Toast Notification */}
      {toast.show && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs sm:text-sm font-bold flex items-center space-x-2 max-w-[calc(100%-2rem)] animate-in fade-in zoom-in duration-150 ${
            toast.type === 'success' ? 'bg-emerald-800 text-white' : 'bg-red-600 text-white'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0" />
          ) : (
            <AlertTriangle size={16} className="shrink-0" />
          )}
          <span className="truncate">{toast.message}</span>
        </div>
      )}

      {/* Modals */}
      <PhotoPreviewModal
        previewPhoto={previewPhoto}
        onClose={() => setPreviewPhoto(null)}
      />

      <AttendanceEntryModal
        entryModal={entryModal}
        setEntryModal={setEntryModal}
        employees={employeeOptions}
        isSavingEntry={isSavingEntry}
        onClose={() => setEntryModal((prev) => ({ ...prev, open: false }))}
        onSave={handleSaveEntry}
        onShiftLookup={handleShiftLookup}
      />

      <DeleteAttendanceModal
        deleteTarget={deleteTarget}
        isDeletingEntry={isDeletingEntry}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* ส่วนเนื้อหาหลัก */}
      <div className="flex-1 pb-28 w-full min-w-0">
        {/* Header สีเขียวทรงโค้ง */}
        <div className="bg-[#15803d] px-3.5 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md w-full">
          <div className="w-full max-w-7xl mx-auto space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-2 text-left min-w-0">
              <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onBack}
                  className="w-9 h-9 sm:w-10 sm:h-10 bg-white/15 hover:bg-white/25 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
                >
                  <ArrowLeft size={19} />
                </button>
                <div className="min-w-0 text-left flex-1">
                  <h1 className="font-extrabold text-sm sm:text-lg lg:text-xl leading-tight truncate text-white">
                    {viewMode === 'daily'
                      ? isTodaySelected
                        ? 'รายละเอียดการลงเวลาวันนี้'
                        : 'ประวัติการลงเวลารายวัน'
                      : 'ประวัติการลงเวลาย้อนหลัง'}
                  </h1>
                  <p className="text-[11px] sm:text-xs text-emerald-100 font-light truncate mt-0.5">
                    {viewMode === 'daily' ? formatThaiDate(selectedDate) : `เดือน ${selectedMonth}`} •{' '}
                    {selectedBranch?.shop_name || 'สาขาหลัก'}
                  </p>
                </div>
              </div>

              {/* ปุ่มเพิ่มลงเวลาย้อนหลัง (ย่อคำบนมือถือกันดันขอบขวา) */}
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="px-2.5 py-2 sm:px-4 sm:py-2.5 bg-white text-[#15803d] hover:bg-emerald-50 font-extrabold rounded-xl text-[11px] sm:text-xs shadow-sm flex items-center space-x-1 sm:space-x-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus size={14} className="shrink-0" />
                <span className="sm:hidden">ลงเวลา</span>
                <span className="hidden sm:inline">ลงเวลาย้อนหลัง</span>
              </button>
            </div>

            {/* สลับโหมด: รายวัน vs ประวัติรายเดือน */}
            <div className="grid grid-cols-2 gap-1 bg-[#0e5c2b]/80 p-1 rounded-2xl text-xs sm:text-sm font-bold">
              <button
                type="button"
                onClick={() => setViewMode('daily')}
                className={`py-2 px-3 rounded-xl transition cursor-pointer ${
                  viewMode === 'daily'
                    ? 'bg-white text-[#15803d] shadow-sm'
                    : 'text-emerald-100 hover:bg-white/10'
                }`}
              >
                รายวัน
              </button>
              <button
                type="button"
                onClick={() => setViewMode('monthly')}
                className={`py-2 px-3 rounded-xl transition cursor-pointer ${
                  viewMode === 'monthly'
                    ? 'bg-white text-[#15803d] shadow-sm'
                    : 'text-emerald-100 hover:bg-white/10'
                }`}
              >
                ประวัติรายเดือน
              </button>
            </div>

            {/* แถบเลือกวันที่ / เดือน / พนักงาน */}
            {viewMode === 'daily' ? (
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative flex-1 min-w-0 flex items-center justify-between gap-2 bg-[#0b4822] hover:bg-[#093d1c] px-3.5 py-2.5 rounded-xl text-white font-semibold border border-emerald-500/50 text-xs sm:text-sm cursor-pointer">
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                  />
                  <span className="truncate">วันที่: {formatThaiDate(selectedDate)}</span>
                  <Calendar size={15} className="text-emerald-200 shrink-0 pointer-events-none" />
                </div>

                {!isTodaySelected && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(getLocalTodayStr())}
                    className="px-3.5 py-2.5 bg-white text-[#15803d] font-bold rounded-xl text-xs sm:text-sm shadow-sm hover:bg-emerald-50 transition cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    วันนี้
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                <div className="relative min-w-0 flex items-center justify-between gap-2 bg-[#0b4822] hover:bg-[#093d1c] px-3.5 py-2.5 rounded-xl text-white font-semibold border border-emerald-500/50 text-xs sm:text-sm cursor-pointer">
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                  />
                  <span className="truncate">เดือน: {selectedMonth}</span>
                  <Calendar size={15} className="text-emerald-200 shrink-0 pointer-events-none" />
                </div>

                <div className="flex items-center bg-[#0b4822] px-3 py-2.5 rounded-xl border border-emerald-500/50 text-xs sm:text-sm min-w-0">
                  <Users size={15} className="text-emerald-200 mr-2 shrink-0" />
                  <select
                    value={selectedEmpFilter}
                    onChange={(e) => setSelectedEmpFilter(e.target.value)}
                    className="bg-transparent text-white font-semibold w-full min-w-0 truncate focus:outline-none cursor-pointer"
                  >
                    <option value="all" className="text-gray-800">
                      พนักงานทุกคน
                    </option>
                    {monthlyEmpFilterOptions.map((e) => (
                      <option key={e.id} value={e.id} className="text-gray-800">
                        {e.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* ช่องค้นหาชื่อพนักงาน */}
            <div className="relative">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-300 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อพนักงาน..."
                className="w-full pl-10 pr-9 py-2.5 bg-white/10 text-white placeholder-emerald-200/70 rounded-xl text-xs sm:text-sm focus:outline-none focus:bg-white/20 border border-white/10 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  title="ล้างคำค้นหา"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* คอนเทนเนอร์หลัก */}
        <div className="w-full max-w-7xl mx-auto p-3.5 sm:p-6 lg:p-8 space-y-4 min-w-0">
          {loadError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3">
              <div className="flex items-center space-x-2 min-w-0">
                <AlertTriangle size={16} className="shrink-0" />
                <span className="font-semibold break-words">{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  viewMode === 'daily' ? fetchDailyAttendance(true) : fetchMonthlyHistory(true)
                }
                className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center space-x-1 shrink-0 cursor-pointer transition"
              >
                <RefreshCw size={12} />
                <span>ลองใหม่</span>
              </button>
            </div>
          )}

          {viewMode === 'daily' ? (
            <DailyAttendanceTab
              loading={loading}
              filteredEmployees={dailyFiltered.filteredEmployees}
              counts={dailyFiltered.counts}
              filterStatus={filterStatus}
              setFilterStatus={setFilterStatus}
              selectedDate={selectedDate}
              isTodaySelected={isTodaySelected}
              onPreviewPhoto={setPreviewPhoto}
              onOpenEdit={openEditModal}
              onOpenCreate={openCreateModal}
              onSelectDelete={setDeleteTarget}
            />
          ) : (
            <MonthlyAttendanceTab
              loading={loading}
              filteredRecords={monthlyFiltered.filteredRecords}
              visibleRecords={visibleMonthlyRecords}
              remainingCount={remainingMonthlyCount}
              counts={monthlyFiltered.counts}
              filterStatus={filterStatus}
              setFilterStatus={setFilterStatus}
              onLoadMore={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              onPreviewPhoto={setPreviewPhoto}
              onOpenEdit={openEditModal}
              onSelectDelete={setDeleteTarget}
            />
          )}
        </div>
      </div>

      {/* BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-white/95 backdrop-blur-md rounded-[28px] shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('home') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer"
        >
          <Home size={20} className="text-[#15803d]" />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('employees') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Users size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">พนักงาน</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('payroll') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Calculator size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">เงินเดือน</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('settings') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Settings size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">ตั้งค่า</span>
        </button>
      </div>
    </div>
  );
}