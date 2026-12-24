import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, Calendar, ChevronDown, CheckCircle2,
  Banknote, FileText, Check, Home, Users,
  Calculator, Settings, Clock, CalendarRange, FileSpreadsheet,
  Download, Plus, Trash2, X, AlertCircle, Loader2, CreditCard,
  Layers, AlertTriangle
} from 'lucide-react';

import {
  PAYROLL_PERIOD_OPTIONS,
  calculateLateMinutes,
  calculateEntryHours,
  toLocalDateStr,
  formatThaiDate,
  getMonthsInRange,
  analyzePayrollCoverage,
  generateEmployeePayslipDataUrl,
  downloadDataUrl
} from './payroll/payrollHelpers';
import PayrollPayslipModal from './payroll/PayrollPayslipModal';
import PayrollSummaryReportModal from './payroll/PayrollSummaryReportModal';
import PayslipImagePreviewModal from './payroll/PayslipImagePreviewModal';

// แคชข้อมูลชั่วคราวในหน่วยความจำ เพื่อให้สลับแท็บกลับมาแสดงผลได้ทันทีโดยไม่ต้องรอหน้าขาว
const payrollCache = {};
// แคชรูปโปรไฟล์แยกตามรหัสร้าน (เปลี่ยนเดือน/งวด ไม่ต้องโหลดรูปซ้ำ)
const avatarCacheByShop = {};

// ล้างแคชงวดอื่นของร้านเดียวกันเมื่อมีการจ่ายเงินหรือแก้ OT กันข้อมูลทับซ้อน/ยอดเก่าค้าง
const clearShopPayrollCache = (shopId, keepCacheKey = '') => {
  if (!shopId) return;
  const prefix = `${shopId}_`;
  Object.keys(payrollCache).forEach((key) => {
    if (key.startsWith(prefix) && key !== keepCacheKey) {
      delete payrollCache[key];
    }
  });
};

// อ่านและจำรอบการจ่ายเงินล่าสุดแยกตามร้าน (ไม่จำรอบกำหนดเองเพื่อกันเผลอใช้วันที่เก่า)
const getAdminPeriodStorageKey = (shopId) => `payroll_last_period_admin_${shopId || 'default'}`;

const readSavedAdminPeriod = (shopId) => {
  if (!shopId || typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(getAdminPeriodStorageKey(shopId));
    if (saved && PAYROLL_PERIOD_OPTIONS.some((p) => p.key === saved && p.key !== 'custom')) {
      return saved;
    }
  } catch {}
  return '';
};

const saveAdminPeriod = (shopId, period) => {
  if (!shopId || !period || period === 'custom' || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getAdminPeriodStorageKey(shopId), period);
  } catch {}
};

// ย่อขนาดรูปสลิปโอนเงินก่อนแปลงเป็น Base64 ให้บันทึกไวและไม่หนักฐานข้อมูล
const compressSlipImage = (file, maxWidth = 800, quality = 0.75) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        const w = img.width || 1;
        const h = img.height || 1;
        const scale = Math.min(1, maxWidth / w);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

