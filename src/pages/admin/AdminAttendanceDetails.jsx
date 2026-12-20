import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, CheckCircle2, Clock,
  UserX, Search, Camera, X, Calendar, Users,
  Home, Calculator, Settings, AlertTriangle, ChevronDown, ArrowUp,
  Edit3, Trash2, Plus, RotateCcw, ShieldAlert, Check
} from 'lucide-react';
import {
  calculateLateMinutes,
  calculateEntryHours,
  toLocalDateStr
} from './payroll/payrollHelpers';

const PAGE_SIZE = 15;

// แคชข้อมูลชั่วคราวเพื่อให้สลับแท็บหรือเปลี่ยนวันที่กลับมาแสดงผลได้ทันที
const dailyAttendanceCache = {};
const monthlyHistoryCache = {};
const avatarCacheByShop = {};

export default function AdminAttendanceDetails({ selectedBranch, onBack, onTabChange }) {
  const getLocalTodayStr = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().split('T')[0];
  };

  // โหมดการดู: 'daily' (รายวัน - ค่าเริ่มต้นวันนี้) | 'monthly' (ประวัติย้อนหลังรายเดือน)
  const [viewMode, setViewMode] = useState('daily');
  const [selectedDate, setSelectedDate] = useState(getLocalTodayStr);
  const [selectedMonth, setSelectedMonth] = useState(() => getLocalTodayStr().slice(0, 7));
  const [selectedEmpFilter, setSelectedEmpFilter] = useState('all');

  const [employees, setEmployees] = useState([]);
  const [monthlyRecords, setMonthlyRecords] = useState([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // State สำหรับเปิดดูรูปถ่ายเช็คอิน / เช็คเอาท์ แบบขยายเต็มจอ
  const [previewPhoto, setPreviewPhoto] = useState(null);

  // Toast แจ้งเตือน
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  // Modal แก้ไข / เพิ่มการลงเวลา
  const [entryModal, setEntryModal] = useState({
    open: false,
    mode: 'edit', // 'edit' | 'create'
    entryId: null,
    userId: '',
    empName: '',
    workDate: '',
    checkInTime: '16:00',
    checkOutTime: '',
    shiftHint: '',
    status: 'on_time',
    adminNote: ''
  });
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  // Modal ยืนยันการลบรายการลงเวลา
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeletingEntry, setIsDeletingEntry] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message, type: 'success' }), 3200);
  };

  useEffect(() => {
    if (selectedBranch?.id) {
      setActiveShopId(selectedBranch.id);
    }
    setFilterStatus('all');
    setVisibleCount(PAGE_SIZE);
    if (viewMode === 'daily') {
      fetchDailyAttendance();
    } else {
      fetchMonthlyHistory();
    }
  }, [selectedBranch, viewMode, selectedDate, selectedMonth]);

  // รีเซ็ตจำนวนที่แสดงเมื่อเปลี่ยนตัวกรอง
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedEmpFilter, filterStatus, searchQuery]);

  // ดึงข้อมูล time_entries แบบไม่ดึงรูป Base64 ขนาดใหญ่ (พร้อม fallback กรณีไม่มีคอลัมน์เสริม)
  const fetchTimeEntriesLight = async (shopId, startIso, endIso, orderDesc = false) => {
    const buildQuery = (cols) => {
      let q = supabase
        .from('time_entries')
        .select(cols)
        .gte('created_at', startIso)
        .lte('created_at', endIso);
      if (shopId) q = q.eq('shop_id', shopId);
      if (orderDesc) q = q.order('created_at', { ascending: false });
      return q;
    };

    let res = await buildQuery('id, user_id, created_at, clock_in, clock_out, status, edited_by_admin, admin_note');
    if (res.error && (res.error.message?.includes('edited_by_admin') || res.error.message?.includes('admin_note'))) {
      res = await buildQuery('id, user_id, created_at, clock_in, clock_out, status');
    }
    return res;
  };

  // 1. ดึงข้อมูลแบบรายวัน (ยิง 4 ตารางพร้อมกันด้วย Promise.all และโหลดรูปเบื้องหลัง)
  const fetchDailyAttendance = async (forceRefresh = false) => {
    const shopId = selectedBranch?.id || 'default';
    const targetDateStr = selectedDate || getLocalTodayStr();
    const cacheKey = `${shopId}_${targetDateStr}`;

    if (!forceRefresh && dailyAttendanceCache[cacheKey]) {
      setEmployees(dailyAttendanceCache[cacheKey]);
      setLoading(false);
    } else {
      setLoading(true);
    }

    try {
      const [ty, tm, td] = targetDateStr.split('-').map(Number);
      const startOfDay = new Date(ty, tm - 1, td, 0, 0, 0, 0);
      const endOfDay = new Date(ty, tm - 1, td, 23, 59, 59, 999);
      const startIso = startOfDay.toISOString();
      const endIso = endOfDay.toISOString();

      const thaiDays = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
      const targetThaiDay = thaiDays[startOfDay.getDay()];

      let empQuery = supabase
        .from('users')
        .select('id, name, position, work_start, work_end, off_day, is_flexible_shift, status, shops(default_work_start, default_work_end, default_off_day)')
        .eq('role', 'employee')
        .eq('status', 'approved');
      if (selectedBranch?.id) empQuery = empQuery.eq('shop_id', selectedBranch.id);

      let schedQuery = supabase
        .from('employee_schedules')
        .select('employee_id, start_time, end_time, shift_name, is_off_day')
        .eq('work_date', targetDateStr);
      if (selectedBranch?.id) schedQuery = schedQuery.eq('shop_id', selectedBranch.id);

      let leaveQuery = supabase
        .from('leaves')
        .select('user_id, leave_type, reason')
        .eq('status', 'approved')
        .lte('start_date', endIso)
        .gte('end_date', startIso);
      if (selectedBranch?.id) leaveQuery = leaveQuery.eq('shop_id', selectedBranch.id);

      // จังหวะที่ 1: ดึงข้อมูลตัวหนังสือทั้งหมดพร้อมกันในรอบเดียว
      const [empRes, timeRes, schedRes, leaveRes] = await Promise.all([
        empQuery,
        fetchTimeEntriesLight(selectedBranch?.id, startIso, endIso, false),
        schedQuery,
        leaveQuery
      ]);

      if (empRes.error) throw empRes.error;
      if (timeRes.error) throw timeRes.error;

      const empList = empRes.data || [];
      const timeEntries = timeRes.data || [];
      const daySchedules = schedRes.data || [];
      const leaveEntries = leaveRes.data || [];

      const cachedAvatars = avatarCacheByShop[shopId] || {};
      const prevPhotoMap = new Map(
        (dailyAttendanceCache[cacheKey] || []).map((e) => [
          e.id,
          { checkInPhoto: e.checkInPhoto, checkOutPhoto: e.checkOutPhoto }
        ])
      );

      const combined = empList.map((emp) => {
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

        let effectiveStart = emp.work_start || emp.shops?.default_work_start || '16:00';
        let effectiveEnd = emp.work_end || emp.shops?.default_work_end || '00:00';
        let shiftName = emp.is_flexible_shift ? 'ตามตารางกะ' : 'กะคงที่';
        let isOffToday = false;

        if (customSched) {
          if (customSched.is_off_day) {
            isOffToday = true;
            shiftName = customSched.shift_name || 'วันหยุดตามตารางกะ';
          } else {
            effectiveStart = customSched.start_time || effectiveStart;
            effectiveEnd = customSched.end_time || effectiveEnd;
            shiftName = customSched.shift_name || 'กะพิเศษ';
          }
        } else if (!emp.is_flexible_shift) {
          const userOffDay = emp.off_day || emp.shops?.default_off_day || '';
          if (userOffDay && userOffDay !== 'ไม่มีวันหยุด' && userOffDay !== 'ตามตารางกะ' && userOffDay.includes(targetThaiDay)) {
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

        const prevPhotos = prevPhotoMap.get(emp.id) || {};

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
      setEmployees(combined);
      setLoading(false); // แสดงผลทันทีไม่ต้องรอรูปถ่าย!

      // จังหวะที่ 2: แอบดึงรูปโปรไฟล์ (ถ้ายังไม่แคช) และรูปถ่ายเข้า-ออกงานเบื้องหลัง
      const bgPromises = [];

      if (!avatarCacheByShop[shopId] && selectedBranch?.id) {
        bgPromises.push(
          supabase
            .from('users')
            .select('id, avatar_url')
            .eq('role', 'employee')
            .eq('shop_id', selectedBranch.id)
            .not('avatar_url', 'is', null)
            .then(({ data }) => {
              const map = {};
              (data || []).forEach((r) => {
                map[r.id] = r.avatar_url;
              });
              avatarCacheByShop[shopId] = map;
              return map;
            })
        );
      } else {
        bgPromises.push(Promise.resolve(avatarCacheByShop[shopId] || {}));
      }

      if (timeEntries.length > 0) {
        let photoQuery = supabase
          .from('time_entries')
          .select('id, check_in_photo, check_out_photo')
          .gte('created_at', startIso)
          .lte('created_at', endIso);
        if (selectedBranch?.id) photoQuery = photoQuery.eq('shop_id', selectedBranch.id);

        bgPromises.push(
          photoQuery.then(({ data }) => {
            const photoMap = {};
            (data || []).forEach((p) => {
              photoMap[p.id] = {
                checkInPhoto: p.check_in_photo || null,
                checkOutPhoto: p.check_out_photo || null
              };
            });
            return photoMap;
          })
        );
      } else {
        bgPromises.push(Promise.resolve({}));
      }

      Promise.all(bgPromises)
        .then(([avatarMap, photoMap]) => {
          setEmployees((prev) => {
            const merged = prev.map((emp) => {
              const photos = emp.entry ? photoMap[emp.entry.id] : null;
              return {
                ...emp,
                avatar_url: avatarMap[emp.id] || emp.avatar_url || '',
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
      setLoading(false);
    }
  };

  // 2. ดึงประวัติการเข้า-ออกงานย้อนหลังทั้งเดือน (ยิงพร้อมกัน + โหลดรูปเบื้องหลัง)
  const fetchMonthlyHistory = async (forceRefresh = false) => {
    const shopId = selectedBranch?.id || 'default';
    const monthKey = selectedMonth || getLocalTodayStr().slice(0, 7);
    const cacheKey = `${shopId}_${monthKey}`;

    if (!forceRefresh && monthlyHistoryCache[cacheKey]) {
      setEmployees(monthlyHistoryCache[cacheKey].employees);
      setMonthlyRecords(monthlyHistoryCache[cacheKey].records);
      setLoading(false);
    } else {
      setLoading(true);
    }

    try {
      const [y, m] = monthKey.split('-').map(Number);
      const startOfMonth = new Date(y, m - 1, 1, 0, 0, 0, 0);
      const endOfMonth = new Date(y, m, 0, 23, 59, 59, 999);
      const startIso = startOfMonth.toISOString();
      const endIso = endOfMonth.toISOString();

      let empQuery = supabase
        .from('users')
        .select('id, name, position, work_start, status, shops(default_work_start)')
        .eq('role', 'employee')
        .eq('status', 'approved');
      if (selectedBranch?.id) empQuery = empQuery.eq('shop_id', selectedBranch.id);

      let schedQuery = supabase
        .from('employee_schedules')
        .select('employee_id, work_date, start_time, end_time, shift_name')
        .gte('work_date', toLocalDateStr(startIso))
        .lte('work_date', toLocalDateStr(endIso));
      if (selectedBranch?.id) schedQuery = schedQuery.eq('shop_id', selectedBranch.id);

      // จังหวะที่ 1: ยิง 3 ตารางพร้อมกัน
      const [empRes, schedRes, timeRes] = await Promise.all([
        empQuery,
        schedQuery,
        fetchTimeEntriesLight(selectedBranch?.id, startIso, endIso, true)
      ]);

      if (timeRes.error) throw timeRes.error;

      const empList = empRes.data || [];
      setEmployees(empList);

      const empMap = {};
      empList.forEach((e) => {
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

      const mappedRecords = (timeRes.data || []).map((entry) => {
        const emp = empMap[entry.user_id] || {};
        const checkInTime = entry.created_at || entry.clock_in;
        const checkOutTime = entry.clock_out || null;
        const workDate = toLocalDateStr(checkInTime);
        const daySched = schedMap[`${entry.user_id}_${workDate}`];

        const effectiveStart =
          daySched?.start_time || emp.work_start || emp.shops?.default_work_start || '16:00';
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
        employees: empList,
        records: mappedRecords
      };

      setMonthlyRecords(mappedRecords);
      setLoading(false); // แสดงประวัติทันทีไม่ต้องรอรูป!

      // จังหวะที่ 2: แอบดึงรูปโปรไฟล์และรูปถ่ายเช็กอินของเดือนนี้เบื้องหลัง
      const bgPromises = [];

      if (!avatarCacheByShop[shopId] && selectedBranch?.id) {
        bgPromises.push(
          supabase
            .from('users')
            .select('id, avatar_url')
            .eq('role', 'employee')
            .eq('shop_id', selectedBranch.id)
            .not('avatar_url', 'is', null)
            .then(({ data }) => {
              const map = {};
              (data || []).forEach((r) => {
                map[r.id] = r.avatar_url;
              });
              avatarCacheByShop[shopId] = map;
              return map;
            })
        );
      } else {
        bgPromises.push(Promise.resolve(avatarCacheByShop[shopId] || {}));
      }

      if (mappedRecords.length > 0) {
        let photoQuery = supabase
          .from('time_entries')
          .select('id, check_in_photo, check_out_photo')
          .gte('created_at', startIso)
          .lte('created_at', endIso);
        if (selectedBranch?.id) photoQuery = photoQuery.eq('shop_id', selectedBranch.id);

        bgPromises.push(
          photoQuery.then(({ data }) => {
            const photoMap = {};
            (data || []).forEach((p) => {
              photoMap[p.id] = {
                checkInPhoto: p.check_in_photo || null,
                checkOutPhoto: p.check_out_photo || null
              };
            });
            return photoMap;
          })
        );
      } else {
        bgPromises.push(Promise.resolve({}));
      }

      Promise.all(bgPromises)
        .then(([avatarMap, photoMap]) => {
          setMonthlyRecords((prev) => {
            const merged = prev.map((rec) => {
              const photos = photoMap[rec.id];
              return {
                ...rec,
                empAvatar: avatarMap[rec.user_id] || rec.empAvatar || null,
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
      setLoading(false);
    }
  };

  // แปลง ISO String เป็น HH:mm สำหรับ input[type="time"]
  const toInputTime = (isoStr) => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // สร้าง ISO Timestamp จากวันที่ + เวลา HH:mm (รองรับกะข้ามเที่ยงคืน)
  const buildLocalDateTimeIso = (dateStr, timeStr, baseInTimeStr = null) => {
    if (!dateStr || !timeStr) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = timeStr.split(':').map(Number);
    const dt = new Date(y, m - 1, d, hh, mm, 0, 0);

    if (baseInTimeStr) {
      const [inH, inM] = baseInTimeStr.split(':').map(Number);
      if (hh * 60 + mm < inH * 60 + inM) {
        dt.setDate(dt.getDate() + 1);
      }
    }
    return dt.toISOString();
  };

  // ดึงเวลากะจริงของพนักงานในวันที่ระบุ (เช็ก employee_schedules ก่อน แล้วค่อย fallback ไปกะประจำ)
  const resolveEmployeeShiftForDate = async (userId, dateStr) => {
    const shopId = selectedBranch?.id;
    const emp = employees.find((item) => item.id === userId);
    const fallbackStart = emp?.work_start || emp?.shops?.default_work_start || '16:00';
    const fallbackEnd = emp?.work_end || emp?.shops?.default_work_end || '00:00';

    if (!shopId || !userId || !dateStr) {
      return {
        startTime: fallbackStart,
        endTime: fallbackEnd,
        shiftHint: `กะประจำ (${fallbackStart} - ${fallbackEnd} น.)`
      };
    }

    const { data: dateSched } = await supabase
      .from('employee_schedules')
      .select('start_time, end_time, shift_name, is_off_day')
      .eq('shop_id', shopId)
      .eq('employee_id', userId)
      .eq('work_date', dateStr)
      .maybeSingle();

    if (dateSched) {
      if (dateSched.is_off_day) {
        return {
          startTime: fallbackStart,
          endTime: fallbackEnd,
          shiftHint: `หมายเหตุ: วันที่เลือกตรงกับ "${dateSched.shift_name || 'วันหยุดตามตารางกะ'}"`
        };
      }
      const sStart = dateSched.start_time || fallbackStart;
      const sEnd = dateSched.end_time || fallbackEnd;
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

  // เปิด Modal เพิ่มการลงเวลาย้อนหลัง
  const openCreateModal = async (presetEmp = null) => {
    const targetEmp = presetEmp || employees[0] || null;
    const defaultDate = viewMode === 'daily' ? selectedDate : `${selectedMonth}-01`;
    const initialStart = targetEmp?.effectiveStart || targetEmp?.work_start || '16:00';
    const initialEnd = targetEmp?.effectiveEnd || targetEmp?.work_end || '00:00';

    setEntryModal({
      open: true,
      mode: 'create',
      entryId: null,
      userId: targetEmp?.id || '',
      empName: targetEmp?.name || '',
      workDate: defaultDate,
      checkInTime: initialStart,
      checkOutTime: initialEnd,
      shiftHint: '',
      status: 'on_time',
      adminNote: 'เจ้าของร้านลงเวลาให้ย้อนหลัง'
    });

    if (targetEmp?.id) {
      const shiftInfo = await resolveEmployeeShiftForDate(targetEmp.id, defaultDate);
      setEntryModal((prev) => ({
        ...prev,
        checkInTime: shiftInfo.startTime,
        checkOutTime: shiftInfo.endTime,
        shiftHint: shiftInfo.shiftHint
      }));
    }
  };

  // เปิด Modal แก้ไขการลงเวลา
  const openEditModal = async ({ entry, userId, empName, workDate, defaultStart }) => {
    const inIso = entry.created_at || entry.clock_in;
    const outIso = entry.clock_out;
    const targetDate = workDate || toLocalDateStr(inIso) || selectedDate;

    setEntryModal({
      open: true,
      mode: 'edit',
      entryId: entry.id,
      userId,
      empName,
      workDate: targetDate,
      checkInTime: toInputTime(inIso) || defaultStart || '16:00',
      checkOutTime: toInputTime(outIso) || '',
      shiftHint: '',
      status: entry.status === 'late' ? 'late' : 'on_time',
      adminNote: entry.admin_note || ''
    });

    const shiftInfo = await resolveEmployeeShiftForDate(userId, targetDate);
    setEntryModal((prev) => ({
      ...prev,
      shiftHint: shiftInfo.shiftHint
    }));
  };

  // ล้างแคชที่เกี่ยวข้องหลังมีการเพิ่ม/แก้ไข/ลบข้อมูล
  const invalidateCachesForDate = (dateStr) => {
    const shopId = selectedBranch?.id || 'default';
    if (dateStr) {
      delete dailyAttendanceCache[`${shopId}_${dateStr}`];
      delete monthlyHistoryCache[`${shopId}_${dateStr.slice(0, 7)}`];
    }
    delete dailyAttendanceCache[`${shopId}_${selectedDate}`];
    delete monthlyHistoryCache[`${shopId}_${selectedMonth}`];
  };

  // บันทึกการแก้ไข หรือ เพิ่มการลงเวลาย้อนหลัง
  const handleSaveEntry = async (e) => {
    e.preventDefault();
    const shopId = selectedBranch?.id;
    if (!shopId) {
      showToast('ไม่พบรหัสสาขา กรุณาเลือกสาขาใหม่', 'error');
      return;
    }
    if (!entryModal.userId || !entryModal.workDate || !entryModal.checkInTime) {
      showToast('กรุณาระบุพนักงาน วันที่ และเวลาเข้างานให้ครบถ้วน', 'error');
      return;
    }

    setIsSavingEntry(true);
    try {
      const checkInIso = buildLocalDateTimeIso(entryModal.workDate, entryModal.checkInTime);
      const checkOutIso = entryModal.checkOutTime
        ? buildLocalDateTimeIso(entryModal.workDate, entryModal.checkOutTime, entryModal.checkInTime)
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

      if (entryModal.mode === 'create') {
        const insertWithAudit = {
          ...auditPayload,
          user_id: entryModal.userId,
          shop_id: shopId,
          is_within_bounds: true
        };

        let { error } = await supabase.from('time_entries').insert([insertWithAudit]);
        if (error && (error.message?.includes('edited_by_admin') || error.message?.includes('admin_note'))) {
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

        if (error && (error.message?.includes('edited_by_admin') || error.message?.includes('admin_note'))) {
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

      invalidateCachesForDate(entryModal.workDate);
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

  // ลบรายการลงเวลา (ล็อก shop_id เสมอ)
  const handleConfirmDelete = async () => {
    if (!deleteTarget?.id) return;
    const shopId = selectedBranch?.id;
    if (!shopId) return;

    setIsDeletingEntry(true);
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

  // ตัวกรองสำหรับโหมดรายวัน
  const presentCount = employees.filter((e) => e.attendanceStatus === 'present').length;
  const lateCount = employees.filter((e) => e.attendanceStatus === 'late').length;
  const leaveCount = employees.filter((e) => e.attendanceStatus === 'on_leave').length;
  const absentCount = employees.filter((e) => e.attendanceStatus === 'absent').length;

  const filteredEmployees = employees.filter((emp) => {
    if (searchQuery && !emp.name.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false;
    }
    if (filterStatus === 'present') return emp.attendanceStatus === 'present';
    if (filterStatus === 'late') return emp.attendanceStatus === 'late';
    if (filterStatus === 'on_leave') return emp.attendanceStatus === 'on_leave';
    if (filterStatus === 'absent') return emp.attendanceStatus === 'absent';
    return true;
  });

  // ตัวกรองสำหรับโหมดประวัติรายเดือน + จำกัดจำนวนแสดงทีละ PAGE_SIZE
  const filteredMonthlyRecords = monthlyRecords.filter((rec) => {
    if (selectedEmpFilter !== 'all' && rec.user_id !== selectedEmpFilter) return false;
    if (searchQuery && !rec.empName.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (filterStatus === 'present') return rec.attendanceStatus === 'present';
    if (filterStatus === 'late') return rec.attendanceStatus === 'late';
    return true;
  });

  const visibleMonthlyRecords = filteredMonthlyRecords.slice(0, visibleCount);
  const remainingMonthlyCount = Math.max(0, filteredMonthlyRecords.length - visibleCount);

  // จัดกลุ่มรายการรายเดือนตามวันที่
  const groupedMonthlyByDate = visibleMonthlyRecords.reduce((acc, rec) => {
    const key = rec.workDate || 'unknown';
    if (!acc[key]) acc[key] = [];
    acc[key].push(rec);
    return acc;
  }, {});

  const formatTime = (isoStr) => {
    if (!isoStr) return '--:--';
    const d = new Date(isoStr);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const formatThaiDate = (dateStr) => {
    if (!dateStr) return '-';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('th-TH', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: '2-digit'
    });
  };

  const isTodaySelected = selectedDate === getLocalTodayStr();

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      {/* Toast Notification */}
      {toast.show && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs sm:text-sm font-bold flex items-center space-x-2 animate-in fade-in zoom-in duration-150 ${
            toast.type === 'success'
              ? 'bg-emerald-800 text-white'
              : 'bg-red-600 text-white'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* MODAL ขยายดูรูปถ่ายเช็คอิน / เช็คเอาท์ */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl overflow-hidden max-w-md w-full shadow-2xl border border-gray-200 text-left"
          >
            <div className="bg-[#15803d] text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base">{previewPhoto.title}</h3>
                <p className="text-[11px] text-emerald-100">{previewPhoto.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="w-8 h-8 bg-white/15 hover:bg-white/25 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-black flex items-center justify-center max-h-[70vh] overflow-hidden">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.title}
                className="w-full h-auto max-h-[70vh] object-contain"
              />
            </div>

            <div className="p-3.5 bg-white text-center">
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-2xl text-xs sm:text-sm cursor-pointer"
              >
                ปิดรูปภาพ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL แก้ไข / เพิ่มเวลาเข้า-ออกงานโดยเจ้าของร้าน */}
      {entryModal.open && (
        <div
          onClick={() => !isSavingEntry && setEntryModal((prev) => ({ ...prev, open: false }))}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-t-[32px] sm:rounded-[32px] p-5 sm:p-6 shadow-2xl space-y-4 text-xs sm:text-sm max-h-[92vh] overflow-y-auto text-left"
          >
            <div className="flex justify-between items-center border-b pb-3">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center">
                  {entryModal.mode === 'create' ? <Plus size={18} /> : <Edit3 size={18} />}
                </div>
                <div>
                  <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">
                    {entryModal.mode === 'create' ? 'เพิ่มการลงเวลาย้อนหลัง' : 'แก้ไขเวลาเข้า–ออกงาน'}
                  </h3>
                  {entryModal.mode === 'edit' && (
                    <p className="text-[11px] text-emerald-700 font-semibold">
                      พนักงาน: {entryModal.empName}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingEntry}
                onClick={() => setEntryModal((prev) => ({ ...prev, open: false }))}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="space-y-3.5">
              {/* เลือกพนักงาน (กรณีสร้างใหม่) */}
              {entryModal.mode === 'create' && (
                <div>
                  <label className="font-bold text-gray-700 block mb-1">เลือกพนักงาน</label>
                  <select
                    value={entryModal.userId}
                    onChange={async (e) => {
                      const newUserId = e.target.value;
                      const emp = employees.find((item) => item.id === newUserId);
                      setEntryModal((prev) => ({
                        ...prev,
                        userId: newUserId,
                        empName: emp?.name || ''
                      }));
                      if (newUserId && entryModal.workDate) {
                        const shiftInfo = await resolveEmployeeShiftForDate(newUserId, entryModal.workDate);
                        setEntryModal((prev) => ({
                          ...prev,
                          checkInTime: shiftInfo.startTime,
                          checkOutTime: shiftInfo.endTime,
                          shiftHint: shiftInfo.shiftHint
                        }));
                      }
                    }}
                    className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-semibold cursor-pointer"
                    required
                  >
                    <option value="">-- เลือกพนักงาน --</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.position || 'พนักงาน'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* วันที่ทำงาน */}
              <div>
                <label className="font-bold text-gray-700 block mb-1">วันที่ทำงาน</label>
                <input
                  type="date"
                  value={entryModal.workDate}
                  onChange={async (e) => {
                    const newDate = e.target.value;
                    setEntryModal((prev) => ({ ...prev, workDate: newDate }));
                    if (newDate && entryModal.userId) {
                      const shiftInfo = await resolveEmployeeShiftForDate(entryModal.userId, newDate);
                      setEntryModal((prev) => ({
                        ...prev,
                        ...(prev.mode === 'create'
                          ? { checkInTime: shiftInfo.startTime, checkOutTime: shiftInfo.endTime }
                          : {}),
                        shiftHint: shiftInfo.shiftHint
                      }));
                    }
                  }}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono font-bold"
                  required
                />
                {entryModal.shiftHint && (
                  <p className="text-[11px] font-semibold text-emerald-700 mt-1 px-1">
                    {entryModal.shiftHint}
                  </p>
                )}
              </div>

              {/* เวลาเข้างาน และ เวลาออกงาน */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-gray-700 block mb-1">เวลาเข้างาน</label>
                  <input
                    type="time"
                    value={entryModal.checkInTime}
                    onChange={(e) => setEntryModal((prev) => ({ ...prev, checkInTime: e.target.value }))}
                    className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono font-bold text-center"
                    required
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-gray-700">เวลาออกงาน</label>
                    {entryModal.checkOutTime && (
                      <button
                        type="button"
                        onClick={() => setEntryModal((prev) => ({ ...prev, checkOutTime: '' }))}
                        className="text-[10px] font-bold text-amber-700 hover:text-amber-900 flex items-center space-x-0.5 cursor-pointer"
                        title="ล้างเวลาออกงานเพื่อให้พนักงานกดออกเอง"
                      >
                        <RotateCcw size={11} />
                        <span>รีเซ็ตเวลาออก</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="time"
                    value={entryModal.checkOutTime}
                    onChange={(e) => setEntryModal((prev) => ({ ...prev, checkOutTime: e.target.value }))}
                    className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono font-bold text-center"
                  />
                </div>
              </div>

              <p className="text-[11px] text-gray-400 bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                • หากเวลาออกงานน้อยกว่าเวลาเข้างาน (เช่น เข้า 16:00 ออก 00:30) ระบบจะนับเป็นวันถัดไปอัตโนมัติ และคำนวณนาทีมาสายใหม่ตามตารางกะของวันนั้น
              </p>

              {/* หมายเหตุการแก้ไข */}
              <div>
                <label className="font-bold text-gray-700 block mb-1">หมายเหตุการแก้ไข (ถ้ามี)</label>
                <input
                  type="text"
                  placeholder="เช่น พนักงานลืมกดออกงานตอนปิดร้าน"
                  value={entryModal.adminNote}
                  onChange={(e) => setEntryModal((prev) => ({ ...prev, adminNote: e.target.value }))}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isSavingEntry}
                  onClick={() => setEntryModal((prev) => ({ ...prev, open: false }))}
                  className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSavingEntry}
                  className="flex-1 py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition flex items-center justify-center space-x-1.5 cursor-pointer disabled:bg-gray-400"
                >
                  <Check size={16} />
                  <span>{isSavingEntry ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL ยืนยันการลบรายการลงเวลา */}
      {deleteTarget && (
        <div
          onClick={() => !isDeletingEntry && setDeleteTarget(null)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center"
          >
            <div className="w-12 h-12 bg-red-100 text-red-600 rounded-2xl flex items-center justify-center mx-auto">
              <ShieldAlert size={24} />
            </div>
            <div>
              <h3 className="font-extrabold text-gray-800 text-base">ยืนยันลบรายการลงเวลา?</h3>
              <p className="text-xs text-gray-500 mt-1">
                พนักงาน: <span className="font-bold text-gray-800">{deleteTarget.empName}</span>
                <br />
                วันที่ {formatThaiDate(deleteTarget.workDate)} (เข้า {formatTime(deleteTarget.checkInTime)} น.)
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isDeletingEntry}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl text-xs cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingEntry}
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-2xl text-xs shadow-sm cursor-pointer disabled:bg-gray-400"
              >
                {isDeletingEntry ? 'กำลังลบ...' : 'ลบรายการนี้'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ส่วนเนื้อหาหลัก */}
      <div className="flex-1 pb-24 w-full">
        {/* Header สีเขียวทรงโค้ง เต็มจอ 100% */}
        <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md w-full">
          <div className="w-full max-w-7xl mx-auto space-y-3">
            <div className="flex items-center justify-between gap-2 text-left">
              <div className="flex items-center space-x-3 min-w-0">
                <button
                  onClick={onBack}
                  className="w-9 h-9 sm:w-10 sm:h-10 bg-white/15 hover:bg-white/25 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
                >
                  <ArrowLeft size={19} />
                </button>
                <div className="min-w-0 text-left">
                  <h1 className="font-extrabold text-sm sm:text-lg lg:text-xl leading-tight truncate text-white text-left">
                    {viewMode === 'daily'
                      ? isTodaySelected
                        ? 'รายละเอียดการลงเวลาวันนี้'
                        : 'ประวัติการลงเวลารายวัน'
                      : 'ประวัติการลงเวลาย้อนหลัง'}
                  </h1>
                  <p className="text-xs text-emerald-100 font-light truncate text-left mt-0.5">
                    {viewMode === 'daily' ? formatThaiDate(selectedDate) : `เดือน ${selectedMonth}`} •{' '}
                    {selectedBranch?.shop_name || 'สาขาหลัก'}
                  </p>
                </div>
              </div>

              {/* ปุ่มเพิ่มลงเวลาย้อนหลังโดยแอดมิน */}
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="px-3 py-2 sm:px-4 sm:py-2.5 bg-white text-[#15803d] hover:bg-emerald-50 font-extrabold rounded-xl text-xs shadow-sm flex items-center space-x-1.5 transition cursor-pointer shrink-0"
              >
                <Plus size={15} />
                <span>ลงเวลาย้อนหลัง</span>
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
              <div className="flex items-center gap-2">
                <div className="relative flex-1 flex items-center justify-between bg-[#0b4822] hover:bg-[#093d1c] px-3.5 py-2.5 rounded-xl text-white font-semibold border border-emerald-500/50 text-xs sm:text-sm cursor-pointer">
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                  />
                  <span>วันที่: {formatThaiDate(selectedDate)}</span>
                  <Calendar size={15} className="text-emerald-200 shrink-0 pointer-events-none" />
                </div>

                {!isTodaySelected && (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(getLocalTodayStr())}
                    className="px-3.5 py-2.5 bg-white text-[#15803d] font-bold rounded-xl text-xs sm:text-sm shadow-sm hover:bg-emerald-50 transition cursor-pointer shrink-0"
                  >
                    วันนี้
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="relative flex items-center justify-between bg-[#0b4822] hover:bg-[#093d1c] px-3.5 py-2.5 rounded-xl text-white font-semibold border border-emerald-500/50 text-xs sm:text-sm cursor-pointer">
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                  />
                  <span>เดือน: {selectedMonth}</span>
                  <Calendar size={15} className="text-emerald-200 shrink-0 pointer-events-none" />
                </div>

                <div className="flex items-center bg-[#0b4822] px-3 py-2.5 rounded-xl border border-emerald-500/50 text-xs sm:text-sm">
                  <Users size={15} className="text-emerald-200 mr-2 shrink-0" />
                  <select
                    value={selectedEmpFilter}
                    onChange={(e) => setSelectedEmpFilter(e.target.value)}
                    className="bg-transparent text-white font-semibold w-full focus:outline-none cursor-pointer"
                  >
                    <option value="all" className="text-gray-800">พนักงานทุกคน</option>
                    {employees.map((e) => (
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
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-300 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อพนักงาน..."
                className="w-full pl-10 pr-4 py-2.5 bg-white/10 text-white placeholder-emerald-200/70 rounded-xl text-xs sm:text-sm focus:outline-none focus:bg-white/20 border border-white/10 transition"
              />
            </div>
          </div>
        </div>

        {/* คอนเทนเนอร์หลักเต็มพื้นที่ Responsive */}
        <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4">
          {viewMode === 'daily' ? (
            <>
              {/* Filter Bar 5 หมวด (โหมดรายวัน) */}
              <div className="grid grid-cols-5 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm text-center">
                <button
                  onClick={() => setFilterStatus('all')}
                  className={`py-2.5 px-1 rounded-xl text-[10px] sm:text-xs lg:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'all'
                      ? 'bg-emerald-50 text-[#15803d] border border-emerald-200/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  ทั้งหมด ({employees.length})
                </button>

                <button
                  onClick={() => setFilterStatus('present')}
                  className={`py-2.5 px-1 rounded-xl text-[10px] sm:text-xs lg:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'present'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  ปกติ ({presentCount})
                </button>

                <button
                  onClick={() => setFilterStatus('late')}
                  className={`py-2.5 px-1 rounded-xl text-[10px] sm:text-xs lg:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'late'
                      ? 'bg-orange-100 text-orange-800 border border-orange-300/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  สาย ({lateCount})
                </button>

                <button
                  onClick={() => setFilterStatus('on_leave')}
                  className={`py-2.5 px-1 rounded-xl text-[10px] sm:text-xs lg:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'on_leave'
                      ? 'bg-purple-100 text-purple-800 border border-purple-300/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  ลา/หยุด ({leaveCount})
                </button>

                <button
                  onClick={() => setFilterStatus('absent')}
                  className={`py-2.5 px-1 rounded-xl text-[10px] sm:text-xs lg:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'absent'
                      ? 'bg-gray-200 text-gray-700 border border-gray-300/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  ยังไม่เข้า ({absentCount})
                </button>
              </div>

              {/* รายชื่อพนักงานและการลงเวลา (โหมดรายวัน: 1 คอลัมน์บนมือถือ / 2 คอลัมน์บนจอคอม) */}
              <div className="pt-1">
                {loading ? (
                  <div className="text-center py-12 text-xs sm:text-sm text-gray-400">กำลังโหลดข้อมูลการลงเวลา...</div>
                ) : filteredEmployees.length === 0 ? (
                  <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
                    ไม่พบข้อมูลตามเงื่อนไขที่เลือก
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                    {filteredEmployees.map((emp) => (
                      <div
                        key={emp.id}
                        className="bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-gray-100 flex flex-col justify-between space-y-3 relative overflow-hidden text-left"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-center space-x-3.5 min-w-0">
                            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-gray-100 text-gray-400 rounded-full flex items-center justify-center font-bold text-base sm:text-lg border overflow-hidden shrink-0">
                              {emp.avatar_url ? (
                                <img src={emp.avatar_url} alt={emp.name} className="w-full h-full object-cover" />
                              ) : (
                                <span>{emp.name ? emp.name.charAt(0) : 'U'}</span>
                              )}
                            </div>

                            <div className="min-w-0 text-left">
                              <div className="flex items-center space-x-1.5">
                                <h3 className="font-bold text-gray-800 text-sm sm:text-base truncate">{emp.name}</h3>
                                {emp.entry?.edited_by_admin && (
                                  <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-md text-[9px] font-bold shrink-0">
                                    แก้ไขโดยแอดมิน
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] sm:text-xs text-gray-400 truncate">
                                {emp.position || 'พนักงาน'} •{' '}
                                {emp.isOffToday ? emp.shiftName : `${emp.shiftName} (${emp.effectiveStart} - ${emp.effectiveEnd} น.)`}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center space-x-1.5 shrink-0">
                            {emp.attendanceStatus === 'present' && (
                              <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 font-bold text-[10px] sm:text-xs rounded-xl border border-emerald-200/70 flex items-center space-x-1">
                                <CheckCircle2 size={13} />
                                <span>ตรงเวลา</span>
                              </span>
                            )}
                            {emp.attendanceStatus === 'late' && (
                              <span className="px-2.5 py-1 bg-orange-50 text-orange-700 font-bold text-[10px] sm:text-xs rounded-xl border border-orange-200/70 flex items-center space-x-1">
                                <Clock size={13} />
                                <span>สาย {emp.lateMinutes} นาที</span>
                              </span>
                            )}
                            {emp.attendanceStatus === 'absent' && (
                              <span className="px-2.5 py-1 bg-gray-100 text-gray-500 font-bold text-[10px] sm:text-xs rounded-xl border border-gray-200 flex items-center space-x-1">
                                <UserX size={13} />
                                <span>{isTodaySelected ? 'ยังไม่ลงเวลา' : 'ขาดงาน'}</span>
                              </span>
                            )}

                            {/* ปุ่มจัดการโดยเจ้าของร้าน: แก้ไข / ลบ หรือ เพิ่มลงเวลา */}
                            {emp.entry ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openEditModal({
                                      entry: emp.entry,
                                      userId: emp.id,
                                      empName: emp.name,
                                      workDate: selectedDate,
                                      defaultStart: emp.effectiveStart
                                    })
                                  }
                                  title="แก้ไขเวลาเข้า-ออกงาน"
                                  className="w-8 h-8 bg-gray-100 hover:bg-emerald-100 text-gray-600 hover:text-[#15803d] rounded-xl flex items-center justify-center transition cursor-pointer"
                                >
                                  <Edit3 size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      id: emp.entry.id,
                                      empName: emp.name,
                                      workDate: selectedDate,
                                      checkInTime: emp.checkInTime
                                    })
                                  }
                                  title="ลบรายการลงเวลา"
                                  className="w-8 h-8 bg-gray-100 hover:bg-red-100 text-gray-600 hover:text-red-600 rounded-xl flex items-center justify-center transition cursor-pointer"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </>
                            ) : (
                              emp.attendanceStatus === 'absent' && (
                                <button
                                  type="button"
                                  onClick={() => openCreateModal(emp)}
                                  title="ลงเวลาให้พนักงานคนนี้"
                                  className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold text-[10px] sm:text-xs rounded-xl border border-emerald-200 flex items-center space-x-1 transition cursor-pointer"
                                >
                                  <Plus size={12} />
                                  <span>ลงเวลา</span>
                                </button>
                              )
                            )}
                          </div>
                        </div>

                        {emp.attendanceStatus === 'on_leave' ? (
                          <div className="bg-purple-50/70 p-3 rounded-2xl border border-purple-100 text-xs sm:text-sm text-purple-800 flex items-center justify-between gap-2">
                            <span className="font-semibold text-purple-700">
                              สถานะ: {emp.isOffToday ? 'วันหยุด' : 'อนุมัติวันลาแล้ว'}
                            </span>
                            <span className="font-bold font-mono text-right">{emp.leaveReason}</span>
                          </div>
                        ) : (
                          <div className="bg-gray-50 p-3 rounded-2xl border border-gray-100 space-y-2 text-xs sm:text-sm">
                            <div className="grid grid-cols-2 gap-2">
                              <div className="flex flex-col justify-between space-y-1.5">
                                <div>
                                  <span className="text-[10px] sm:text-xs text-gray-400 font-medium block">เวลาเข้างาน</span>
                                  <span className={`font-bold font-mono ${emp.checkInTime ? 'text-gray-800' : 'text-gray-300'}`}>
                                    {emp.checkInTime ? `${formatTime(emp.checkInTime)} น.` : '--:--'}
                                  </span>
                                </div>

                                {emp.checkInPhoto && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewPhoto({
                                        url: emp.checkInPhoto,
                                        title: `รูปเข้างาน • ${emp.name}`,
                                        subtitle: `${formatThaiDate(selectedDate)} • เวลา ${formatTime(emp.checkInTime)} น.`
                                      })
                                    }
                                    className="inline-flex items-center space-x-1.5 px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-[#15803d] font-bold rounded-lg text-[10px] sm:text-xs w-fit transition cursor-pointer"
                                  >
                                    <Camera size={12} />
                                    <span>ดูรูปเข้างาน</span>
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-col justify-between space-y-1.5 border-l border-gray-200 pl-3 sm:pl-4">
                                <div>
                                  <span className="text-[10px] sm:text-xs text-gray-400 font-medium block">เวลาออกงาน</span>
                                  <span className={`font-bold font-mono ${emp.checkOutTime ? 'text-gray-800' : 'text-gray-300'}`}>
                                    {emp.checkOutTime ? `${formatTime(emp.checkOutTime)} น.` : '--:--'}
                                  </span>
                                </div>

                                {emp.checkOutPhoto && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewPhoto({
                                        url: emp.checkOutPhoto,
                                        title: `รูปออกงาน • ${emp.name}`,
                                        subtitle: `${formatThaiDate(selectedDate)} • เวลา ${formatTime(emp.checkOutTime)} น.`
                                      })
                                    }
                                    className="inline-flex items-center space-x-1.5 px-2.5 py-1 bg-orange-100 hover:bg-orange-200 text-orange-700 font-bold rounded-lg text-[10px] sm:text-xs w-fit transition cursor-pointer"
                                  >
                                    <Camera size={12} />
                                    <span>ดูรูปออกงาน</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {emp.entry?.admin_note && (
                              <div className="pt-1.5 border-t border-gray-200/70 text-[11px] text-blue-700 font-medium">
                                หมายเหตุแอดมิน: {emp.entry.admin_note}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Filter Bar 3 หมวด + ตัวนับจำนวนรายการ (โหมดประวัติรายเดือน) */}
              <div className="grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm text-center">
                <button
                  onClick={() => setFilterStatus('all')}
                  className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'all'
                      ? 'bg-emerald-50 text-[#15803d] border border-emerald-200/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  ทั้งหมด ({monthlyRecords.length})
                </button>
                <button
                  onClick={() => setFilterStatus('present')}
                  className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'present'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  ตรงเวลา ({monthlyRecords.filter((r) => r.attendanceStatus === 'present').length})
                </button>
                <button
                  onClick={() => setFilterStatus('late')}
                  className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                    filterStatus === 'late'
                      ? 'bg-orange-100 text-orange-800 border border-orange-300/60'
                      : 'text-gray-400 hover:text-gray-600'
                  }`}
                >
                  มาสาย ({monthlyRecords.filter((r) => r.attendanceStatus === 'late').length})
                </button>
              </div>

              {/* รายการประวัติย้อนหลังทั้งเดือน */}
              <div className="space-y-4 pt-1">
                {loading ? (
                  <div className="text-center py-12 text-xs sm:text-sm text-gray-400">กำลังโหลดประวัติการลงเวลา...</div>
                ) : filteredMonthlyRecords.length === 0 ? (
                  <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
                    ไม่พบประวัติการลงเวลาในเดือนนี้
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between items-center px-1 text-xs text-gray-500 font-medium">
                      <span>
                        แสดง {visibleMonthlyRecords.length} จาก {filteredMonthlyRecords.length} รายการ
                      </span>
                      <span>เรียงจากล่าสุด</span>
                    </div>

                    {Object.entries(groupedMonthlyByDate).map(([dateKey, dayRecords]) => (
                      <div key={dateKey} className="space-y-2">
                        {/* หัวข้อวันที่คั่นแต่ละวัน */}
                        <div className="flex items-center justify-between px-2">
                          <span className="text-xs font-extrabold text-emerald-800 bg-emerald-100/80 px-3 py-1 rounded-full">
                            {formatThaiDate(dateKey)}
                          </span>
                          <span className="text-xs text-gray-400 font-medium">{dayRecords.length} รายการ</span>
                        </div>

                        {/* กล่องรวมรายการของวันนั้นแบบแถวกระชับ */}
                        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-100 overflow-hidden">
                          {dayRecords.map((rec) => (
                            <div
                              key={rec.id}
                              className="p-3.5 sm:px-5 flex items-center justify-between gap-2.5 hover:bg-gray-50/70 transition text-left"
                            >
                              {/* ฝั่งซ้าย: รูปโปรไฟล์ + ชื่อ + เวลาเข้า-ออก */}
                              <div className="flex items-center space-x-3 min-w-0">
                                <div className="w-10 h-10 bg-gray-100 text-gray-500 rounded-full flex items-center justify-center font-bold text-xs border overflow-hidden shrink-0">
                                  {rec.empAvatar ? (
                                    <img src={rec.empAvatar} alt={rec.empName} className="w-full h-full object-cover" />
                                  ) : (
                                    <span>{rec.empName.charAt(0)}</span>
                                  )}
                                </div>

                                <div className="min-w-0 text-left">
                                  <div className="flex items-center space-x-1.5">
                                    <h4 className="font-bold text-gray-800 text-xs sm:text-sm truncate">
                                      {rec.empName}
                                    </h4>
                                    <span className="text-[11px] text-gray-400 shrink-0">
                                      (กะ {rec.shiftStart})
                                    </span>
                                    {rec.edited_by_admin && (
                                      <span className="px-1.5 py-0.2 bg-blue-50 text-blue-700 border border-blue-200 rounded text-[9px] font-bold shrink-0">
                                        แอดมินแก้
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center space-x-1.5 text-xs font-mono mt-0.5">
                                    <span className="font-bold text-gray-700">{formatTime(rec.checkInTime)}</span>
                                    <span className="text-gray-300">–</span>
                                    <span className={rec.checkOutTime ? 'font-bold text-gray-700' : 'text-amber-600 font-sans text-[11px] font-semibold'}>
                                      {rec.checkOutTime ? formatTime(rec.checkOutTime) : 'ยังไม่ลงเวลาออก'}
                                    </span>
                                    {!rec.isIncomplete && (
                                      <span className="text-gray-400 font-sans text-[11px]">
                                        • {rec.hoursWorked} ชม.
                                      </span>
                                    )}
                                  </div>

                                  {rec.admin_note && (
                                    <p className="text-[11px] text-blue-600 truncate mt-0.5">
                                      หมายเหตุ: {rec.admin_note}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* ฝั่งขวา: ป้ายสถานะ + ปุ่มดูรูปถ่าย + ปุ่มแก้ไข/ลบ */}
                              <div className="flex items-center space-x-1.5 shrink-0">
                                {rec.checkInPhoto && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewPhoto({
                                        url: rec.checkInPhoto,
                                        title: `รูปเข้างาน • ${rec.empName}`,
                                        subtitle: `${formatThaiDate(rec.workDate)} • เวลา ${formatTime(rec.checkInTime)} น.`
                                      })
                                    }
                                    title="ดูรูปเข้างาน"
                                    className="w-8 h-8 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] rounded-lg flex items-center justify-center border border-emerald-200/70 cursor-pointer"
                                  >
                                    <Camera size={14} />
                                  </button>
                                )}

                                {rec.checkOutPhoto && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewPhoto({
                                        url: rec.checkOutPhoto,
                                        title: `รูปออกงาน • ${rec.empName}`,
                                        subtitle: `${formatThaiDate(rec.workDate)} • เวลา ${formatTime(rec.checkOutTime)} น.`
                                      })
                                    }
                                    title="ดูรูปออกงาน"
                                    className="w-8 h-8 bg-orange-50 hover:bg-orange-100 text-orange-700 rounded-lg flex items-center justify-center border border-orange-200/70 cursor-pointer"
                                  >
                                    <Camera size={14} />
                                  </button>
                                )}

                                {rec.attendanceStatus === 'late' ? (
                                  <span className="px-2.5 py-1 bg-orange-50 text-orange-700 font-bold text-[10px] sm:text-xs rounded-lg border border-orange-200 flex items-center space-x-0.5">
                                    <AlertTriangle size={11} />
                                    <span>สาย {rec.lateMinutes}น.</span>
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 font-bold text-[10px] sm:text-xs rounded-lg border border-emerald-200 flex items-center space-x-0.5">
                                    <CheckCircle2 size={11} />
                                    <span>ปกติ</span>
                                  </span>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    openEditModal({
                                      entry: rec,
                                      userId: rec.user_id,
                                      empName: rec.empName,
                                      workDate: rec.workDate,
                                      defaultStart: rec.shiftStart
                                    })
                                  }
                                  title="แก้ไขเวลา"
                                  className="w-8 h-8 bg-gray-100 hover:bg-emerald-100 text-gray-600 hover:text-[#15803d] rounded-lg flex items-center justify-center cursor-pointer"
                                >
                                  <Edit3 size={13} />
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      id: rec.id,
                                      empName: rec.empName,
                                      workDate: rec.workDate,
                                      checkInTime: rec.checkInTime
                                    })
                                  }
                                  title="ลบรายการ"
                                  className="w-8 h-8 bg-gray-100 hover:bg-red-100 text-gray-600 hover:text-red-600 rounded-lg flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}

                    {/* ปุ่มโหลดเพิ่มเติม (แบ่งทีละ 15 รายการ) */}
                    {remainingMonthlyCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                        className="w-full py-3 bg-white hover:bg-emerald-50 text-[#15803d] font-bold text-xs sm:text-sm rounded-2xl border border-emerald-200 shadow-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
                      >
                        <ChevronDown size={16} />
                        <span>ดูเพิ่มเติม (เหลืออีก {remainingMonthlyCount} รายการ)</span>
                      </button>
                    )}

                    {/* ปุ่มกลับขึ้นด้านบนเมื่อเลื่อนดูเยอะ */}
                    {visibleMonthlyRecords.length > 8 && (
                      <button
                        type="button"
                        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                        className="w-full py-2 text-gray-400 hover:text-gray-600 font-semibold text-xs flex items-center justify-center space-x-1 cursor-pointer"
                      >
                        <ArrowUp size={13} />
                        <span>กลับขึ้นด้านบน</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-white/95 backdrop-blur-md rounded-[28px] shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          onClick={() => (onTabChange ? onTabChange('home') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer"
        >
          <Home size={20} className="text-[#15803d]" />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          onClick={() => (onTabChange ? onTabChange('employees') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Users size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">พนักงาน</span>
        </button>

        <button
          onClick={() => (onTabChange ? onTabChange('payroll') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Calculator size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">เงินเดือน</span>
        </button>

        <button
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