// คำนวณยอด OT และยอดรับสุทธิใหม่หลังเพิ่ม/ลบรายการ OT
const recalcEmpWithOt = (emp, nextOtEntries) => {
  const sorted = [...nextOtEntries].sort((a, b) => {
    const dateCmp = String(a.ot_date || '').localeCompare(String(b.ot_date || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });
  const otAmount = Number(
    sorted.reduce((sum, item) => sum + Number(item.amount || 0), 0).toFixed(2)
  );
  const netSalary = Math.max(
    0,
    Number((emp.grossSalary + otAmount - emp.latePenalty - emp.advanceDeduction).toFixed(2))
  );
  return {
    ...emp,
    otEntries: sorted,
    otAmount,
    netSalary
  };
};

// คืนค่าเดือนก่อนหน้า (YYYY-MM) เพื่อรองรับช่วงวันที่กำหนดเองที่พาดข้ามเดือน
const getPrevMonthStr = (dateStr) => {
  if (!dateStr || dateStr.length < 7) return '';
  const [y, m] = dateStr.slice(0, 7).split('-').map(Number);
  const prev = new Date(y, m - 2, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
};

export default function AdminPayroll({ selectedBranch, onBack, onTabChange }) {
  const currentShopId = selectedBranch?.id || '';
  const defaultBranchStart = selectedBranch?.default_work_start || '16:00';

  const latestLoadIdRef = useRef(0);
  const activeModalEmpIdRef = useRef('');

  const [employees, setEmployees] = useState([]);
  const [filterType, setFilterType] = useState('full_time'); // 'full_time' | 'part_time'
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all'); // 'all' | 'pending' | 'paid' | 'covered'
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all'); // 'all' | 'transfer' | 'cash'
  const [loading, setLoading] = useState(() => Boolean(readSavedAdminPeriod(currentShopId)));
  const [loadError, setLoadError] = useState('');

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  const [periodState, setPeriodState] = useState(() => ({
    shopId: currentShopId,
    period: readSavedAdminPeriod(currentShopId)
  }));
  const selectedPeriod =
    periodState.shopId === currentShopId
      ? periodState.period
      : readSavedAdminPeriod(currentShopId);

  const setSelectedPeriod = (nextPeriod) => {
    const value = typeof nextPeriod === 'function' ? nextPeriod(selectedPeriod) : nextPeriod;
    setPeriodState({ shopId: currentShopId, period: value });
    saveAdminPeriod(currentShopId, value);
  };
  const [showPeriodDropdown, setShowPeriodDropdown] = useState(false);

  const [customStart, setCustomStart] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  });

  const [selectedEmp, setSelectedEmp] = useState(null);
  const [showPayslipModal, setShowPayslipModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [previewSlipData, setPreviewSlipData] = useState(null); // { dataUrl, fileName, empName }

  // สถานะรองรับโครงสร้างฐานข้อมูล OT / วิธีจ่ายเงิน และ Modal จัดการค่า OT รายวัน
  const [otTableReady, setOtTableReady] = useState(true);
  const [payrollOtColReady, setPayrollOtColReady] = useState(true);
  const [payrollMethodColReady, setPayrollMethodColReady] = useState(true);
  const [otSchemaNote, setOtSchemaNote] = useState('');
  const [otModalEmp, setOtModalEmp] = useState(null);
  const [otFormDate, setOtFormDate] = useState('');
  const [otFormAmount, setOtFormAmount] = useState('');
  const [otFormNote, setOtFormNote] = useState('');
  const [savingOt, setSavingOt] = useState(false);
  const [deletingOtId, setDeletingOtId] = useState('');
  const [otFeedback, setOtFeedback] = useState(null); // { type: 'success' | 'info' | 'error', text: string }
  const [lastAddedOtId, setLastAddedOtId] = useState('');

  const [paidRecords, setPaidRecords] = useState({});
  const [payrollCoverageByEmp, setPayrollCoverageByEmp] = useState({});
  const [toastMessage, setToastMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [transferSlip, setTransferSlip] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('transfer'); // 'transfer' | 'cash'

  useEffect(() => {
    setShowPayslipModal(false);
    setSelectedEmp(null);
    activeModalEmpIdRef.current = '';
    setShowReportModal(false);
    setPreviewSlipData(null);
    setOtModalEmp(null);
    setShowPeriodDropdown(false);
    setLoadError('');
  }, [currentShopId]);

  useEffect(() => {
    if (!otFeedback || otFeedback.type === 'error') return;
    const timer = setTimeout(() => setOtFeedback(null), 4000);
    return () => clearTimeout(timer);
  }, [otFeedback]);

  useEffect(() => {
    if (!lastAddedOtId) return;
    const timer = setTimeout(() => setLastAddedOtId(''), 4000);
    return () => clearTimeout(timer);
  }, [lastAddedOtId]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  const handleMonthChange = (newMonth) => {
    if (!newMonth || !/^\d{4}-(0[1-9]|1[0-2])$/.test(newMonth)) return;
    setSelectedMonth(newMonth);
    const [y, m] = newMonth.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    setCustomStart(`${newMonth}-01`);
    setCustomEnd(`${newMonth}-${String(lastDay).padStart(2, '0')}`);
  };

  const getActivePeriodKey = () => {
    if (selectedPeriod === 'custom') {
      const s = customStart && customEnd && customStart > customEnd ? customEnd : customStart;
      const e = customStart && customEnd && customStart > customEnd ? customStart : customEnd;
      return `custom_${s}_${e}`;
    }
    return selectedPeriod;
  };

  const getDateRange = () => {
    if (selectedPeriod === 'custom') {
      const fallback = `${selectedMonth}-01`;
      const [sy, sm, sd] = (customStart || fallback).split('-').map(Number);
      const [ey, em, ed] = (customEnd || fallback).split('-').map(Number);
      let start = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
      let end = new Date(ey, em - 1, ed, 23, 59, 59, 999);
      if (start > end) {
        const temp = start;
        start = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 0, 0, 0, 0);
        end = new Date(temp.getFullYear(), temp.getMonth(), temp.getDate(), 23, 59, 59, 999);
      }
      return { start, end };
    }

    if (!selectedMonth) return { start: new Date(), end: new Date() };
    const [year, monthNum] = selectedMonth.split('-').map(Number);
    const monthIndex = monthNum - 1;

    let start = new Date(year, monthIndex, 1, 0, 0, 0, 0);
    let end = new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);

    if (selectedPeriod === 'half1') {
      end = new Date(year, monthIndex, 15, 23, 59, 59, 999);
    } else if (selectedPeriod === 'half2') {
      start = new Date(year, monthIndex, 16, 0, 0, 0, 0);
    } else if (selectedPeriod === 'week1') {
      end = new Date(year, monthIndex, 7, 23, 59, 59, 999);
    } else if (selectedPeriod === 'week2') {
      start = new Date(year, monthIndex, 8, 0, 0, 0, 0);
      end = new Date(year, monthIndex, 14, 23, 59, 59, 999);
    } else if (selectedPeriod === 'week3') {
      start = new Date(year, monthIndex, 15, 0, 0, 0, 0);
      end = new Date(year, monthIndex, 21, 23, 59, 59, 999);
    } else if (selectedPeriod === 'week4') {
      start = new Date(year, monthIndex, 22, 0, 0, 0, 0);
    }

    return { start, end };
  };

  useEffect(() => {
    if (!selectedPeriod) {
      setEmployees([]);
      setPaidRecords({});
      setPayrollCoverageByEmp({});
      setLoadError('');
      setLoading(false);
      if (currentShopId) {
        setActiveShopId(currentShopId);
      }
      return;
    }
    if (selectedPeriod === 'custom' && (!customStart || !customEnd)) return;
    if (currentShopId) {
      setActiveShopId(currentShopId);
    }
    loadAllPayrollData();
  }, [currentShopId, defaultBranchStart, selectedMonth, selectedPeriod, customStart, customEnd]);

  // ดึงข้อมูลทั้งหมดพร้อมกันในรอบเดียว (ตรวจรายการจ่ายแบบช่วงวันที่ทับซ้อนทั้งเดือน + ตัดรูป Base64 ออกเพื่อความเร็ว)
  const loadAllPayrollData = async () => {
    if (!currentShopId) {
      setEmployees([]);
      setPaidRecords({});
      setPayrollCoverageByEmp({});
      setLoadError('');
      setLoading(false);
      return;
    }

    const reqId = ++latestLoadIdRef.current;
    const shopId = currentShopId;
    const periodKey = getActivePeriodKey();
    const cacheKey = `${shopId}_${selectedMonth}_${periodKey}`;

    setLoadError('');
    if (payrollCache[cacheKey]) {
      setEmployees(payrollCache[cacheKey].employees);
      setPaidRecords(payrollCache[cacheKey].paidRecords);
      setPayrollCoverageByEmp(payrollCache[cacheKey].payrollCoverageByEmp || {});
      setLoading(false);
    } else {
      setLoading(true);
    }

    try {
      const { start, end } = getDateRange();
      const startIso = start.toISOString();
      const endIso = end.toISOString();
      const startDateStr = toLocalDateStr(startIso);
      const endDateStr = toLocalDateStr(endIso);

      // ดึง payrolls ครอบคลุมทุกเดือนในช่วงวันที่ที่เลือก + เดือนก่อนหน้า 1 เดือน (กันช่วงกำหนดเองข้ามเดือนหลุด)
      const monthsInRange = getMonthsInRange(startDateStr, endDateStr, selectedMonth);
      const prevMonth = getPrevMonthStr(startDateStr);
      const queryMonths = Array.from(new Set([...(prevMonth ? [prevMonth] : []), ...monthsInRange]));

      // จังหวะที่ 1: ยิง 6 ตารางพร้อมกันทีเดียว (รวม ot_entries และ payrolls แบบไม่กรอง period เพื่อตรวจทับซ้อน)
      const [empRes, schedRes, timeRes, advRes, otRes, paidRes] = await Promise.all([
        supabase
          .from('users')
          .select('id, name, position, employment_type, salary_rate, late_penalty_rate, work_start, bank_name, bank_account_no, bank_account_name, status')
          .eq('role', 'employee')
          .eq('shop_id', shopId),
        supabase
          .from('employee_schedules')
          .select('employee_id, work_date, start_time, is_off_day')
          .eq('shop_id', shopId)
          .gte('work_date', startDateStr)
          .lte('work_date', endDateStr),
        supabase
          .from('time_entries')
          .select('user_id, clock_in, clock_out, created_at')
          .eq('shop_id', shopId)
          .gte('created_at', startIso)
          .lte('created_at', endIso),
        supabase
          .from('advances')
          .select('user_id, amount')
          .eq('shop_id', shopId)
          .eq('status', 'approved')
          .gte('created_at', startIso)
          .lte('created_at', endIso),
        supabase
          .from('ot_entries')
          .select('id, user_id, ot_date, amount, note, created_at')
          .eq('shop_id', shopId)
          .gte('ot_date', startDateStr)
          .lte('ot_date', endDateStr)
          .order('ot_date', { ascending: true })
          .order('created_at', { ascending: true }),
        supabase
          .from('payrolls')
          .select('id, user_id, month, period, created_at, gross_amount, ot_amount, late_penalty, advance_deduction, net_amount, payment_method')
          .in('month', queryMonths)
          .eq('shop_id', shopId)
          .order('created_at', { ascending: false })
      ]);

      if (empRes.error) throw empRes.error;
      if (schedRes.error) throw schedRes.error;
      if (timeRes.error) throw timeRes.error;
      if (advRes.error) throw advRes.error;

      // ตรวจสอบความพร้อมของตาราง ot_entries
      let otRows = [];
      let nextOtTableReady = true;
      let schemaIssueText = '';
      if (otRes.error) {
        nextOtTableReady = false;
        const msg = String(otRes.error.message || '').toLowerCase();
        if (otRes.error.code === '42501' || msg.includes('permission')) {
          schemaIssueText = 'ติดสิทธิ์การเข้าถึง (RLS) ตาราง ot_entries กรุณาตั้งค่า Policy ให้ตรงกับตาราง payrolls';
        } else {
          schemaIssueText = 'ยังไม่พบตาราง ot_entries ในฐานข้อมูล กรุณารันคำสั่ง SQL สร้างตารางก่อนใช้งานการเพิ่ม OT';
        }
      } else {
        otRows = otRes.data || [];
      }

      // ตรวจสอบความพร้อมของคอลัมน์ ot_amount และ payment_method ใน payrolls (Fallback กันหน้าขาว)
      let paidRows = [];
      let nextPayrollOtReady = true;
      let nextPayrollMethodReady = true;
      if (paidRes.error) {
        const errMsg = String(paidRes.error.message || '').toLowerCase();
        const isMissingColError =
          errMsg.includes('ot_amount') ||
          errMsg.includes('payment_method') ||
          paidRes.error.code === '42703' ||
          paidRes.error.code === 'PGRST204';

        if (isMissingColError) {
          let fallbackPaid = null;

          if (!errMsg.includes('ot_amount')) {
            nextPayrollMethodReady = false;
            fallbackPaid = await supabase
              .from('payrolls')
              .select('id, user_id, month, period, created_at, gross_amount, ot_amount, late_penalty, advance_deduction, net_amount')
              .in('month', queryMonths)
              .eq('shop_id', shopId)
              .order('created_at', { ascending: false });
          }

          if ((!fallbackPaid || fallbackPaid.error) && !errMsg.includes('payment_method')) {
            nextPayrollOtReady = false;
            nextPayrollMethodReady = true;
            fallbackPaid = await supabase
              .from('payrolls')
              .select('id, user_id, month, period, created_at, gross_amount, late_penalty, advance_deduction, net_amount, payment_method')
              .in('month', queryMonths)
              .eq('shop_id', shopId)
              .order('created_at', { ascending: false });
          }

          if (!fallbackPaid || fallbackPaid.error) {
            nextPayrollOtReady = false;
            nextPayrollMethodReady = false;
            const basePaid = await supabase
              .from('payrolls')
              .select('id, user_id, month, period, created_at, gross_amount, late_penalty, advance_deduction, net_amount')
              .in('month', queryMonths)
              .eq('shop_id', shopId)
              .order('created_at', { ascending: false });
            if (basePaid.error) throw basePaid.error;
            paidRows = basePaid.data || [];
          } else {
            paidRows = fallbackPaid.data || [];
          }

          const missingNotes = [];
          if (!nextPayrollOtReady) missingNotes.push('ot_amount');
          if (!nextPayrollMethodReady) missingNotes.push('payment_method');
          if (missingNotes.length > 0 && !schemaIssueText) {
            schemaIssueText = `ยังไม่พบคอลัมน์ ${missingNotes.join(' และ ')} ในตาราง payrolls กรุณารันคำสั่ง SQL เพิ่มคอลัมน์ก่อนบันทึกจ่ายเงิน`;
          }
        } else {
          throw paidRes.error;
        }
      } else {
        paidRows = paidRes.data || [];
      }

      // ถ้ามีคำขอใหม่กว่าถูกยิงไปแล้ว ให้ทิ้งผลลัพธ์นี้กันข้อมูลทับกัน
      if (reqId !== latestLoadIdRef.current) return;

      setOtTableReady(nextOtTableReady);
      setPayrollOtColReady(nextPayrollOtReady);
      setPayrollMethodColReady(nextPayrollMethodReady);
      setOtSchemaNote(schemaIssueText);

      // จัดกลุ่มข้อมูลลง Map ในหน่วยความจำ (เร็วระดับ O(1))
      const scheduleMap = {};
      (schedRes.data || []).forEach((s) => {
        scheduleMap[`${s.employee_id}_${s.work_date}`] = s;
      });

      const entriesByUser = {};
      (timeRes.data || []).forEach((entry) => {
        if (!entriesByUser[entry.user_id]) entriesByUser[entry.user_id] = [];
        entriesByUser[entry.user_id].push(entry);
      });

      const advancesByUser = {};
      (advRes.data || []).forEach((adv) => {
        if (!advancesByUser[adv.user_id]) advancesByUser[adv.user_id] = [];
        advancesByUser[adv.user_id].push(adv);
      });

      const otByUser = {};
      otRows.forEach((ot) => {
        if (!otByUser[ot.user_id]) otByUser[ot.user_id] = [];
        otByUser[ot.user_id].push(ot);
      });

      const paidRowsByUser = {};
      paidRows.forEach((row) => {
        if (!paidRowsByUser[row.user_id]) paidRowsByUser[row.user_id] = [];
        paidRowsByUser[row.user_id].push(row);
      });

      const cachedAvatars = avatarCacheByShop[shopId] || {};

      const updatedEmps = (empRes.data || []).map((emp) => {
        const entries = entriesByUser[emp.id] || [];
        const advances = advancesByUser[emp.id] || [];
        const otEntries = otByUser[emp.id] || [];

        const uniqueWorkDates = new Set();
        let totalLateMinutes = 0;
        let rawHoursWorked = 0;
        let incompleteShifts = 0;
        let invalidShifts = 0;

        entries.forEach((entry) => {
          const clockInStr = entry.clock_in || entry.created_at;
          const workDate = toLocalDateStr(clockInStr);
          if (workDate) uniqueWorkDates.add(workDate);

          const daySched = scheduleMap[`${emp.id}_${workDate}`];
          const isOffDay = Boolean(daySched?.is_off_day);
          const effectiveStart = daySched?.start_time || emp.work_start || defaultBranchStart;

          if (!isOffDay) {
            totalLateMinutes += calculateLateMinutes(clockInStr, effectiveStart);
          }

          const { hours, isIncomplete, isInvalidRange } = calculateEntryHours(entry);
          rawHoursWorked += hours;
          if (isIncomplete) incompleteShifts += 1;
          if (isInvalidRange) invalidShifts += 1;
        });

        // นับวันทำงานจากวันที่ไม่ซ้ำกัน เพื่อป้องกันการจ่ายเบิ้ลพนักงานรายวันหากมีรายการลงเวลาซ้ำวันเดียวกัน
        const daysWorked = uniqueWorkDates.size;
        const hoursWorked = Number(rawHoursWorked.toFixed(2));
        const approvedAdvancesCount = advances.length;
        const totalAdvances = advances.reduce((sum, item) => sum + Number(item.amount || 0), 0);
        const otAmount = Number(
          otEntries.reduce((sum, item) => sum + Number(item.amount || 0), 0).toFixed(2)
        );

        const rate = Number(emp.salary_rate) || 0;
        const isPartTime = emp.employment_type === 'part_time';

        const gross = isPartTime
          ? Number((hoursWorked * rate).toFixed(2))
          : Number((daysWorked * rate).toFixed(2));

        const latePenalty = Number((totalLateMinutes * (Number(emp.late_penalty_rate) || 0)).toFixed(2));
        const net = Math.max(0, Number((gross + otAmount - latePenalty - totalAdvances).toFixed(2)));

        return {
          ...emp,
          avatar_url: cachedAvatars[emp.id] || '',
          daysWorked,
          hoursWorked,
          incompleteShifts,
          invalidShifts,
          lateMinutes: totalLateMinutes,
          latePenalty,
          grossSalary: gross,
          otEntries,
          otAmount,
          advanceDeduction: totalAdvances,
          approvedAdvancesCount,
          netSalary: net
        };
      });

      // วิเคราะห์ความทับซ้อนของรายการจ่ายแต่ละคนเทียบกับช่วงวันที่กำลังเปิดดู
      const recordMap = {};
      const coverageMap = {};
      updatedEmps.forEach((emp) => {
        const userRows = paidRowsByUser[emp.id] || [];
        const cov = analyzePayrollCoverage(
          userRows,
          selectedMonth,
          periodKey,
          startDateStr,
          endDateStr
        );
        coverageMap[emp.id] = cov;

        if (cov.exactRecords.length > 0) {
          const latest = cov.exactRecords[0];
          recordMap[emp.id] = {
            id: latest.id,
            paidAt: latest.created_at,
            grossAmount: Number(latest.gross_amount || 0),
            otAmount: Number(latest.ot_amount || 0),
            latePenalty: Number(latest.late_penalty || 0),
            advanceDeduction: Number(latest.advance_deduction || 0),
            finalNet: Number(latest.net_amount || 0),
            paymentMethod: latest.payment_method === 'cash' ? 'cash' : 'transfer',
            transferSlip: null
          };
        }
      });

      payrollCache[cacheKey] = {
        employees: updatedEmps,
        paidRecords: recordMap,
        payrollCoverageByEmp: coverageMap
      };

      setEmployees(updatedEmps);
      setPaidRecords(recordMap);
      setPayrollCoverageByEmp(coverageMap);
      setLoading(false); // แสดงผลตัวเลขเงินเดือนทันทีไม่ต้องรอรูป!

      // จังหวะที่ 2: แอบดึง avatar_url เบื้องหลัง (ทำเฉพาะเมื่อยังไม่มีใน Cache ของร้านนี้)
      if (!avatarCacheByShop[shopId]) {
        supabase
          .from('users')
          .select('id, avatar_url')
          .eq('role', 'employee')
          .eq('shop_id', shopId)
          .not('avatar_url', 'is', null)
          .then(({ data: avatarRows }) => {
            const avatarMap = {};
            (avatarRows || []).forEach((r) => {
              avatarMap[r.id] = r.avatar_url;
            });
            avatarCacheByShop[shopId] = avatarMap;

            if (Object.keys(avatarMap).length === 0) return;
            if (reqId !== latestLoadIdRef.current) return;

            setEmployees((prev) => {
              const merged = prev.map((emp) =>
                avatarMap[emp.id] ? { ...emp, avatar_url: avatarMap[emp.id] } : emp
              );
              if (payrollCache[cacheKey]) {
                payrollCache[cacheKey].employees = merged;
              }
              return merged;
            });
          })
          .catch(() => {});
      }
    } catch (err) {
      if (reqId !== latestLoadIdRef.current) return;
      console.error('Error calculating payroll:', err);
      setLoadError(
        `โหลดข้อมูลเงินเดือนไม่สำเร็จ (${err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'}) กรุณากดลองโหลดใหม่อีกครั้ง`
      );
      setLoading(false);
    }
  };

  // เปิดหน้าต่างเพิ่ม/ดูค่า OT รายวัน
  const handleOpenOtModal = (emp) => {
    const { start, end } = getDateRange();
    const startStr = toLocalDateStr(start.toISOString());
    const endStr = toLocalDateStr(end.toISOString());
    const todayStr = toLocalDateStr(new Date().toISOString());
    const defaultDate = todayStr >= startStr && todayStr <= endStr ? todayStr : startStr;

    setOtModalEmp(emp);
    setOtFormDate(defaultDate);
    setOtFormAmount('');
    setOtFormNote('');
    setOtFeedback(null);
    setLastAddedOtId('');
  };

  const handleCloseOtModal = () => {
    setOtModalEmp(null);
    setOtFeedback(null);
    setLastAddedOtId('');
  };

  // อัปเดตรายการ OT ใน state & cache ทั้งหน้าหลัก, Modal สลิป และ Modal OT ทันที
  const syncEmpOtUpdate = (empId, updater) => {
    const periodKey = getActivePeriodKey();
    const cacheKey = `${currentShopId}_${selectedMonth}_${periodKey}`;

    setEmployees((prev) => {
      const nextList = prev.map((emp) => {
        if (emp.id !== empId) return emp;
        return recalcEmpWithOt(emp, updater(emp.otEntries || []));
      });
      if (payrollCache[cacheKey]) {
        payrollCache[cacheKey].employees = nextList;
      }
      return nextList;
    });

    // ล้างแคชงวดอื่นของร้านนี้กันยอด OT ค้างเป็นค่าเก่าเมื่อสลับงวด
    clearShopPayrollCache(currentShopId, cacheKey);

    setOtModalEmp((prev) =>
      prev && prev.id === empId
        ? recalcEmpWithOt(prev, updater(prev.otEntries || []))
        : prev
    );

    setSelectedEmp((prev) =>
      prev && prev.id === empId
        ? recalcEmpWithOt(prev, updater(prev.otEntries || []))
        : prev
    );
  };

  // บันทึกรายการค่า OT ลงฐานข้อมูล
  const handleAddOtEntry = async (e) => {
    e.preventDefault();
    if (savingOt || !otModalEmp || !currentShopId || paidRecords[otModalEmp.id]) return;
    if (!otTableReady) {
      setOtFeedback({
        type: 'error',
        text: otSchemaNote || 'กรุณารันคำสั่ง SQL สร้างตาราง ot_entries ใน Supabase ก่อนใช้งาน'
      });
      return;
    }

    const parsedAmount = Number(otFormAmount);
    if (!otFormDate) {
      setOtFeedback({ type: 'error', text: 'กรุณาเลือกวันที่เพิ่มค่า OT' });
      return;
    }
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setOtFeedback({ type: 'error', text: 'กรุณากรอกจำนวนเงินค่า OT มากกว่า 0 บาท' });
      return;
    }

    setSavingOt(true);
    setOtFeedback(null);
    setActiveShopId(currentShopId);
    try {
      const { data, error } = await supabase
        .from('ot_entries')
        .insert([
          {
            shop_id: currentShopId,
            user_id: otModalEmp.id,
            ot_date: otFormDate,
            amount: Number(parsedAmount.toFixed(2)),
            note: otFormNote.trim() || null
          }
        ])
        .select('id, user_id, ot_date, amount, note, created_at')
        .single();

      if (error) throw error;

      const { start, end } = getDateRange();
      const startStr = toLocalDateStr(start.toISOString());
      const endStr = toLocalDateStr(end.toISOString());
      const inCurrentRange = otFormDate >= startStr && otFormDate <= endStr;

      if (inCurrentRange) {
        syncEmpOtUpdate(otModalEmp.id, (list) =>
          list.some((item) => item.id === data.id) ? list : [...list, data]
        );
        setLastAddedOtId(data.id);
        setOtFeedback({
          type: 'success',
          text: `บันทึกค่า OT วันที่ ${formatThaiDate(otFormDate)} (+฿${Number(data.amount).toFixed(2)}) เรียบร้อยแล้ว`
        });
        showToast(`เพิ่มค่า OT ฿${Number(data.amount).toFixed(2)} ให้ ${otModalEmp.name} เรียบร้อยแล้ว`);
      } else {
        clearShopPayrollCache(currentShopId, `${currentShopId}_${selectedMonth}_${getActivePeriodKey()}`);
        setOtFeedback({
          type: 'info',
          text: `บันทึกค่า OT ฿${Number(data.amount).toFixed(2)} วันที่ ${formatThaiDate(otFormDate)} แล้ว (จะแสดงยอดเมื่อเปิดรอบวันที่ที่ครอบคลุมวันนั้น)`
        });
      }

      setOtFormAmount('');
      setOtFormNote('');
    } catch (err) {
      setOtFeedback({ type: 'error', text: 'เพิ่มค่า OT ไม่สำเร็จ: ' + err.message });
    } finally {
      setSavingOt(false);
    }
  };

  // ลบรายการค่า OT
  const handleDeleteOtEntry = async (entry) => {
    if (!otModalEmp || !currentShopId || !entry?.id || paidRecords[otModalEmp.id]) return;
    if (!window.confirm(`ยืนยันลบค่า OT วันที่ ${formatThaiDate(entry.ot_date)} จำนวน ฿${Number(entry.amount).toFixed(2)} ?`)) {
      return;
    }

    setDeletingOtId(entry.id);
    setOtFeedback(null);
    setActiveShopId(currentShopId);
    try {
      const { error } = await supabase
        .from('ot_entries')
        .delete()
        .eq('id', entry.id)
        .eq('shop_id', currentShopId);

      if (error) throw error;

      syncEmpOtUpdate(otModalEmp.id, (list) => list.filter((item) => item.id !== entry.id));
      if (lastAddedOtId === entry.id) setLastAddedOtId('');
      setOtFeedback({
        type: 'success',
        text: `ลบค่า OT วันที่ ${formatThaiDate(entry.ot_date)} เรียบร้อยแล้ว`
      });
      showToast('ลบรายการค่า OT เรียบร้อยแล้ว');
    } catch (err) {
      setOtFeedback({ type: 'error', text: 'ลบรายการค่า OT ไม่สำเร็จ: ' + err.message });
    } finally {
      setDeletingOtId('');
    }
  };

  // ดึง QR Code และสลิป/รูปหลักฐานเฉพาะของพนักงานที่กดเปิด Modal
  const handleOpenModal = async (emp) => {
    activeModalEmpIdRef.current = emp.id;
    setSelectedEmp(emp);
    const paidInfo = paidRecords[emp.id];
    setSelectedPaymentMethod(paidInfo?.paymentMethod || 'transfer');
    setTransferSlip(paidInfo?.transferSlip || null);
    setShowPayslipModal(true);

    try {
      const targetEmpId = emp.id;
      const promises = [];
      if (!emp.qr_code_url) {
        promises.push(
          supabase
            .from('users')
            .select('qr_code_url')
            .eq('id', targetEmpId)
            .single()
            .then(({ data }) => {
              if (data?.qr_code_url && activeModalEmpIdRef.current === targetEmpId) {
                setSelectedEmp((prev) =>
                  prev && prev.id === targetEmpId ? { ...prev, qr_code_url: data.qr_code_url } : prev
                );
              }
            })
        );
      }
      if (paidInfo?.id && !paidInfo.transferSlip) {
        const targetPaidId = paidInfo.id;
        promises.push(
          supabase
            .from('payrolls')
            .select('transfer_slip_url')
            .eq('id', targetPaidId)
            .single()
            .then(({ data }) => {
              if (!data?.transfer_slip_url) return;
              if (activeModalEmpIdRef.current === targetEmpId) {
                setTransferSlip(data.transfer_slip_url);
              }
              setPaidRecords((prev) =>
                prev[targetEmpId] && prev[targetEmpId].id === targetPaidId
                  ? {
                      ...prev,
                      [targetEmpId]: { ...prev[targetEmpId], transferSlip: data.transfer_slip_url }
                    }
                  : prev
              );
            })
        );
      }
      await Promise.all(promises);
    } catch (err) {
      console.error('Error loading slip details:', err);
    }
  };

  const handleClosePayslipModal = () => {
    activeModalEmpIdRef.current = '';
    setShowPayslipModal(false);
  };

  // เปิดหน้าต่างแสดงตัวอย่างรูปสลิปเงินเดือนรายบุคคลก่อนบันทึก
  const handlePreviewPayslipImage = (emp) => {
    if (!emp) return;
    const generated = generateEmployeePayslipDataUrl({
      shopName: selectedBranch?.shop_name || 'สาขาหลัก',
      emp,
      paidData: paidRecords[emp.id],
      overlapInfo: payrollCoverageByEmp[emp.id] || null,
      periodText: `${formatShortDate(activeStart)} – ${formatShortDate(activeEnd)}`,
      selectedMonth
    });
    if (generated) {
      setPreviewSlipData({
        ...generated,
        empName: emp.name
      });
    }
  };

  const handleSlipUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressSlipImage(file, 800, 0.75);
      setTransferSlip(compressed);
    } catch {
      const reader = new FileReader();
      reader.onloadend = () => setTransferSlip(reader.result);
      reader.readAsDataURL(file);
    }
  };

  const handleDownloadQR = async (url, empName) => {
    if (!url) return;
    await downloadDataUrl(url, `QR_Code_${empName || 'Payment'}.png`);
  };

  const handleConfirmPayment = async () => {
    if (isSaving || !selectedEmp || !currentShopId) return;
    if (paidRecords[selectedEmp.id]) {
      alert('พนักงานคนนี้ถูกบันทึกจ่ายเงินในรอบนี้เรียบร้อยแล้ว');
      return;
    }
    if (!payrollOtColReady) {
      alert('กรุณารันคำสั่ง SQL เพิ่มคอลัมน์ ot_amount ในตาราง payrolls ก่อนกดยืนยันจ่ายเงิน');
      return;
    }
    if (!payrollMethodColReady && selectedPaymentMethod === 'cash') {
      alert('กรุณารันคำสั่ง SQL เพิ่มคอลัมน์ payment_method ในตาราง payrolls ก่อนบันทึกการจ่ายเงินสด');
      return;
    }

    setIsSaving(true);
    setActiveShopId(currentShopId);

    try {
      const periodKey = getActivePeriodKey();
      const otTotal = Number(selectedEmp.otAmount || 0);
      const methodToSave = selectedPaymentMethod === 'cash' ? 'cash' : 'transfer';
      const payload = {
        user_id: selectedEmp.id,
        shop_id: currentShopId,
        month: selectedMonth,
        period: periodKey,
        gross_amount: selectedEmp.grossSalary,
        ot_amount: otTotal,
        bonus: 0,
        deduction: 0,
        late_penalty: selectedEmp.latePenalty,
        advance_deduction: selectedEmp.advanceDeduction,
        net_amount: selectedEmp.netSalary,
        transfer_slip_url: transferSlip,
        status: 'paid',
        ...(payrollMethodColReady ? { payment_method: methodToSave } : {})
      };

      const { data, error } = await supabase
        .from('payrolls')
        .insert([payload])
        .select('id, created_at');
      if (error) throw error;
      if (!data || !data[0]) throw new Error('ไม่ได้รับข้อมูลยืนยันจากฐานข้อมูล');

      const updatedPaid = {
        ...paidRecords,
        [selectedEmp.id]: {
          id: data[0].id,
          paidAt: data[0].created_at,
          grossAmount: selectedEmp.grossSalary,
          otAmount: otTotal,
          latePenalty: selectedEmp.latePenalty,
          advanceDeduction: selectedEmp.advanceDeduction,
          finalNet: selectedEmp.netSalary,
          paymentMethod: methodToSave,
          transferSlip
        }
      };

      const { start, end } = getDateRange();
      const newMetaRow = {
        id: data[0].id,
        user_id: selectedEmp.id,
        month: selectedMonth,
        period: periodKey,
        created_at: data[0].created_at,
        gross_amount: selectedEmp.grossSalary,
        ot_amount: otTotal,
        late_penalty: selectedEmp.latePenalty,
        advance_deduction: selectedEmp.advanceDeduction,
        net_amount: selectedEmp.netSalary,
        payment_method: methodToSave
      };
      const prevCov = payrollCoverageByEmp[selectedEmp.id];
      const nextCov = analyzePayrollCoverage(
        [newMetaRow, ...(prevCov?.allAnnotatedRecords || [])],
        selectedMonth,
        periodKey,
        toLocalDateStr(start.toISOString()),
        toLocalDateStr(end.toISOString())
      );
      const updatedCoverage = {
        ...payrollCoverageByEmp,
        [selectedEmp.id]: nextCov
      };

      setPaidRecords(updatedPaid);
      setPayrollCoverageByEmp(updatedCoverage);

      const cacheKey = `${currentShopId}_${selectedMonth}_${periodKey}`;
      if (payrollCache[cacheKey]) {
        payrollCache[cacheKey].paidRecords = updatedPaid;
        payrollCache[cacheKey].payrollCoverageByEmp = updatedCoverage;
      }
      // ล้างแคชงวดอื่นของร้านนี้กันสถานะจ่ายซ้ำ/ทับซ้อนไม่อัปเดตเมื่อสลับไปดูงวดเต็มเดือนหรือครึ่งเดือน
      clearShopPayrollCache(currentShopId, cacheKey);

      handleClosePayslipModal();
      showToast(
        methodToSave === 'cash'
          ? 'บันทึกการจ่ายเงินสดเรียบร้อยแล้ว'
          : 'บันทึกการโอนเงินเดือนและส่งสลิปเรียบร้อยแล้ว'
      );
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการบันทึกสลิป: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const fullTimeEmps = employees.filter((e) => e.employment_type !== 'part_time');
  const partTimeEmps = employees.filter((e) => e.employment_type === 'part_time');
  const currentTypeEmps = filterType === 'full_time' ? fullTimeEmps : partTimeEmps;

  // แยกกลุ่มตามสถานะความครอบคลุมช่วงวันที่
  const paidEmps = currentTypeEmps.filter((e) => !!paidRecords[e.id]);
  const coveredEmps = currentTypeEmps.filter(
    (e) => !paidRecords[e.id] && payrollCoverageByEmp[e.id]?.status === 'covered'
  );
  const partialEmps = currentTypeEmps.filter(
    (e) => !paidRecords[e.id] && payrollCoverageByEmp[e.id]?.status === 'partial'
  );
  // กลุ่มยังไม่จ่าย = ยังไม่ตรงรอบ และไม่ได้ถูกจ่ายรอบอื่นครอบคลุมครบ (รวมจ่ายบางส่วนไว้ให้ติดตามยอดต่อ)
  const pendingEmps = currentTypeEmps.filter(
    (e) => !paidRecords[e.id] && payrollCoverageByEmp[e.id]?.status !== 'covered'
  );
  const paidTransferEmps = paidEmps.filter(
    (e) => (paidRecords[e.id]?.paymentMethod || 'transfer') === 'transfer'
  );
  const paidCashEmps = paidEmps.filter(
    (e) => paidRecords[e.id]?.paymentMethod === 'cash'
  );

  let displayedEmps = currentTypeEmps;
  if (paymentStatusFilter === 'pending') {
    displayedEmps = pendingEmps;
  } else if (paymentStatusFilter === 'covered') {
    displayedEmps = coveredEmps;
  } else if (paymentStatusFilter === 'paid') {
    if (paymentMethodFilter === 'transfer') displayedEmps = paidTransferEmps;
    else if (paymentMethodFilter === 'cash') displayedEmps = paidCashEmps;
    else displayedEmps = paidEmps;
  }

  const totalCycleAmount = employees.reduce((sum, e) => {
    const paidInfo = paidRecords[e.id];
    return sum + (paidInfo ? paidInfo.finalNet : e.netSalary);
  }, 0);

  const totalPaidTransfer = Object.values(paidRecords)
    .filter((r) => (r.paymentMethod || 'transfer') === 'transfer')
    .reduce((sum, r) => sum + Number(r.finalNet || 0), 0);
  const totalPaidCash = Object.values(paidRecords)
    .filter((r) => r.paymentMethod === 'cash')
    .reduce((sum, r) => sum + Number(r.finalNet || 0), 0);
  const totalPaidAll = totalPaidTransfer + totalPaidCash;

  const currentPeriodLabel = selectedPeriod
    ? PAYROLL_PERIOD_OPTIONS.find((p) => p.key === selectedPeriod)?.label || 'เลือกรอบการจ่ายเงิน...'
    : 'เลือกรอบการจ่ายเงิน...';

  const { start: activeStart, end: activeEnd } = getDateRange();
  const activeStartStr = toLocalDateStr(activeStart.toISOString());
  const activeEndStr = toLocalDateStr(activeEnd.toISOString());
  const formatShortDate = (d) =>
    d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

  const isOtDateOutsideRange =
    otFormDate && (otFormDate < activeStartStr || otFormDate > activeEndStr);
  const otModalIsPaid = otModalEmp ? !!paidRecords[otModalEmp.id] : false;
  const otModalCoverage = otModalEmp ? payrollCoverageByEmp[otModalEmp.id] || null : null;
  const otModalPaidMethod = otModalEmp ? paidRecords[otModalEmp.id]?.paymentMethod : 'transfer';
  const otModalTotal = otModalEmp
    ? otModalIsPaid
      ? Number(paidRecords[otModalEmp.id]?.otAmount || 0)
      : Number(otModalEmp.otAmount || 0)
    : 0;

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      <div className="flex-1 pb-24 w-full">
        {/* Header สีเขียวทรงโค้ง เต็มจอ 100% ไม่ตัดคำบนมือถือ */}
        <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full">
          <div className="w-full max-w-7xl mx-auto space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              {/* แถวบน: ปุ่มย้อนกลับ + ชื่อหน้า & ชื่อร้าน */}
              <div className="flex items-center space-x-3 min-w-0 flex-1 text-left">
                <button
                  onClick={onBack}
                  className="w-10 h-10 bg-white/15 hover:bg-white/25 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
                >
                  <ArrowLeft size={20} />
                </button>
                <div className="min-w-0 flex-1 text-left">
                  <h1 className="font-extrabold text-base sm:text-lg lg:text-xl leading-snug text-left text-white">
                    ระบบคำนวณเงินเดือน
                  </h1>
                  <p className="text-xs text-emerald-100 font-light truncate text-left mt-0.5">
                    ร้าน : {selectedBranch?.shop_name || 'สาขาหลัก'}
                  </p>
                </div>
              </div>

              {/* แถวล่าง (บนมือถือ) / ด้านขวา (บนจอใหญ่): ปุ่มตารางสรุป / โหลดรูป */}
              <button
                type="button"
                disabled={!selectedPeriod}
                onClick={() => setShowReportModal(true)}
                className={`w-full sm:w-auto font-bold text-xs sm:text-sm px-4 py-2.5 rounded-2xl flex items-center justify-center space-x-1.5 shadow-md transition shrink-0 whitespace-nowrap ${
                  !selectedPeriod
                    ? 'bg-white/60 text-emerald-900/60 cursor-not-allowed'
                    : 'bg-white text-[#15803d] hover:bg-emerald-50 active:scale-95 cursor-pointer'
                }`}
              >
                <FileSpreadsheet size={16} className="shrink-0" />
                <span>ตารางสรุป / โหลดรูป</span>
              </button>
            </div>

            {/* แถบเลือกเดือน และ งวดการจ่าย */}
            <div className="grid grid-cols-2 gap-2.5 bg-[#0e5c2b]/80 backdrop-blur-md p-2 rounded-2xl text-xs sm:text-sm relative">
              <div className="relative flex items-center justify-between bg-[#0b4822] hover:bg-[#093d1c] px-3 py-2.5 rounded-xl text-white font-semibold border border-emerald-500/50 transition cursor-pointer overflow-hidden min-w-0">
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                  className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                />
                <span className="truncate text-xs sm:text-sm">{selectedMonth}</span>
                <Calendar size={15} className="text-emerald-200 shrink-0 ml-1 pointer-events-none" />
              </div>

              <div className="relative min-w-0">
                <button
                  type="button"
                  onClick={() => setShowPeriodDropdown(!showPeriodDropdown)}
                  className={`w-full flex items-center justify-between bg-[#0b4822] px-3 py-2.5 rounded-xl font-semibold border hover:bg-[#093d1c] transition cursor-pointer ${
                    !selectedPeriod
                      ? 'text-amber-100 border-amber-300/90'
                      : 'text-white border-emerald-500/50'
                  }`}
                >
                  <span className="truncate text-xs sm:text-sm">{currentPeriodLabel}</span>
                  <ChevronDown size={15} className="shrink-0 ml-1" />
                </button>

                {showPeriodDropdown && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowPeriodDropdown(false)}
                    />
                    <div className="absolute top-12 right-0 left-0 sm:left-auto sm:w-80 bg-[#1b4332] text-white rounded-2xl shadow-2xl z-30 border border-emerald-500/40 py-1.5 text-xs sm:text-sm font-medium max-h-72 overflow-y-auto text-left">
                      {PAYROLL_PERIOD_OPTIONS.map((opt, idx) => {
                        const showGroupHeader =
                          idx === 0 || PAYROLL_PERIOD_OPTIONS[idx - 1].group !== opt.group;
                        return (
                          <React.Fragment key={opt.key}>
                            {showGroupHeader && (
                              <div className="px-3.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300/80 border-t border-emerald-700/50 first:border-t-0">
                                {opt.group}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPeriod(opt.key);
                                setShowPeriodDropdown(false);
                              }}
                              className={`w-full text-left px-3.5 py-2 transition cursor-pointer ${
                                selectedPeriod === opt.key
                                  ? 'bg-[#2d6a4f] font-bold text-white'
                                  : 'text-emerald-100 hover:bg-[#2d6a4f]/50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>

            {selectedPeriod === 'custom' && (
              <div className="grid grid-cols-2 gap-2.5 bg-[#0b4822]/90 p-2.5 rounded-2xl border border-emerald-400/40 text-xs text-left">
                <div className="min-w-0">
                  <label className="text-[10px] text-emerald-200 font-semibold block mb-1">ตั้งแต่วันที่</label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setCustomStart(e.target.value);
                      setSelectedMonth(e.target.value.slice(0, 7));
                    }}
                    className="w-full min-w-0 box-border px-2.5 py-1.5 rounded-xl bg-white text-gray-800 font-mono font-bold text-xs focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="text-[10px] text-emerald-200 font-semibold block mb-1">ถึงวันที่</label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setCustomEnd(e.target.value);
                    }}
                    className="w-full min-w-0 box-border px-2.5 py-1.5 rounded-xl bg-white text-gray-800 font-mono font-bold text-xs focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-center space-x-1.5 text-[11px] sm:text-xs text-emerald-100 bg-white/10 py-1.5 px-3 rounded-xl">
              <CalendarRange size={13} className="text-emerald-200 shrink-0" />
              {selectedPeriod ? (
                <span>
                  ช่วงวันที่คำนวณ: <strong>{formatShortDate(activeStart)}</strong> – <strong>{formatShortDate(activeEnd)}</strong>
                </span>
              ) : (
                <span>กรุณาเลือกรอบการจ่ายเงินด้านบน เพื่อเริ่มคำนวณเงินเดือน</span>
              )}
            </div>
          </div>
        </div>

        {/* คอนเทนเนอร์หลักเต็มพื้นที่ Responsive */}
        <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4">
          {toastMessage && (
            <div className="p-3.5 bg-emerald-100 border border-emerald-300 text-[#15803d] rounded-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 shadow-sm">
              <CheckCircle2 size={18} className="shrink-0" />
              <span>{toastMessage}</span>
            </div>
          )}

          {loadError && (
            <div className="bg-red-50 border border-red-300 text-red-900 rounded-2xl p-3.5 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-left">
              <div className="flex items-start space-x-2">
                <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">พบปัญหาการโหลดข้อมูล</p>
                  <p className="text-red-800 mt-0.5">{loadError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadAllPayrollData}
                className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs shrink-0 transition cursor-pointer"
              >
                ลองโหลดใหม่
              </button>
            </div>
          )}

          {(!otTableReady || !payrollOtColReady || !payrollMethodColReady) && otSchemaNote && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-2xl p-3.5 text-xs flex items-start space-x-2.5 text-left">
              <AlertCircle size={17} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">ฐานข้อมูลระบบ OT / วิธีจ่ายเงินยังไม่พร้อมใช้งานครบ</p>
                <p className="text-amber-800 mt-0.5">{otSchemaNote}</p>
              </div>
            </div>
          )}

          {!selectedPeriod ? (
            <div className="bg-white rounded-3xl p-8 sm:p-10 shadow-sm border border-emerald-100 text-center space-y-3">
              <div className="w-12 h-12 bg-emerald-50 text-[#15803d] rounded-2xl flex items-center justify-center mx-auto">
                <Calendar size={24} />
              </div>
              <div>
                <h2 className="font-extrabold text-gray-800 text-base sm:text-lg">
                  กรุณาเลือกรอบการจ่ายเงิน
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                  เลือกรอบที่ต้องการคำนวณและจ่ายเงินด้านบน (ระบบจะจำรอบที่เลือกล่าสุดของร้านนี้ให้อัตโนมัติ)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPeriodDropdown(true)}
                className="px-5 py-2.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl text-xs sm:text-sm shadow-sm transition active:scale-95 cursor-pointer"
              >
                เลือกรอบการจ่ายเงิน
              </button>
            </div>
          ) : (
            <>
              {/* การ์ดสรุปยอดเงินรวม แยกยอดโอน / เงินสด */}
              <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-emerald-100/80 space-y-3 text-left">
                <div className="flex justify-between items-center gap-2">
                  <div>
                    <p className="text-xs sm:text-sm text-gray-500 font-medium">ยอดรวมรอบนี้</p>
                    <h2 className="text-2xl sm:text-3xl font-black text-[#15803d] font-mono mt-0.5">
                      ฿{totalCycleAmount.toFixed(2)}
                    </h2>
                  </div>
                  <div className="text-right">
                    <span className="text-xs text-gray-400 block font-medium">จ่ายแล้วในรอบนี้</span>
                    <span className="inline-block mt-1 px-3.5 py-1 bg-emerald-50 text-emerald-700 font-mono font-bold text-xs sm:text-sm rounded-full border border-emerald-200/60">
                      ฿{totalPaidAll.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-gray-100 text-xs">
                  <div className="bg-emerald-50/60 border border-emerald-100 rounded-2xl px-3 py-2 flex items-center justify-between gap-1.5 min-w-0">
                    <span className="flex items-center space-x-1 text-emerald-700 font-semibold truncate">
                      <CreditCard size={13} className="shrink-0" />
                      <span>โอนจ่าย</span>
                    </span>
                    <span className="font-mono font-bold text-emerald-800 shrink-0">
                      ฿{totalPaidTransfer.toFixed(2)}
                    </span>
                  </div>
                  <div className="bg-blue-50/60 border border-blue-100 rounded-2xl px-3 py-2 flex items-center justify-between gap-1.5 min-w-0">
                    <span className="flex items-center space-x-1 text-blue-700 font-semibold truncate">
                      <Banknote size={13} className="shrink-0" />
                      <span>เงินสด</span>
                    </span>
                    <span className="font-mono font-bold text-blue-800 shrink-0">
                      ฿{totalPaidCash.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* แถบตัวกรองประเภทพนักงาน + สถานะการจ่าย (แยกโอน / เงินสด) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
                <div className="grid grid-cols-2 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm">
                  <button
                    onClick={() => setFilterType('full_time')}
                    className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                      filterType === 'full_time' ? 'bg-emerald-50 text-[#15803d]' : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    ประจำ/รายวัน ({fullTimeEmps.length})
                  </button>
                  <button
                    onClick={() => setFilterType('part_time')}
                    className={`py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                      filterType === 'part_time' ? 'bg-emerald-50 text-[#15803d]' : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    พาร์ทไทม์/รายชม. ({partTimeEmps.length})
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex bg-gray-200/60 p-1.5 rounded-2xl text-xs font-semibold space-x-1">
                    <button
                      onClick={() => {
                        setPaymentStatusFilter('all');
                        setPaymentMethodFilter('all');
                      }}
                      className={`flex-1 py-2 rounded-xl transition cursor-pointer ${
                        paymentStatusFilter === 'all' ? 'bg-white text-gray-800 shadow-sm font-bold' : 'text-gray-500 hover:text-gray-700'
                      }`}
                    >
                      ทั้งหมด ({currentTypeEmps.length})
                    </button>
                    <button
                      onClick={() => {
                        setPaymentStatusFilter('pending');
                        setPaymentMethodFilter('all');
                      }}
                      className={`flex-1 py-2 rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer ${
                        paymentStatusFilter === 'pending' ? 'bg-amber-500 text-white shadow-sm font-bold' : 'text-amber-700 hover:bg-amber-100/50'
                      }`}
                    >
                      <Clock size={13} />
                      <span>ยังไม่จ่าย ({pendingEmps.length})</span>
                    </button>
                    <button
                      onClick={() => setPaymentStatusFilter('paid')}
                      className={`flex-1 py-2 rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer ${
                        paymentStatusFilter === 'paid' ? 'bg-[#15803d] text-white shadow-sm font-bold' : 'text-emerald-700 hover:bg-emerald-100/50'
                      }`}
                    >
                      <CheckCircle2 size={13} />
                      <span>จ่ายแล้ว ({paidEmps.length})</span>
                    </button>
                  </div>

                  {paymentStatusFilter === 'paid' && (
                    <div className="flex bg-white p-1 rounded-2xl border border-gray-200 text-xs font-semibold space-x-1">
                      <button
                        type="button"
                        onClick={() => setPaymentMethodFilter('all')}
                        className={`flex-1 py-1.5 rounded-xl transition cursor-pointer ${
                          paymentMethodFilter === 'all' ? 'bg-gray-100 text-gray-800 font-bold' : 'text-gray-400 hover:text-gray-600'
                        }`}
                      >
                        ทุกแบบ ({paidEmps.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethodFilter('transfer')}
                        className={`flex-1 py-1.5 rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer ${
                          paymentMethodFilter === 'transfer' ? 'bg-emerald-50 text-[#15803d] font-bold border border-emerald-200' : 'text-emerald-700/80 hover:bg-emerald-50/50'
                        }`}
                      >
                        <CreditCard size={12} />
                        <span>โอน ({paidTransferEmps.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethodFilter('cash')}
                        className={`flex-1 py-1.5 rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer ${
                          paymentMethodFilter === 'cash' ? 'bg-blue-50 text-blue-700 font-bold border border-blue-200' : 'text-blue-700/80 hover:bg-blue-50/50'
                        }`}
                      >
                        <Banknote size={12} />
                        <span>เงินสด ({paidCashEmps.length})</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* แถบแจ้งเตือนเมื่อพบพนักงานที่มีการจ่ายรอบอื่นครอบคลุมช่วงวันที่นี้แล้ว / ทับซ้อนบางส่วน */}
              {!loading && (coveredEmps.length > 0 || paymentStatusFilter === 'covered') && (
                <div className="bg-indigo-50 border border-indigo-200 text-indigo-950 rounded-2xl p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-left">
                  <div className="flex items-start space-x-2 min-w-0">
                    <Layers size={16} className="text-indigo-600 shrink-0 mt-0.5" />
                    <p className="leading-snug">
                      <strong className="block">
                        จ่ายครบในรอบอื่นแล้ว {coveredEmps.length} คน
                      </strong>
                      <span className="block text-[11px] opacity-80 mt-0.5">
                        แยกออกจาก &ldquo;ยังไม่จ่าย&rdquo; เพื่อกันจ่ายซ้ำ
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentStatusFilter((prev) => (prev === 'covered' ? 'all' : 'covered'))
                    }
                    className={`px-3 py-1.5 rounded-xl font-bold text-xs shrink-0 transition cursor-pointer ${
                      paymentStatusFilter === 'covered'
                        ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                        : 'bg-white text-indigo-700 border border-indigo-300 hover:bg-indigo-100'
                    }`}
                  >
                    {paymentStatusFilter === 'covered'
                      ? 'แสดงทั้งหมด'
                      : `ดูรายชื่อ (${coveredEmps.length})`}
                  </button>
                </div>
              )}

              {!loading && partialEmps.length > 0 && paymentStatusFilter !== 'paid' && paymentStatusFilter !== 'covered' && (
                <div className="bg-orange-50 border border-orange-200 text-orange-950 rounded-2xl p-3 sm:px-4 flex items-start space-x-2 text-xs text-left">
                  <AlertTriangle size={16} className="text-orange-600 shrink-0 mt-0.5" />
                  <p className="leading-snug">
                    พบพนักงาน <strong>{partialEmps.length} คน</strong> ที่เคยจ่ายเงินบางวันทับซ้อนกับรอบนี้ไปแล้ว
                    กรุณาตรวจสอบรายละเอียดในแต่ละการ์ดก่อนกดยืนยันจ่ายเพิ่ม
                  </p>
                </div>
              )}

              {/* รายการพนักงาน */}
              <div className="pt-1">
                {loading ? (
                  <div className="text-center py-12 text-xs sm:text-sm text-gray-400">กำลังคำนวณเงินเดือนจากฐานข้อมูล...</div>
                ) : displayedEmps.length === 0 ? (
                  <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
                    {paymentStatusFilter === 'pending'
                      ? coveredEmps.length > 0
                        ? 'ไม่มีรายการที่ยังไม่จ่าย (พนักงานในหมวดนี้มีการจ่ายครอบคลุมในรอบอื่นแล้ว)'
                        : 'ไม่มีรายการที่รอจ่ายเงิน'
                      : paymentStatusFilter === 'covered'
                      ? 'ไม่มีรายการที่มีการจ่ายรอบอื่นครอบคลุมช่วงวันที่นี้'
                      : paymentStatusFilter === 'paid'
                      ? paymentMethodFilter === 'cash'
                        ? 'ยังไม่มีรายการที่จ่ายด้วยเงินสดในรอบนี้'
                        : paymentMethodFilter === 'transfer'
                        ? 'ยังไม่มีรายการที่โอนจ่ายแล้วในรอบนี้'
                        : 'ยังไม่มีรายการที่จ่ายเงินแล้วในรอบนี้'
                      : 'ไม่พบรายชื่อพนักงานในหมวดนี้'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                    {displayedEmps.map((emp) => {
                      const paidData = paidRecords[emp.id];
                      const cov = payrollCoverageByEmp[emp.id] || null;
                      const isPaid = !!paidData;
                      const isPaidCash = isPaid && paidData.paymentMethod === 'cash';
                      const isCovered = !isPaid && cov?.status === 'covered';
                      const isPartial = !isPaid && cov?.status === 'partial';

                      const grossShow = isPaid ? Number(paidData.grossAmount ?? 0) : Number(emp.grossSalary || 0);
                      const lateShow = isPaid ? Number(paidData.latePenalty ?? 0) : Number(emp.latePenalty || 0);
                      const advanceShow = isPaid ? Number(paidData.advanceDeduction ?? 0) : Number(emp.advanceDeduction || 0);
                      const otShow = isPaid ? Number(paidData.otAmount || 0) : Number(emp.otAmount || 0);
                      const netShow = isPaid ? Number(paidData.finalNet || 0) : Number(emp.netSalary || 0);
                      const otCount = emp.otEntries?.length || 0;
                      const isEmpPartTime = emp.employment_type === 'part_time';

                      return (
                        <div
                          key={emp.id}
                          className={`bg-white rounded-3xl p-4 sm:p-5 shadow-sm border transition relative overflow-hidden flex flex-col justify-between text-left ${
                            isPaid
                              ? isPaidCash
                                ? 'border-blue-500 ring-1 ring-blue-500/30'
                                : 'border-emerald-500 ring-1 ring-emerald-500/30'
                              : isCovered
                              ? 'border-indigo-400 ring-1 ring-indigo-400/30'
                              : isPartial
                              ? 'border-orange-400 ring-1 ring-orange-400/30'
                              : 'border-gray-100'
                          }`}
                        >
                          {isPaid ? (
                            isPaidCash ? (
                              <div className="absolute top-0 right-0 bg-blue-600 text-white text-[10px] sm:text-xs font-bold px-3.5 py-1 rounded-bl-2xl flex items-center space-x-1 shadow-sm">
                                <Banknote size={13} />
                                <span>จ่ายเงินสดแล้ว</span>
                              </div>
                            ) : (
                              <div className="absolute top-0 right-0 bg-[#15803d] text-white text-[10px] sm:text-xs font-bold px-3.5 py-1 rounded-bl-2xl flex items-center space-x-1 shadow-sm">
                                <Check size={13} />
                                <span>โอนแล้ว</span>
                              </div>
                            )
                          ) : isCovered ? (
                            <div className="absolute top-0 right-0 bg-indigo-600 text-white text-[10px] sm:text-xs font-bold px-3.5 py-1 rounded-bl-2xl flex items-center space-x-1 shadow-sm">
                              <Layers size={13} />
                              <span>จ่ายรอบอื่นแล้ว</span>
                            </div>
                          ) : isPartial ? (
                            <div className="absolute top-0 right-0 bg-orange-500 text-white text-[10px] sm:text-xs font-bold px-3.5 py-1 rounded-bl-2xl flex items-center space-x-1 shadow-sm">
                              <AlertTriangle size={13} />
                              <span>จ่ายบางส่วน</span>
                            </div>
                          ) : (
                            <div className="absolute top-0 right-0 bg-amber-500 text-white text-[10px] sm:text-xs font-bold px-3.5 py-1 rounded-bl-2xl flex items-center space-x-1 shadow-sm">
                              <Clock size={13} />
                              <span>ยังไม่จ่าย</span>
                            </div>
                          )}

                          <div>
                            <div className="flex justify-between items-start pt-1 gap-2">
                              <div className="flex items-center space-x-3.5 min-w-0">
                                <div className="w-11 h-11 sm:w-12 sm:h-12 bg-gray-100 text-gray-400 rounded-full flex items-center justify-center font-bold text-base sm:text-lg border overflow-hidden shrink-0">
                                  {emp.avatar_url ? (
                                    <img src={emp.avatar_url} alt={emp.name} className="w-full h-full object-cover" />
                                  ) : (
                                    <span>{emp.name ? emp.name.charAt(0) : 'U'}</span>
                                  )}
                                </div>

                                <div className="min-w-0 text-left">
                                  <h3 className="font-bold text-gray-800 text-sm sm:text-base truncate">{emp.name}</h3>
                                  <p className="text-[11px] sm:text-xs text-gray-500 font-medium">
                                    {isEmpPartTime
                                      ? `ทำงาน ${emp.hoursWorked} ชม. (${emp.daysWorked} วัน) | สาย ${emp.lateMinutes} นาที`
                                      : `ทำงาน ${emp.daysWorked} วัน | สาย ${emp.lateMinutes} นาที`}
                                  </p>
                                  {isEmpPartTime && emp.incompleteShifts > 0 && (
                                    <p className="text-[10px] text-amber-600 font-semibold mt-0.5">
                                      • มี {emp.incompleteShifts} กะที่ยังไม่ลงเวลาออกงาน
                                    </p>
                                  )}
                                  {isEmpPartTime && emp.invalidShifts > 0 && (
                                    <p className="text-[10px] text-red-600 font-semibold mt-0.5">
                                      • มี {emp.invalidShifts} กะที่เวลาออกน้อยกว่าเวลาเข้า กรุณาตรวจสอบ
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="text-right pt-3 shrink-0">
                                <span className="text-[10px] sm:text-xs text-gray-400 block">
                                  {isPaid
                                    ? isPaidCash
                                      ? 'จ่ายเงินสดจริง'
                                      : 'ยอดโอนจริง'
                                    : isCovered
                                    ? 'ประมาณการช่วงนี้'
                                    : 'รับสุทธิ'}
                                </span>
                                <span
                                  className={`text-lg sm:text-xl font-black font-mono ${
                                    isCovered ? 'text-indigo-700' : 'text-[#15803d]'
                                  }`}
                                >
                                  ฿{netShow.toFixed(2)}
                                </span>
                              </div>
                            </div>

                            <div className="mt-3 pt-2.5 border-t border-gray-50 text-xs sm:text-sm space-y-1">
                              <div className="flex justify-between text-gray-600">
                                <span className="text-gray-400">
                                  ค่าจ้างรวม{' '}
                                  <span className="text-[10px] sm:text-xs">
                                    ({isEmpPartTime ? `ชม.ละ ฿${emp.salary_rate || 0}` : `วันละ ฿${emp.salary_rate || 0}`})
                                  </span>
                                </span>
                                <span className="font-semibold text-gray-700">฿{grossShow.toFixed(2)}</span>
                              </div>

                              {otShow > 0 && (
                                <div className="flex justify-between text-teal-700 font-medium">
                                  <span>
                                    ค่าล่วงเวลา (OT)
                                    {!isPaid && otCount > 0 ? ` (${otCount} รายการ)` : ''}
                                  </span>
                                  <span className="font-mono font-bold">+฿{otShow.toFixed(2)}</span>
                                </div>
                              )}

                              {lateShow > 0 && (
                                <div className="flex justify-between text-red-600 font-medium">
                                  <span>หักมาสาย{!isPaid ? ` (${emp.lateMinutes} นาที)` : ''}</span>
                                  <span>-฿{lateShow.toFixed(2)}</span>
                                </div>
                              )}

                              {advanceShow > 0 && (
                                <div className="flex justify-between text-orange-600 font-medium">
                                  <span>หักเบิกล่วงหน้า (อนุมัติแล้ว)</span>
                                  <span>-฿{advanceShow.toFixed(2)}</span>
                                </div>
                              )}
                            </div>

                            {/* กล่องแจ้งรายละเอียดรอบอื่นที่เคยจ่ายทับซ้อน */}
                            {(isCovered || isPartial) && (cov?.overlapRecords || []).length > 0 && (
                              <div
                                className={`mt-3 p-2.5 rounded-2xl border text-[11px] space-y-1.5 ${
                                  isCovered
                                    ? 'bg-indigo-50/80 border-indigo-200 text-indigo-950'
                                    : 'bg-orange-50/80 border-orange-200 text-orange-950'
                                }`}
                              >
                                <p className="font-bold flex items-center space-x-1">
                                  {isCovered ? (
                                    <>
                                      <Layers size={12} className="text-indigo-600 shrink-0" />
                                      <span>มีรายการจ่ายครอบคลุมช่วงวันที่นี้ครบแล้ว:</span>
                                    </>
                                  ) : (
                                    <>
                                      <AlertTriangle size={12} className="text-orange-600 shrink-0" />
                                      <span>
                                        ทับซ้อนแล้ว {cov.coveredDays}/{cov.totalTargetDays} วัน จากรายการ:
                                      </span>
                                    </>
                                  )}
                                </p>
                                {cov.overlapRecords.map((rec) => {
                                  const recIsCash = rec.paymentMethod === 'cash';
                                  return (
                                    <div
                                      key={rec.id}
                                      className="flex items-center justify-between gap-2 bg-white/80 rounded-xl px-2 py-1 border border-black/5"
                                    >
                                      <span className="truncate font-medium text-gray-800">
                                        {rec.periodLabel}{' '}
                                        <span
                                          className={`font-bold ${
                                            recIsCash ? 'text-blue-700' : 'text-emerald-700'
                                          }`}
                                        >
                                          ({recIsCash ? 'เงินสด' : 'โอน'})
                                        </span>
                                      </span>
                                      <span className="font-mono font-bold shrink-0 text-gray-900">
                                        ฿{Number(rec.net_amount || 0).toFixed(2)}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* ปุ่มจัดการรายบุคคล + ปุ่มจัดการ OT + ปุ่มดูรูปสลิป */}
                          <div className="mt-4 space-y-2">
                            <div className="flex items-center gap-2">
                              {isPaid ? (
                                <button
                                  onClick={() => handleOpenModal(emp)}
                                  className={`flex-1 py-2.5 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 border transition cursor-pointer ${
                                    isPaidCash ? 'border-blue-200' : 'border-gray-200'
                                  }`}
                                >
                                  {isPaidCash ? (
                                    <Banknote size={16} className="text-blue-700" />
                                  ) : (
                                    <FileText size={16} className="text-emerald-700" />
                                  )}
                                  <span>{isPaidCash ? 'ดูใบจ่ายเงินสด' : 'ดูสลิปย้อนหลัง'}</span>
                                </button>
                              ) : isCovered ? (
                                <button
                                  onClick={() => handleOpenModal(emp)}
                                  className="flex-1 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 border border-indigo-200 transition active:scale-[0.98] cursor-pointer"
                                >
                                  <Layers size={16} />
                                  <span>ตรวจสอบ (จ่ายรอบอื่นแล้ว)</span>
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleOpenModal(emp)}
                                  className={`flex-1 py-2.5 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 border transition active:scale-[0.98] cursor-pointer ${
                                    isPartial
                                      ? 'bg-orange-50 hover:bg-orange-100 text-orange-700 border-orange-200'
                                      : 'bg-emerald-50 hover:bg-emerald-100 text-[#15803d] border-emerald-200/80'
                                  }`}
                                >
                                  <Banknote size={17} />
                                  <span>ตรวจสอบรายละเอียด</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handlePreviewPayslipImage(emp)}
                                title="ดูตัวอย่างรูปสลิปเงินเดือนก่อนบันทึก"
                                className="py-2.5 px-3.5 bg-white hover:bg-emerald-50 text-[#15803d] font-bold rounded-2xl text-xs flex items-center justify-center space-x-1 border border-emerald-200 shadow-2xs transition active:scale-95 cursor-pointer shrink-0"
                              >
                                <Download size={16} />
                                <span className="hidden sm:inline">ดูรูปข้อมูลเงินเดือน</span>
                              </button>
                            </div>

                            {!isPaid ? (
                              <button
                                type="button"
                                onClick={() => handleOpenOtModal(emp)}
                                className="w-full py-2 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold rounded-2xl text-xs flex items-center justify-center space-x-1.5 border border-teal-200/80 transition active:scale-[0.98] cursor-pointer"
                              >
                                <Plus size={14} className="shrink-0" />
                                <span>
                                  {otCount > 0
                                    ? `จัดการค่าโอที (${otCount} รายการ • ฿${otShow.toFixed(2)})`
                                    : 'เพิ่มค่าโอที'}
                                </span>
                              </button>
                            ) : (
                              (otShow > 0 || otCount > 0) && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenOtModal(emp)}
                                  className="w-full py-2 bg-teal-50/60 hover:bg-teal-50 text-teal-800 font-semibold rounded-2xl text-xs flex items-center justify-center space-x-1.5 border border-teal-100 transition cursor-pointer"
                                >
                                  <Calendar size={13} className="shrink-0" />
                                  <span>
                                    ดูรายการ OT ({otCount} รายการ • ฿{otShow.toFixed(2)})
                                  </span>
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Modal 1: สลิปและยืนยันจ่ายเงิน */}
      <PayrollPayslipModal
        isOpen={showPayslipModal}
        onClose={handleClosePayslipModal}
        selectedEmp={selectedEmp}
        paidData={selectedEmp ? paidRecords[selectedEmp.id] : null}
        overlapInfo={selectedEmp ? payrollCoverageByEmp[selectedEmp.id] || null : null}
        activeStart={activeStart}
        activeEnd={activeEnd}
        transferSlip={transferSlip}
        paymentMethod={selectedPaymentMethod}
        onPaymentMethodChange={setSelectedPaymentMethod}
        onSlipUpload={handleSlipUpload}
        onClearSlip={() => setTransferSlip(null)}
        onDownloadQR={handleDownloadQR}
        onConfirmPayment={handleConfirmPayment}
        onPreviewPayslipImage={handlePreviewPayslipImage}
        onOpenOtModal={handleOpenOtModal}
        isSaving={isSaving}
      />

      {/* Modal 2: ตารางสรุปเสมือน Excel (รายเดือน & รายปี) + ดาวน์โหลดรูปภาพ */}
      <PayrollSummaryReportModal
        isOpen={showReportModal}
        onClose={() => setShowReportModal(false)}
        selectedBranch={selectedBranch}
        selectedMonth={selectedMonth}
        currentPeriodLabel={currentPeriodLabel}
        employees={employees}
        paidRecords={paidRecords}
        payrollCoverageByEmp={payrollCoverageByEmp}
      />

      {/* Modal 3: แสดงตัวอย่างรูปภาพสลิปเงินเดือนก่อนบันทึก */}
      <PayslipImagePreviewModal
        isOpen={!!previewSlipData}
        onClose={() => setPreviewSlipData(null)}
        imageDataUrl={previewSlipData?.dataUrl}
        fileName={previewSlipData?.fileName}
        empName={previewSlipData?.empName}
      />

      {/* Modal 4: เพิ่ม / จัดการค่าโอที (OT) รายวัน */}
      {otModalEmp && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-[60] animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-t-4xl sm:rounded-4xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden text-left">
            <div className="p-4 px-5 border-b flex items-center justify-between gap-2 bg-white shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-gray-800 text-base truncate">
                  {otModalIsPaid ? 'รายการค่าโอที' : 'เพิ่ม / จัดการค่าโอที'}
                </h3>
                <p className="text-xs text-teal-700 font-semibold truncate">
                  {otModalEmp.name} • รอบ {formatShortDate(activeStart)} – {formatShortDate(activeEnd)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseOtModal}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm flex-1">
              {/* สรุปยอดรวม OT ของรอบนี้ */}
              <div className="bg-teal-50 border border-teal-200 rounded-2xl p-3.5 flex items-center justify-between">
                <span className="text-teal-800 font-bold">ยอดรวม OT รอบนี้</span>
                <span className="text-xl font-black text-[#15803d] font-mono">
                  +฿{otModalTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              {!otModalIsPaid && otModalCoverage?.status === 'covered' && (
                <div className="bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-2xl p-3 text-xs flex items-start space-x-2">
                  <Layers size={15} className="text-indigo-600 shrink-0 mt-0.5" />
                  <p className="leading-snug">
                    หมายเหตุ: ช่วงวันที่นี้มีรายการจ่ายครอบคลุมในรอบอื่นแล้ว การเพิ่ม/ลบ OT ตอนนี้จะไม่แก้ยอดสลิปเก่าที่บันทึกไปแล้ว
                  </p>
                </div>
              )}

              {/* แถบแจ้งเตือนสถานะบันทึก / ลบ ทันทีภายในหน้าต่างนี้ */}
              {otFeedback && (
                <div
                  className={`rounded-2xl p-3 border text-xs font-bold flex items-start space-x-2 ${
                    otFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-300 text-[#15803d]'
                      : otFeedback.type === 'error'
                      ? 'bg-red-50 border-red-300 text-red-700'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                  }`}
                >
                  {otFeedback.type === 'success' ? (
                    <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  )}
                  <span className="leading-snug">{otFeedback.text}</span>
                </div>
              )}

              {/* ฟอร์มเพิ่มค่า OT (แสดงเฉพาะงวดที่ยังไม่จ่ายเงิน) */}
              {!otModalIsPaid ? (
                <form
                  onSubmit={handleAddOtEntry}
                  className="bg-gray-50 border border-gray-200 rounded-2xl p-4 space-y-3"
                >
                  <p className="font-bold text-gray-800 text-xs sm:text-sm">เพิ่มรายการ OT ใหม่</p>

                  {!otTableReady && (
                    <div className="bg-amber-50 border border-amber-300 text-amber-800 rounded-xl p-2.5 text-[11px]">
                      {otSchemaNote || 'ยังไม่พบตาราง ot_entries ใน Supabase'}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">วันที่ *</label>
                      <input
                        type="date"
                        value={otFormDate}
                        onChange={(e) => setOtFormDate(e.target.value)}
                        className="w-full min-w-0 max-w-full p-2.5 border border-gray-300 rounded-xl bg-white font-semibold focus:outline-none focus:border-teal-600 box-border appearance-none"
                        required
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">จำนวนเงิน (บาท) *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        inputMode="decimal"
                        placeholder="เช่น 200"
                        value={otFormAmount}
                        onChange={(e) => setOtFormAmount(e.target.value)}
                        className="w-full p-2.5 border border-gray-300 rounded-xl bg-white font-mono font-bold text-gray-800 focus:outline-none focus:border-teal-600 box-border"
                        required
                      />
                    </div>
                  </div>

                  {isOtDateOutsideRange && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">
                      วันที่เลือกอยู่นอกรอบที่แสดงอยู่ (ระบบจะบันทึกไว้ตามวันที่เลือก และจะรวมยอดเมื่อเปิดรอบนั้น)
                    </p>
                  )}

                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 mb-1">หมายเหตุ (ไม่บังคับ)</label>
                    <input
                      type="text"
                      placeholder="เช่น อยู่ช่วยปิดร้าน, กะเสริม"
                      value={otFormNote}
                      onChange={(e) => setOtFormNote(e.target.value)}
                      className="w-full p-2.5 border border-gray-300 rounded-xl bg-white focus:outline-none focus:border-teal-600 box-border"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingOt || !otTableReady}
                    className="w-full py-2.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-xl shadow-sm transition flex items-center justify-center space-x-1.5 cursor-pointer"
                  >
                    {savingOt ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>กำลังบันทึก...</span>
                      </>
                    ) : (
                      <>
                        <Plus size={16} />
                        <span>บันทึกค่า OT</span>
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <div className={`border rounded-2xl p-3 text-xs font-medium ${
                  otModalPaidMethod === 'cash'
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}>
                  งวดนี้ยืนยันจ่ายเงินเรียบร้อยแล้ว ({otModalPaidMethod === 'cash' ? 'เงินสด' : 'โอนเงิน'}) แสดงข้อมูล OT ย้อนหลังเท่านั้น
                </div>
              )}

              {/* รายการ OT ในรอบนี้ */}
              <div className="space-y-2">
                <p className="font-bold text-gray-700 text-xs">
                  รายการ OT ในรอบนี้ ({(otModalEmp.otEntries || []).length} รายการ)
                </p>

                {(otModalEmp.otEntries || []).length === 0 ? (
                  <div className="bg-gray-50 border border-dashed border-gray-200 rounded-2xl py-6 text-center text-xs text-gray-400">
                    ยังไม่มีรายการ OT ในรอบนี้
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(otModalEmp.otEntries || []).map((entry) => {
                      const isNew = entry.id === lastAddedOtId;
                      return (
                        <div
                          key={entry.id}
                          className={`rounded-2xl p-3 flex items-center justify-between gap-2 border transition ${
                            isNew
                              ? 'bg-emerald-50 border-emerald-400 ring-1 ring-emerald-300'
                              : 'bg-white border-gray-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center space-x-1.5">
                              <p className="font-bold text-gray-800 text-xs sm:text-sm">
                                {formatThaiDate(entry.ot_date)}
                              </p>
                              {isNew && (
                                <span className="px-1.5 py-0.5 text-[9px] font-bold bg-[#15803d] text-white rounded-full">
                                  เพิ่งเพิ่ม
                                </span>
                              )}
                            </div>
                            {entry.note && (
                              <p className="text-[11px] text-gray-500 truncate">{entry.note}</p>
                            )}
                          </div>
                          <div className="flex items-center space-x-2 shrink-0">
                            <span className="font-mono font-black text-[#15803d] text-sm">
                              +฿{Number(entry.amount || 0).toFixed(2)}
                            </span>
                            {!otModalIsPaid && (
                              <button
                                type="button"
                                onClick={() => handleDeleteOtEntry(entry)}
                                disabled={deletingOtId === entry.id}
                                title="ลบรายการนี้"
                                className="w-8 h-8 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl flex items-center justify-center transition cursor-pointer disabled:opacity-50"
                              >
                                {deletingOtId === entry.id ? (
                                  <Loader2 size={14} className="animate-spin" />
                                ) : (
                                  <Trash2 size={14} />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 bg-gray-50 border-t shrink-0">
              <button
                type="button"
                onClick={handleCloseOtModal}
                className="w-full py-2.5 bg-gray-200 hover:bg-gray-300 text-gray-700 font-bold rounded-2xl text-xs sm:text-sm transition cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-white/95 backdrop-blur-md rounded-[28px] shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          onClick={() => onTabChange && onTabChange('home')}
          className="flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          onClick={() => onTabChange && onTabChange('employees')}
          className="flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Users size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">พนักงาน</span>
        </button>

        <button className="flex flex-col items-center py-1.5 px-4 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer">
          <Calculator size={20} className="text-[#15803d]" />
          <span className="text-[10px] mt-0.5">เงินเดือน</span>
        </button>

        <button
          onClick={() => onTabChange && onTabChange('settings')}
          className="flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Settings size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">ตั้งค่า</span>
        </button>
      </div>
    </div>
  );
}