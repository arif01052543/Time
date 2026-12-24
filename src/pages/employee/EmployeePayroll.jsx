import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, Calendar, Clock, CheckCircle2,
  Banknote, CreditCard, FileText, X, ChevronDown, ChevronUp,
  Home, Wallet, User, ChevronRight, FileCheck, Eye, Download,
  TrendingUp, Layers, AlertTriangle, History, Loader2
} from 'lucide-react';
import {
  PAYROLL_PERIOD_OPTIONS,
  calculateLateMinutes,
  calculateEntryHours,
  toLocalDateStr,
  formatThaiDate,
  getPeriodLabel,
  getPeriodDateStrings,
  getMonthsInRange,
  analyzePayrollCoverage,
  generateEmployeePayslipDataUrl,
  downloadDataUrl
} from '../admin/payroll/payrollHelpers';
import PayslipImagePreviewModal from '../admin/payroll/PayslipImagePreviewModal';

const DAILY_PAGE_SIZE = 7;

// แคชข้อมูลชั่วคราวในหน่วยความจำ เพื่อให้เปิดหน้าหรือสลับแท็บกลับมาแสดงผลได้ทันที
const empPayrollCache = {};

// อ่านและจำรอบการจ่ายเงินล่าสุดแยกตามพนักงานและร้าน (ไม่จำรอบกำหนดเองเพื่อกันเผลอใช้วันที่เก่า)
const getEmpPeriodStorageKey = (userId, shopId) =>
  `payroll_last_period_emp_${userId || 'unknown'}_${shopId || 'all'}`;

const readSavedEmpPeriod = (userId, shopId) => {
  if (!userId || typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(getEmpPeriodStorageKey(userId, shopId));
    if (saved && PAYROLL_PERIOD_OPTIONS.some((p) => p.key === saved && p.key !== 'custom')) {
      return saved;
    }
  } catch {}
  return '';
};

const saveEmpPeriod = (userId, shopId, period) => {
  if (!userId || !period || period === 'custom' || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getEmpPeriodStorageKey(userId, shopId), period);
  } catch {}
};

// คืนค่าเดือนก่อนหน้า (YYYY-MM) เพื่อรองรับช่วงวันที่กำหนดเองที่พาดข้ามเดือน
const getPrevMonthStr = (dateStr) => {
  if (!dateStr || dateStr.length < 7) return '';
  const [y, m] = dateStr.slice(0, 7).split('-').map(Number);
  const prev = new Date(y, m - 2, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
};

const formatShiftTimeDisplay = (val) => {
  if (!val) return '';
  return String(val).trim().slice(0, 5);
};

const RELATION_RANK = { exact: 0, covered: 1, partial: 2, other: 3 };

const getRelationBadge = (relation) => {
  if (relation === 'exact') {
    return {
      text: 'ตรงงวดที่ดู',
      className: 'bg-emerald-100 text-emerald-800 border border-emerald-200'
    };
  }
  if (relation === 'covered') {
    return {
      text: 'ครอบคลุมช่วงนี้',
      className: 'bg-indigo-100 text-indigo-800 border border-indigo-200'
    };
  }
  if (relation === 'partial') {
    return {
      text: 'ทับซ้อนบางวัน',
      className: 'bg-orange-100 text-orange-800 border border-orange-200'
    };
  }
  return {
    text: 'รอบอื่นในเดือนนี้',
    className: 'bg-gray-200/80 text-gray-700 border border-gray-300'
  };
};

export default function EmployeePayroll({ currentUser, selectedBranch, onBack, onTabChange }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [shopInfo, setShopInfo] = useState(selectedBranch || currentUser?.shops || null);
  const [shopLoadFailed, setShopLoadFailed] = useState(false);

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  const empType = String(currentUser?.employment_type || '').toLowerCase().trim();
  const isPartTime =
    empType === 'part_time' ||
    empType === 'part-time' ||
    empType === 'parttime' ||
    empType === 'hourly' ||
    empType.includes('พาร์ทไทม์') ||
    empType.includes('ชั่วโมง');

  const targetShopId =
    selectedBranch?.id || currentUser?.shop_id || shopInfo?.id || currentUser?.shops?.id || '';
  const periodScopeKey = `${currentUser?.id || ''}_${targetShopId || 'all'}`;

  const [periodState, setPeriodState] = useState(() => ({
    scopeKey: periodScopeKey,
    period: readSavedEmpPeriod(currentUser?.id, targetShopId)
  }));
  const selectedPeriod =
    periodState.scopeKey === periodScopeKey
      ? periodState.period
      : readSavedEmpPeriod(currentUser?.id, targetShopId);

  const setSelectedPeriod = (nextPeriod) => {
    const value = typeof nextPeriod === 'function' ? nextPeriod(selectedPeriod) : nextPeriod;
    setPeriodState({ scopeKey: periodScopeKey, period: value });
    saveEmpPeriod(currentUser?.id, targetShopId, value);
  };

  const [customStartDate, setCustomStartDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEndDate, setCustomEndDate] = useState(() => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  });

  const [showPeriodDropdown, setShowPeriodDropdown] = useState(false);
  const periodDropdownRef = useRef(null);
  const fetchRequestIdRef = useRef(0);

  const currentPeriodLabel = selectedPeriod
    ? PAYROLL_PERIOD_OPTIONS.find((p) => p.key === selectedPeriod)?.label || 'เลือกรอบการจ่ายเงิน...'
    : 'เลือกรอบการจ่ายเงิน...';

  const handleMonthChange = (newMonth) => {
    if (!newMonth || !/^\d{4}-\d{2}$/.test(newMonth)) return;
    setSelectedMonth(newMonth);
    const [y, m] = newMonth.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    setCustomStartDate(`${newMonth}-01`);
    setCustomEndDate(`${newMonth}-${String(lastDay).padStart(2, '0')}`);
  };

  // ปิด dropdown เมื่อคลิกข้างนอก
  useEffect(() => {
    if (!showPeriodDropdown) return;
    const handleOutsideClick = (event) => {
      if (periodDropdownRef.current && !periodDropdownRef.current.contains(event.target)) {
        setShowPeriodDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showPeriodDropdown]);

  // ซิงก์ชื่อร้านจาก props หรือดึงจากฐานข้อมูลถ้ายังไม่มี
  useEffect(() => {
    if (selectedBranch?.shop_name) {
      setShopInfo(selectedBranch);
      setShopLoadFailed(false);
      return;
    }

    const shopId = selectedBranch?.id || currentUser?.shop_id || currentUser?.shops?.id;
    if (!shopId || shopInfo?.shop_name) return;

    let isCancelled = false;
    setActiveShopId(shopId);
    supabase
      .from('shops')
      .select('id, shop_name')
      .eq('id', shopId)
      .single()
      .then(({ data, error }) => {
        if (isCancelled) return;
        if (!error && data) {
          setShopInfo(data);
          setShopLoadFailed(false);
        } else {
          setShopLoadFailed(true);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [currentUser?.shop_id, currentUser?.shops?.id, selectedBranch?.id, selectedBranch?.shop_name, shopInfo?.shop_name]);

  // ตัวเลขสรุปการทำงานและเงินเดือน
  const [daysWorked, setDaysWorked] = useState(0);
  const [hoursWorked, setHoursWorked] = useState(0);
  const [incompleteShifts, setIncompleteShifts] = useState(0);
  const [leaveDays, setLeaveDays] = useState(0);
  const [lateMinutes, setLateMinutes] = useState(0);
  const [latePenalty, setLatePenalty] = useState(0);
  const [advanceAmount, setAdvanceAmount] = useState(0);
  const [otEntries, setOtEntries] = useState([]);
  const [otAmount, setOtAmount] = useState(0);
  const [showOtDetails, setShowOtDetails] = useState(true);

  // ประวัติการลงเวลา & รายได้รายวัน (แสดงในป๊อปอัป)
  const [dailyRecords, setDailyRecords] = useState([]);
  const [dailyFilter, setDailyFilter] = useState('all'); // 'all' | 'present' | 'late'
  const [visibleDailyCount, setVisibleDailyCount] = useState(DAILY_PAGE_SIZE);
  const [expandedDailyId, setExpandedDailyId] = useState(null);
  const [showDailyModal, setShowDailyModal] = useState(false);

  const handleOpenDailyModal = (filter = 'all') => {
    setDailyFilter(filter);
    setVisibleDailyCount(DAILY_PAGE_SIZE);
    setExpandedDailyId(null);
    setShowDailyModal(true);
  };

  // ตัวเลขสรุปยอดเงิน (แยกโอน / เงินสด) + ผลการตรวจความทับซ้อนของงวด
  const [grossSalary, setGrossSalary] = useState(0);
  const [totalNetSalary, setTotalNetSalary] = useState(0);
  const [totalPaidAmount, setTotalPaidAmount] = useState(0);
  const [totalPaidTransfer, setTotalPaidTransfer] = useState(0);
  const [totalPaidCash, setTotalPaidCash] = useState(0);
  const [remainingUnpaid, setRemainingUnpaid] = useState(0);
  const [payrollCoverage, setPayrollCoverage] = useState(null);

  // ข้อมูลหลักฐานการจ่ายเงิน (exactSlips = ตรงรอบ, displaySlips = ทั้งเดือน + รอบที่ทับซ้อน)
  const [paidSlips, setPaidSlips] = useState([]);
  const [displaySlips, setDisplaySlips] = useState([]);
  const [selectedSlip, setSelectedSlip] = useState(null);
  const [loadingSlipProof, setLoadingSlipProof] = useState(false);
  const [showSlipModal, setShowSlipModal] = useState(false);
  const [previewSlipData, setPreviewSlipData] = useState(null);

  const getActivePeriodKey = () => {
    if (selectedPeriod === 'custom') {
      return `custom_${customStartDate}_${customEndDate}`;
    }
    return selectedPeriod;
  };

  const getDateRange = () => {
    if (selectedPeriod === 'custom' && customStartDate && customEndDate) {
      const [sy, sm, sd] = customStartDate.split('-').map(Number);
      const [ey, em, ed] = customEndDate.split('-').map(Number);
      let start = new Date(sy, sm - 1, sd, 0, 0, 0);
      let end = new Date(ey, em - 1, ed, 23, 59, 59);
      if (start > end) {
        const temp = start;
        start = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 0, 0, 0);
        end = new Date(temp.getFullYear(), temp.getMonth(), temp.getDate(), 23, 59, 59);
      }
      return { start, end };
    }

    if (!selectedMonth) return { start: new Date(), end: new Date() };
    const [year, monthNum] = selectedMonth.split('-').map(Number);
    const monthIndex = monthNum - 1;

    let start = new Date(year, monthIndex, 1, 0, 0, 0);
    let end = new Date(year, monthIndex + 1, 0, 23, 59, 59);

    if (selectedPeriod === 'half1') {
      end = new Date(year, monthIndex, 15, 23, 59, 59);
    } else if (selectedPeriod === 'half2') {
      start = new Date(year, monthIndex, 16, 0, 0, 0);
    } else if (selectedPeriod === 'week1') {
      end = new Date(year, monthIndex, 7, 23, 59, 59);
    } else if (selectedPeriod === 'week2') {
      start = new Date(year, monthIndex, 8, 0, 0, 0);
      end = new Date(year, monthIndex, 14, 23, 59, 59);
    } else if (selectedPeriod === 'week3') {
      start = new Date(year, monthIndex, 15, 0, 0, 0);
      end = new Date(year, monthIndex, 21, 23, 59, 59);
    } else if (selectedPeriod === 'week4') {
      start = new Date(year, monthIndex, 22, 0, 0, 0);
    }

    return { start, end };
  };

  useEffect(() => {
    if (!currentUser?.id || !targetShopId) {
      setLoading(false);
      return;
    }
    if (selectedPeriod === 'custom' && (!customStartDate || !customEndDate)) return;

    setActiveShopId(targetShopId);

    if (!selectedPeriod) {
      fetchMonthSlipsOnly();
    } else {
      fetchEmployeePayrollData();
    }

    const channel = supabase
      .channel(`employee_payroll_realtime_${currentUser.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'payrolls',
          filter: `user_id=eq.${currentUser.id}`
        },
        () => {
          if (!selectedPeriod) fetchMonthSlipsOnly();
          else fetchEmployeePayrollData(true);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'ot_entries',
          filter: `user_id=eq.${currentUser.id}`
        },
        () => {
          if (selectedPeriod) fetchEmployeePayrollData(true);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'time_entries',
          filter: `user_id=eq.${currentUser.id}`
        },
        () => {
          if (selectedPeriod) fetchEmployeePayrollData(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser?.id, targetShopId, selectedMonth, selectedPeriod, customStartDate, customEndDate]);

  const calculateDays = (start, end) => {
    if (!start || !end) return 1;
    const s = new Date(start);
    const e = new Date(end);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 1;
    const diffTime = Math.abs(e - s);
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
  };

  const applySummaryState = (summary) => {
    setDaysWorked(summary.daysWorked);
    setHoursWorked(summary.hoursWorked);
    setIncompleteShifts(summary.incompleteShifts);
    setLeaveDays(summary.leaveDays);
    setLateMinutes(summary.lateMinutes);
    setLatePenalty(summary.latePenalty);
    setAdvanceAmount(summary.advanceAmount);
    const otList = summary.otEntries || [];
    setOtEntries(otList);
    setShowOtDetails(otList.length <= 3);
    setOtAmount(summary.otAmount || 0);
    setDailyRecords(summary.dailyRecords || []);
    setGrossSalary(summary.grossSalary);
    setTotalNetSalary(summary.totalNetSalary);
    setPaidSlips(summary.paidSlips || []);
    setDisplaySlips(summary.displaySlips || []);
    setPayrollCoverage(summary.payrollCoverage || null);
    setTotalPaidAmount(summary.totalPaidAmount || 0);
    setTotalPaidTransfer(summary.totalPaidTransfer || 0);
    setTotalPaidCash(summary.totalPaidCash || 0);
    setRemainingUnpaid(summary.remainingUnpaid);
  };

  // เมื่อยังไม่เลือกรอบจ่าย ดึงเฉพาะหลักฐานการจ่ายของเดือนที่เลือกมาแสดงรอไว้ก่อน
  const fetchMonthSlipsOnly = async () => {
    if (!currentUser?.id || !selectedMonth || !targetShopId) return;

    const reqId = ++fetchRequestIdRef.current;
    setActiveShopId(targetShopId);
    setLoading(true);
    setLoadError('');

    try {
      let res = await supabase
        .from('payrolls')
        .select('id, month, period, gross_amount, ot_amount, late_penalty, advance_deduction, net_amount, payment_method, created_at')
        .eq('shop_id', targetShopId)
        .eq('user_id', currentUser.id)
        .eq('month', selectedMonth)
        .order('created_at', { ascending: false });

      if (res.error) {
        const errMsg = String(res.error.message || '').toLowerCase();
        const isMissingColError =
          errMsg.includes('ot_amount') ||
          errMsg.includes('payment_method') ||
          res.error.code === '42703' ||
          res.error.code === 'PGRST204';

        if (isMissingColError) {
          let fallbackRes = null;

          if (!errMsg.includes('ot_amount')) {
            fallbackRes = await supabase
              .from('payrolls')
              .select('id, month, period, gross_amount, ot_amount, late_penalty, advance_deduction, net_amount, created_at')
              .eq('shop_id', targetShopId)
              .eq('user_id', currentUser.id)
              .eq('month', selectedMonth)
              .order('created_at', { ascending: false });
          }

          if ((!fallbackRes || fallbackRes.error) && !errMsg.includes('payment_method')) {
            fallbackRes = await supabase
              .from('payrolls')
              .select('id, month, period, gross_amount, late_penalty, advance_deduction, net_amount, payment_method, created_at')
              .eq('shop_id', targetShopId)
              .eq('user_id', currentUser.id)
              .eq('month', selectedMonth)
              .order('created_at', { ascending: false });
          }

          if (!fallbackRes || fallbackRes.error) {
            res = await supabase
              .from('payrolls')
              .select('id, month, period, gross_amount, late_penalty, advance_deduction, net_amount, created_at')
              .eq('shop_id', targetShopId)
              .eq('user_id', currentUser.id)
              .eq('month', selectedMonth)
              .order('created_at', { ascending: false });
          } else {
            res = fallbackRes;
          }
        }
      }

      if (reqId !== fetchRequestIdRef.current) return;

      if (res.error) {
        throw res.error;
      }

      const rows = res.data || [];
      const annotated = rows.map((item) => ({
        ...item,
        payment_method: item.payment_method === 'cash' ? 'cash' : 'transfer',
        periodLabel: getPeriodLabel(item.period),
        relation: null
      }));
      setPaidSlips([]);
      setDisplaySlips(annotated);
      setPayrollCoverage(null);
    } catch (err) {
      if (reqId !== fetchRequestIdRef.current) return;
      console.error('Error fetching monthly slips:', err);
      setLoadError('ไม่สามารถโหลดหลักฐานการจ่ายเงินได้ กรุณาลองใหม่อีกครั้ง');
      setDisplaySlips([]);
    } finally {
      if (reqId === fetchRequestIdRef.current) {
        setLoading(false);
      }
    }
  };

  const fetchEmployeePayrollData = async (forceRefresh = false) => {
    if (!currentUser?.id || !targetShopId) return;

    const reqId = ++fetchRequestIdRef.current;
    const rate = Number(currentUser.salary_rate) || 0;
    const penaltyRate = Number(currentUser.late_penalty_rate) || 0;
    const periodKey = getActivePeriodKey();
    const cacheKey = `${currentUser.id}_${targetShopId}_${selectedMonth}_${periodKey}_${rate}_${penaltyRate}`;

    setActiveShopId(targetShopId);
    setLoadError('');

    if (!forceRefresh && empPayrollCache[cacheKey]) {
      applySummaryState(empPayrollCache[cacheKey]);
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

      // ดึง payrolls ทั้งเดือน + เดือนก่อนหน้า 1 เดือน (กันช่วงกำหนดเองข้ามเดือนหลุด)
      const monthsInRange = getMonthsInRange(startDateStr, endDateStr, selectedMonth);
      const prevMonth = getPrevMonthStr(startDateStr);
      const queryMonths = Array.from(new Set([...(prevMonth ? [prevMonth] : []), ...monthsInRange]));

      const schedQuery = supabase
        .from('employee_schedules')
        .select('work_date, start_time, end_time, is_off_day')
        .eq('shop_id', targetShopId)
        .eq('employee_id', currentUser.id)
        .gte('work_date', startDateStr)
        .lte('work_date', endDateStr);

      const timeQuery = supabase
        .from('time_entries')
        .select('id, clock_in, clock_out, created_at')
        .eq('shop_id', targetShopId)
        .eq('user_id', currentUser.id)
        .gte('created_at', startIso)
        .lte('created_at', endIso)
        .order('created_at', { ascending: false });

      const leaveQuery = supabase
        .from('leaves')
        .select('start_date, end_date')
        .eq('shop_id', targetShopId)
        .eq('user_id', currentUser.id)
        .eq('status', 'approved')
        .gte('created_at', startIso)
        .lte('created_at', endIso);

      const advQuery = supabase
        .from('advances')
        .select('amount')
        .eq('shop_id', targetShopId)
        .eq('user_id', currentUser.id)
        .eq('status', 'approved')
        .gte('created_at', startIso)
        .lte('created_at', endIso);

      const otQuery = supabase
        .from('ot_entries')
        .select('id, ot_date, amount, note, created_at')
        .eq('shop_id', targetShopId)
        .eq('user_id', currentUser.id)
        .gte('ot_date', startDateStr)
        .lte('ot_date', endDateStr)
        .order('ot_date', { ascending: true })
        .order('created_at', { ascending: true });

      // ไม่กรอง period เพื่อให้ตรวจช่วงวันที่ทับซ้อน และแสดงหลักฐานการจ่ายทั้งเดือนให้พนักงานเห็นตลอด
      // ไม่ดึง transfer_slip_url (รูปขนาดใหญ่) ออกมาตอนโหลดหน้าแรก ค่อยดึงตอนกดดูหลักฐาน
      const slipQuery = supabase
        .from('payrolls')
        .select('id, month, period, gross_amount, ot_amount, late_penalty, advance_deduction, net_amount, payment_method, created_at')
        .eq('shop_id', targetShopId)
        .eq('user_id', currentUser.id)
        .in('month', queryMonths)
        .order('created_at', { ascending: false });

      // ยิงทั้ง 6 คำสั่งพร้อมกันในรอบเดียว
      const [schedRes, timeRes, leaveRes, advRes, otRes, slipRes] = await Promise.all([
        schedQuery,
        timeQuery,
        leaveQuery,
        advQuery,
        otQuery,
        slipQuery
      ]);

      if (reqId !== fetchRequestIdRef.current) return;

      let hasQueryError = false;
      if (schedRes.error) {
        console.error('Error fetching schedules:', schedRes.error);
        hasQueryError = true;
      }
      if (timeRes.error) {
        console.error('Error fetching time entries:', timeRes.error);
        hasQueryError = true;
      }
      if (leaveRes.error) {
        console.error('Error fetching leaves:', leaveRes.error);
        hasQueryError = true;
      }
      if (advRes.error) {
        console.error('Error fetching advances:', advRes.error);
        hasQueryError = true;
      }
      if (otRes.error) {
        console.error('Error fetching OT entries:', otRes.error);
        hasQueryError = true;
      }

      const otRows = otRes.error ? [] : otRes.data || [];

      let slipRows = [];
      if (slipRes.error) {
        const errMsg = String(slipRes.error.message || '').toLowerCase();
        const isMissingColError =
          errMsg.includes('ot_amount') ||
          errMsg.includes('payment_method') ||
          slipRes.error.code === '42703' ||
          slipRes.error.code === 'PGRST204';

        if (isMissingColError) {
          let fallbackSlipRes = null;

          // กรณีขาด payment_method อย่างเดียว ลองดึงแบบมี ot_amount
          if (!errMsg.includes('ot_amount')) {
            fallbackSlipRes = await supabase
              .from('payrolls')
              .select('id, month, period, gross_amount, ot_amount, late_penalty, advance_deduction, net_amount, created_at')
              .eq('shop_id', targetShopId)
              .eq('user_id', currentUser.id)
              .in('month', queryMonths)
              .order('created_at', { ascending: false });
          }

          // กรณีขาด ot_amount อย่างเดียว ลองดึงแบบมี payment_method
          if ((!fallbackSlipRes || fallbackSlipRes.error) && !errMsg.includes('payment_method')) {
            fallbackSlipRes = await supabase
              .from('payrolls')
              .select('id, month, period, gross_amount, late_penalty, advance_deduction, net_amount, payment_method, created_at')
              .eq('shop_id', targetShopId)
              .eq('user_id', currentUser.id)
              .in('month', queryMonths)
              .order('created_at', { ascending: false });
          }

          // กรณีขาดทั้ง 2 คอลัมน์ หรือลองแล้วติด error อีก -> ถอยกลับไปคอลัมน์พื้นฐาน
          if (!fallbackSlipRes || fallbackSlipRes.error) {
            const baseSlipRes = await supabase
              .from('payrolls')
              .select('id, month, period, gross_amount, late_penalty, advance_deduction, net_amount, created_at')
              .eq('shop_id', targetShopId)
              .eq('user_id', currentUser.id)
              .in('month', queryMonths)
              .order('created_at', { ascending: false });
            if (baseSlipRes.error) {
              console.error('Error fetching payroll slips:', baseSlipRes.error);
              hasQueryError = true;
            } else {
              slipRows = baseSlipRes.data || [];
            }
          } else {
            slipRows = fallbackSlipRes.data || [];
          }
        } else {
          console.error('Error fetching payroll slips:', slipRes.error);
          hasQueryError = true;
        }
      } else {
        slipRows = slipRes.data || [];
      }

      if (reqId !== fetchRequestIdRef.current) return;

      slipRows = slipRows.map((item) => ({
        ...item,
        payment_method: item.payment_method === 'cash' ? 'cash' : 'transfer'
      }));

      const scheduleMap = {};
      (schedRes.data || []).forEach((s) => {
        scheduleMap[s.work_date] = s;
      });

      // จัดกลุ่ม OT ตามวันที่ (YYYY-MM-DD) เพื่อนำไปแสดงคู่กับประวัติลงเวลาของวันนั้น
      const otByDate = {};
      otRows.forEach((ot) => {
        if (!ot.ot_date) return;
        if (!otByDate[ot.ot_date]) otByDate[ot.ot_date] = [];
        otByDate[ot.ot_date].push(ot);
      });

      const entries = timeRes.data || [];
      const workedCount = entries.length;

      let totalLateMins = 0;
      let rawHours = 0;
      let missingOutCount = 0;

      // เรียงจากวันเวลาล่าสุดขึ้นบน
      const sortedEntries = [...entries].sort((a, b) => {
        const tA = new Date(a.clock_in || a.created_at || 0).getTime();
        const tB = new Date(b.clock_in || b.created_at || 0).getTime();
        return tB - tA;
      });

      const attachedOtDates = new Set();

      const dailyList = sortedEntries.map((entry, idx) => {
        const clockInStr = entry.clock_in || entry.created_at;
        const clockOutStr = entry.clock_out || null;
        const workDate = toLocalDateStr(clockInStr);
        const daySched = scheduleMap[workDate];
        const effectiveStart = daySched?.start_time || currentUser.work_start || '16:00';
        const effectiveEnd = daySched?.end_time || currentUser.work_end || '';

        const entryLateMins = calculateLateMinutes(clockInStr, effectiveStart);
        totalLateMins += entryLateMins;

        const { hours, isIncomplete } = calculateEntryHours(entry);
        rawHours += hours;
        if (isIncomplete) missingOutCount += 1;

        const entryHours = Number(hours.toFixed(2));
        const dayBasePay = isPartTime
          ? Number((hours * rate).toFixed(2))
          : Number(rate.toFixed(2));
        const dayLatePenalty = Number((entryLateMins * penaltyRate).toFixed(2));

        // ผูก OT ของวันนั้นเข้ากับแถวล่าสุดของวันนั้นเพียงครั้งเดียว (กันแสดงซ้ำกรณีมีหลายแถวในวันเดียวกัน)
        let dayOtItems = [];
        let dayOtAmount = 0;
        if (workDate && !attachedOtDates.has(workDate) && otByDate[workDate]) {
          dayOtItems = otByDate[workDate];
          dayOtAmount = Number(
            dayOtItems.reduce((sum, ot) => sum + Number(ot.amount || 0), 0).toFixed(2)
          );
          attachedOtDates.add(workDate);
        }

        const dayNetPay = Math.max(
          0,
          Number((dayBasePay + dayOtAmount - dayLatePenalty).toFixed(2))
        );

        return {
          id: entry.id || `${workDate}_${idx}`,
          workDate,
          shiftStart: formatShiftTimeDisplay(effectiveStart),
          shiftEnd: formatShiftTimeDisplay(effectiveEnd),
          clockIn: clockInStr,
          clockOut: clockOutStr,
          hoursWorked: entryHours,
          isIncomplete,
          lateMinutes: entryLateMins,
          basePay: dayBasePay,
          otItems: dayOtItems,
          otAmount: dayOtAmount,
          latePenalty: dayLatePenalty,
          netPay: dayNetPay
        };
      });

      const totalHours = Number(rawHours.toFixed(2));

      let totalLeaves = 0;
      (leaveRes.data || []).forEach((l) => {
        totalLeaves += calculateDays(l.start_date, l.end_date);
      });

      const totalAdv = (advRes.data || []).reduce((sum, item) => sum + Number(item.amount || 0), 0);
      const totalOt = Number(
        otRows.reduce((sum, item) => sum + Number(item.amount || 0), 0).toFixed(2)
      );

      const gross = isPartTime
        ? Number((totalHours * rate).toFixed(2))
        : Number((workedCount * rate).toFixed(2));
      const penalty = Number((totalLateMins * penaltyRate).toFixed(2));
      const net = Math.max(0, Number((gross + totalOt - penalty - totalAdv).toFixed(2)));

      // วิเคราะห์ความทับซ้อนของรายการจ่ายเทียบกับงวดที่พนักงานกำลังเปิดดู
      const coverage = analyzePayrollCoverage(
        slipRows,
        selectedMonth,
        periodKey,
        startDateStr,
        endDateStr
      );

      // แสดงสลิปทั้งหมดของเดือนที่เลือก + สลิปเดือนอื่นที่ทับซ้อนช่วงวันที่นี้ (เรียงจากตรงงวด -> ครอบคลุม -> ทับซ้อน -> รอบอื่น)
      const visibleSlips = coverage.allAnnotatedRecords
        .filter((rec) => rec.relation !== 'other' || rec.month === selectedMonth)
        .sort((a, b) => {
          const rankDiff = (RELATION_RANK[a.relation] ?? 9) - (RELATION_RANK[b.relation] ?? 9);
          if (rankDiff !== 0) return rankDiff;
          return String(b.created_at || '').localeCompare(String(a.created_at || ''));
        });

      const paidTransferSum = coverage.exactTransferTotal;
      const paidCashSum = coverage.exactCashTotal;
      const paidSum = coverage.exactTotal;
      const remaining = Math.max(0, Number((net - paidSum).toFixed(2)));

      const summary = {
        daysWorked: workedCount,
        hoursWorked: totalHours,
        incompleteShifts: missingOutCount,
        leaveDays: totalLeaves,
        lateMinutes: totalLateMins,
        latePenalty: penalty,
        advanceAmount: totalAdv,
        otEntries: otRows,
        otAmount: totalOt,
        dailyRecords: dailyList,
        grossSalary: gross,
        totalNetSalary: net,
        paidSlips: coverage.exactRecords,
        displaySlips: visibleSlips,
        payrollCoverage: coverage,
        totalPaidAmount: paidSum,
        totalPaidTransfer: paidTransferSum,
        totalPaidCash: paidCashSum,
        remainingUnpaid: remaining
      };

      if (!hasQueryError) {
        empPayrollCache[cacheKey] = summary;
      } else {
        setLoadError('โหลดข้อมูลบางส่วนไม่สมบูรณ์ กรุณากดลองใหม่อีกครั้ง');
      }
      applySummaryState(summary);
    } catch (err) {
      if (reqId !== fetchRequestIdRef.current) return;
      console.error('Error fetching employee payroll:', err);
      setLoadError('เกิดข้อผิดพลาดในการโหลดข้อมูลเงินเดือน กรุณาลองใหม่อีกครั้ง');
    } finally {
      if (reqId === fetchRequestIdRef.current) {
        setLoading(false);
      }
    }
  };

  // โหลดรูปหลักฐานการจ่ายเฉพาะตอนกดเปิดดูรายละเอียดใบนั้น
  const handleOpenSlip = async (slip) => {
    setSelectedSlip(slip);
    setShowSlipModal(true);

    if (slip?.id && !slip.transfer_slip_url && !slip._proofChecked && targetShopId && currentUser?.id) {
      setLoadingSlipProof(true);
      try {
        setActiveShopId(targetShopId);
        const { data, error } = await supabase
          .from('payrolls')
          .select('transfer_slip_url')
          .eq('id', slip.id)
          .eq('shop_id', targetShopId)
          .eq('user_id', currentUser.id)
          .single();

        if (error) throw error;

        const proofUrl = data?.transfer_slip_url || null;
        setSelectedSlip((prev) =>
          prev && prev.id === slip.id
            ? { ...prev, transfer_slip_url: proofUrl, _proofChecked: true }
            : prev
        );
        setDisplaySlips((prev) =>
          prev.map((s) =>
            s.id === slip.id ? { ...s, transfer_slip_url: proofUrl, _proofChecked: true } : s
          )
        );
        setPaidSlips((prev) =>
          prev.map((s) =>
            s.id === slip.id ? { ...s, transfer_slip_url: proofUrl, _proofChecked: true } : s
          )
        );
      } catch (err) {
        console.error('Error loading payment proof image:', err);
      } finally {
        setLoadingSlipProof(false);
      }
    }
  };

  const formatDateDisplay = (d) =>
    d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

  const formatShortDate = (dateStr) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  };

  const formatWorkDateThai = (dateStr) => {
    if (!dateStr) return '-';
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return formatThaiDate(dateStr);
    const [y, m, d] = parts;
    return new Date(y, m - 1, d).toLocaleDateString('th-TH', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: '2-digit'
    });
  };

  const formatTimeShort = (isoStr) => {
    if (!isoStr) return '--:--';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '--:--';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // สร้างและเปิดดูรูปสลิปเงินเดือนก่อนบันทึก (รองรับป้ายจ่ายรอบอื่น / จ่ายบางส่วน)
  const handlePreviewPayslipImage = (slipObj = null) => {
    const { start, end } = getDateRange();
    const targetSlip = slipObj || paidSlips[0] || null;
    const paidData = targetSlip
      ? {
          grossAmount: Number(targetSlip.gross_amount ?? grossSalary),
          otAmount: Number(targetSlip.ot_amount ?? 0),
          latePenalty: Number(targetSlip.late_penalty ?? latePenalty),
          advanceDeduction: Number(targetSlip.advance_deduction ?? advanceAmount),
          finalNet: Number(targetSlip.net_amount ?? totalNetSalary),
          paymentMethod: targetSlip.payment_method === 'cash' ? 'cash' : 'transfer'
        }
      : null;

    let periodText = `${formatDateDisplay(start)} – ${formatDateDisplay(end)}`;
    let targetMonth = selectedMonth;
    if (slipObj) {
      const slipRange = getPeriodDateStrings(slipObj.month, slipObj.period);
      if (slipRange) {
        periodText = `${formatThaiDate(slipRange.startStr)} – ${formatThaiDate(slipRange.endStr)}`;
      }
      targetMonth = slipObj.month || selectedMonth;
    }

    const generated = generateEmployeePayslipDataUrl({
      shopName: shopInfo?.shop_name || 'สาขาหลัก',
      emp: {
        ...currentUser,
        daysWorked,
        hoursWorked,
        lateMinutes,
        grossSalary,
        otEntries,
        otAmount,
        latePenalty,
        advanceDeduction: advanceAmount,
        netSalary: totalNetSalary
      },
      paidData,
      overlapInfo: slipObj ? null : payrollCoverage,
      periodText,
      selectedMonth: targetMonth
    });

    if (generated) {
      setPreviewSlipData({
        ...generated,
        empName: currentUser?.name
      });
    }
  };

  const rateVal = Number(currentUser?.salary_rate) || 0;
  const penaltyRateVal = Number(currentUser?.late_penalty_rate) || 0;
  const isSelectedCash = selectedSlip?.payment_method === 'cash';
  const coverageStatus = payrollCoverage?.status || 'none';
  const isCoveredByOther = coverageStatus === 'covered';
  const isPartialOverlap = coverageStatus === 'partial';
  const overlapRecords = payrollCoverage?.overlapRecords || [];
  const overlapTotal = payrollCoverage?.overlapTotal || 0;
  const overlapTransferTotal = payrollCoverage?.overlapTransferTotal || 0;
  const overlapCashTotal = payrollCoverage?.overlapCashTotal || 0;

  // กรองและแบ่งหน้าสำหรับรายการประวัติลงเวลา & รายได้รายวัน (แสดงในป๊อปอัป)
  const onTimeDailyCount = dailyRecords.filter((d) => d.lateMinutes === 0).length;
  const lateDailyCount = dailyRecords.filter((d) => d.lateMinutes > 0).length;
  const filteredDailyRecords = dailyRecords.filter((d) => {
    if (dailyFilter === 'present') return d.lateMinutes === 0;
    if (dailyFilter === 'late') return d.lateMinutes > 0;
    return true;
  });
  const visibleDailyRecords = filteredDailyRecords.slice(0, visibleDailyCount);
  const remainingDailyCount = Math.max(0, filteredDailyRecords.length - visibleDailyCount);

  const dailyDateSet = new Set(dailyRecords.map((d) => d.workDate));
  const unmatchedOtEntries = otEntries.filter((ot) => ot.ot_date && !dailyDateSet.has(ot.ot_date));

  const displayShopName =
    shopInfo?.shop_name || (shopLoadFailed ? 'สาขาหลัก' : 'กำลังโหลดชื่อร้าน...');

  const slipsSection = (
    <div className="bg-white p-4 sm:p-5 rounded-3xl border border-gray-100 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2 border-b pb-2.5">
        <h3 className="font-bold text-gray-800 text-xs sm:text-sm flex items-center space-x-1.5 min-w-0">
          <FileText size={16} className="text-emerald-700 shrink-0" />
          <span className="truncate">
            {selectedPeriod
              ? 'หลักฐานการจ่ายเงิน (เดือนนี้ & รอบที่เกี่ยวข้อง)'
              : `หลักฐานการจ่ายเงินเดือน ${selectedMonth}`}
          </span>
        </h3>
        <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full shrink-0">
          {displaySlips.length} ใบ
        </span>
      </div>

      {displaySlips.length === 0 ? (
        <div className="bg-gray-50 p-5 rounded-2xl border border-gray-100 text-center text-xs sm:text-sm text-gray-400">
          ยังไม่มีหลักฐานการจ่ายเงินสำหรับเดือน {selectedMonth}
        </div>
      ) : (
        <div className="space-y-2.5">
          {displaySlips.map((slip) => {
            const isCash = slip.payment_method === 'cash';
            const badge = slip.relation ? getRelationBadge(slip.relation) : null;
            const isHighlighted =
              slip.relation === 'exact' || slip.relation === 'covered';

            return (
              <div
                key={slip.id}
                onClick={() => handleOpenSlip(slip)}
                className={`p-3.5 rounded-2xl border shadow-xs flex justify-between items-center gap-2 cursor-pointer transition group ${
                  isCash
                    ? isHighlighted
                      ? 'bg-blue-50/40 border-blue-300 hover:bg-blue-50/80'
                      : 'bg-gray-50/70 border-blue-200/70 hover:bg-blue-50/50'
                    : slip.relation === 'covered'
                    ? 'bg-indigo-50/40 border-indigo-300 hover:bg-indigo-50/80'
                    : slip.relation === 'partial'
                    ? 'bg-orange-50/40 border-orange-300 hover:bg-orange-50/70'
                    : isHighlighted
                    ? 'bg-emerald-50/40 border-emerald-300 hover:bg-emerald-50/80'
                    : 'bg-gray-50/70 border-gray-200 hover:bg-emerald-50/40'
                }`}
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isCash
                        ? 'bg-blue-100 text-blue-700'
                        : slip.relation === 'covered'
                        ? 'bg-indigo-100 text-indigo-700'
                        : 'bg-emerald-100 text-[#15803d]'
                    }`}
                  >
                    {isCash ? <Banknote size={20} /> : <FileCheck size={20} />}
                  </div>
                  <div className="min-w-0 text-left">
                    <div className="flex items-center flex-wrap gap-1 min-w-0">
                      <h4
                        className={`font-bold text-gray-800 text-xs sm:text-sm truncate ${
                          isCash ? 'group-hover:text-blue-800' : 'group-hover:text-emerald-800'
                        }`}
                      >
                        {isCash ? `ใบจ่ายเงินสด งวด ${slip.month}` : `สลิปโอนเงิน งวด ${slip.month}`}
                      </h4>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                          isCash
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {isCash ? 'เงินสด' : 'โอนเงิน'}
                      </span>
                      {badge && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${badge.className}`}
                        >
                          {badge.text}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] sm:text-xs text-gray-600 font-medium truncate mt-0.5">
                      รอบ: {slip.periodLabel || getPeriodLabel(slip.period)}
                    </p>
                    <p className="text-[10px] text-gray-400 truncate">
                      {isCash ? 'จ่ายเงินสดแล้วเมื่อ' : 'โอนแล้วเมื่อ'}{' '}
                      {new Date(slip.created_at).toLocaleDateString('th-TH')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-1.5 shrink-0">
                  <span
                    className={`font-mono font-bold text-xs sm:text-sm ${
                      isCash ? 'text-blue-700' : 'text-emerald-700'
                    }`}
                  >
                    ฿{Number(slip.net_amount || 0).toFixed(2)}
                  </span>
                  <ChevronRight
                    size={18}
                    className={`text-gray-300 ${
                      isCash ? 'group-hover:text-blue-600' : 'group-hover:text-emerald-600'
                    }`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      <div className="flex-1 pb-28 w-full">
        {/* Header สีเขียวพร้อมปุ่มเลือกเดือนและเลือกงวด */}
        <div className="bg-[#15803d] p-4 sm:p-6 text-white rounded-b-3xl sm:rounded-b-4xl shadow-md sticky top-0 z-20 w-full">
          <div className="max-w-3xl lg:max-w-5xl mx-auto space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-3 min-w-0">
                <button
                  type="button"
                  onClick={onBack}
                  className="w-10 h-10 bg-white/10 hover:bg-white/20 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
                >
                  <ArrowLeft size={20} />
                </button>
                <div className="min-w-0">
                  <h1 className="font-extrabold text-base sm:text-lg leading-tight truncate">ข้อมูลเงินเดือนของฉัน</h1>
                  <p className="text-[11px] sm:text-xs text-emerald-100 font-light truncate">
                    ชื่อร้าน: {displayShopName}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={!selectedPeriod}
                onClick={() => handlePreviewPayslipImage(null)}
                className={`font-bold text-xs px-3 py-2 rounded-2xl flex items-center space-x-1.5 shadow-md transition shrink-0 ${
                  !selectedPeriod
                    ? 'bg-white/60 text-emerald-900/60 cursor-not-allowed'
                    : 'bg-white text-[#15803d] hover:bg-emerald-50 active:scale-95 cursor-pointer'
                }`}
              >
                <Eye size={15} />
                <span>รูปสลิปเงินเดือน</span>
              </button>
            </div>

            {/* แถบเลือกเดือน และ เลือกรอบงวด */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-[#0e5c2b]/80 backdrop-blur-md p-2 rounded-2xl text-xs sm:text-sm relative">
              <div className="relative flex items-center justify-between bg-[#0b4822] hover:bg-[#093d1c] px-3 py-2 rounded-xl text-white font-semibold border border-emerald-500/50 transition cursor-pointer overflow-hidden min-w-0">
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                  className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                />
                <span className="truncate text-xs sm:text-sm font-mono">{selectedMonth}</span>
                <Calendar size={15} className="text-emerald-200 shrink-0 ml-1 pointer-events-none" />
              </div>

              <div ref={periodDropdownRef} className="relative min-w-0">
                <button
                  type="button"
                  onClick={() => setShowPeriodDropdown(!showPeriodDropdown)}
                  className={`w-full flex items-center justify-between bg-[#0b4822] px-3 py-2 rounded-xl font-semibold border hover:bg-[#093d1c] transition cursor-pointer ${
                    !selectedPeriod
                      ? 'text-amber-100 border-amber-300/90'
                      : 'text-white border-emerald-500/50'
                  }`}
                >
                  <span className="truncate text-xs sm:text-sm">{currentPeriodLabel}</span>
                  <ChevronDown size={15} className="shrink-0 ml-1" />
                </button>

                {showPeriodDropdown && (
                  <div className="absolute top-11 left-0 sm:left-auto sm:right-0 w-full sm:w-72 bg-[#1b4332] text-white rounded-2xl shadow-2xl overflow-hidden z-30 border border-emerald-500/40 py-1.5 text-xs sm:text-sm font-medium max-h-72 overflow-y-auto text-left">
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
                )}
              </div>
            </div>

            {selectedPeriod === 'custom' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-[#0e5c2b]/80 backdrop-blur-md p-2.5 rounded-2xl text-xs">
                <div className="min-w-0">
                  <label className="text-[10px] text-emerald-200 block mb-0.5 px-1">ตั้งแต่วันที่</label>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => {
                      setCustomStartDate(e.target.value);
                      if (e.target.value) setSelectedMonth(e.target.value.slice(0, 7));
                    }}
                    className="w-full min-w-0 max-w-full box-border bg-white text-gray-800 font-mono font-bold px-2.5 py-1.5 rounded-xl text-xs focus:outline-none appearance-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="text-[10px] text-emerald-200 block mb-0.5 px-1">ถึงวันที่</label>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="w-full min-w-0 max-w-full box-border bg-white text-gray-800 font-mono font-bold px-2.5 py-1.5 rounded-xl text-xs focus:outline-none appearance-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* คอนเทนเนอร์หลักตรงกลาง */}
        <div className="max-w-3xl lg:max-w-5xl mx-auto p-4 sm:p-6 space-y-4 sm:space-y-6">
          {loadError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3">
              <div className="flex items-center space-x-2 min-w-0">
                <AlertTriangle size={16} className="shrink-0" />
                <span className="font-semibold">{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() => (selectedPeriod ? fetchEmployeePayrollData(true) : fetchMonthSlipsOnly())}
                className="px-3 py-1 bg-white hover:bg-red-100 text-red-700 border border-red-200 rounded-xl font-bold text-xs shrink-0 transition cursor-pointer"
              >
                ลองใหม่
              </button>
            </div>
          )}

          {loading ? (
            <div className="text-center py-16 text-xs sm:text-sm text-gray-400">
              {selectedPeriod
                ? 'กำลังคำนวณข้อมูลเงินเดือนตามช่วงเวลา...'
                : 'กำลังโหลดหลักฐานการจ่ายเงิน...'}
            </div>
          ) : !selectedPeriod ? (
            <div className="space-y-4">
              <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-emerald-100 text-center space-y-3">
                <div className="w-12 h-12 bg-emerald-50 text-[#15803d] rounded-2xl flex items-center justify-center mx-auto">
                  <Calendar size={24} />
                </div>
                <div>
                  <h2 className="font-extrabold text-gray-800 text-base sm:text-lg">
                    กรุณาเลือกรอบการจ่ายเงิน
                  </h2>
                  <p className="text-xs sm:text-sm text-gray-500 mt-1">
                    เลือกรอบที่ต้องการดูยอดคำนวณด้านบน (ระบบจะจำรอบที่เลือกล่าสุดให้อัตโนมัติ)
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
              {slipsSection}
            </div>
          ) : (
            <>
              {/* การ์ดแสดงยอดเงินรับสุทธิ และสถานะจ่ายแล้ว/ยังไม่จ่าย/จ่ายรอบอื่นครอบคลุม */}
              <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-emerald-100 relative overflow-hidden space-y-3.5">
                <div className="text-center pt-1">
                  <p className="text-xs sm:text-sm text-gray-500 font-medium px-2">
                    {selectedPeriod === 'custom'
                      ? `ประมาณการเงินเดือนรับสุทธิ (${formatShortDate(customStartDate)} - ${formatShortDate(customEndDate)})`
                      : `ประมาณการเงินเดือนรับสุทธิรอบ ${currentPeriodLabel}`}
                  </p>
                  <h2
                    className={`text-3xl sm:text-4xl font-black font-mono mt-1 mb-1 ${
                      isCoveredByOther ? 'text-indigo-700' : 'text-[#15803d]'
                    }`}
                  >
                    ฿{totalNetSalary.toFixed(2)}
                  </h2>
                  <p className="text-xs text-gray-400">
                    อัตราค่าจ้าง: ฿{rateVal} / {isPartTime ? 'ชม. (พาร์ทไทม์)' : 'วัน (ประจำ)'}
                  </p>
                  {isPartTime && incompleteShifts > 0 && (
                    <p className="text-[11px] text-amber-600 font-semibold mt-1">
                      - มี {incompleteShifts} กะที่ยังไม่ได้ลงเวลาออกงาน (ยังไม่นำมานับชั่วโมง)
                    </p>
                  )}
                </div>

                {/* กล่องแจ้งเตือนเมื่อช่วงวันที่ทับซ้อนกับรายการจ่ายรอบอื่น */}
                {(isCoveredByOther || isPartialOverlap) && overlapRecords.length > 0 && (
                  <div
                    className={`p-3.5 rounded-2xl border space-y-2 text-left text-xs ${
                      isCoveredByOther
                        ? 'bg-indigo-50 border-indigo-200 text-indigo-950'
                        : 'bg-orange-50 border-orange-200 text-orange-950'
                    }`}
                  >
                    <div className="flex items-start space-x-2">
                      {isCoveredByOther ? (
                        <Layers size={17} className="text-indigo-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle size={17} className="text-orange-600 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-xs sm:text-sm leading-snug">
                          {isCoveredByOther
                            ? 'ช่วงวันที่นี้จ่ายครอบคลุมครบแล้วในรอบอื่น'
                            : `มีรายการจ่ายทับซ้อนบางวันในงวดนี้ (${payrollCoverage.coveredDays}/${payrollCoverage.totalTargetDays} วัน)`}
                        </p>
                        <p
                          className={`text-[11px] mt-0.5 ${
                            isCoveredByOther ? 'text-indigo-800' : 'text-orange-800'
                          }`}
                        >
                          {isCoveredByOther
                            ? 'คุณได้รับเงินครอบคลุมช่วงวันที่นี้แล้ว กดดูหลักฐานการจ่ายจริงได้ด้านล่าง'
                            : 'แสดงยอดคำนวณแยกตามช่วงวันที่ที่เลือก และไม่ได้นำยอดคนละรอบมาหักลบโดยตรง'}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {overlapRecords.map((rec) => {
                        const recIsCash = rec.paymentMethod === 'cash';
                        return (
                          <button
                            key={rec.id}
                            type="button"
                            onClick={() => handleOpenSlip(rec)}
                            className="w-full text-left bg-white/90 hover:bg-white border border-black/10 rounded-xl px-3 py-2 flex items-center justify-between gap-2 transition cursor-pointer"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-gray-800 block truncate">
                                - {rec.periodLabel}{' '}
                                <span
                                  className={`font-bold ${
                                    recIsCash ? 'text-blue-700' : 'text-emerald-700'
                                  }`}
                                >
                                  ({recIsCash ? 'เงินสด' : 'โอนเงิน'})
                                </span>
                              </span>
                              <span className="text-[10px] text-gray-500 block">
                                จ่ายเมื่อ {new Date(rec.created_at).toLocaleDateString('th-TH')}
                                {rec.startStr && rec.endStr
                                  ? ` • ${formatThaiDate(rec.startStr)} – ${formatThaiDate(rec.endStr)}`
                                  : ''}
                              </span>
                            </div>
                            <span
                              className={`font-mono font-black text-xs sm:text-sm shrink-0 ${
                                recIsCash ? 'text-blue-700' : 'text-[#15803d]'
                              }`}
                            >
                              ฿{Number(rec.net_amount || 0).toFixed(2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 pt-3 border-t border-gray-100 text-xs sm:text-sm">
                  {isCoveredByOther ? (
                    <>
                      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                        <div className="bg-indigo-50/80 p-3 rounded-2xl text-center border border-indigo-200 min-w-0">
                          <span className="text-xs text-indigo-700 font-medium block">ยอดรอบที่จ่ายครอบคลุม</span>
                          <span className="font-mono font-black text-indigo-900 text-sm sm:text-lg truncate block">
                            ฿{overlapTotal.toFixed(2)}
                          </span>
                        </div>
                        <div className="bg-emerald-50/70 p-3 rounded-2xl text-center border border-emerald-200 min-w-0">
                          <span className="text-xs text-emerald-700 font-medium block">สถานะช่วงวันที่นี้</span>
                          <span className="font-bold text-emerald-800 text-xs sm:text-base block mt-0.5">
                            จ่ายครบแล้ว (รอบอื่น)
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="bg-emerald-50/50 border border-emerald-100 rounded-xl px-3 py-2 flex items-center justify-between gap-1.5 min-w-0">
                          <span className="flex items-center space-x-1 text-emerald-700 font-semibold truncate">
                            <CreditCard size={13} className="shrink-0" />
                            <span>โอนจ่าย (รอบที่รวมอยู่)</span>
                          </span>
                          <span className="font-mono font-bold text-emerald-800 shrink-0">
                            ฿{overlapTransferTotal.toFixed(2)}
                          </span>
                        </div>
                        <div className="bg-blue-50/50 border border-blue-100 rounded-xl px-3 py-2 flex items-center justify-between gap-1.5 min-w-0">
                          <span className="flex items-center space-x-1 text-blue-700 font-semibold truncate">
                            <Banknote size={13} className="shrink-0" />
                            <span>เงินสด (รอบที่รวมอยู่)</span>
                          </span>
                          <span className="font-mono font-bold text-blue-800 shrink-0">
                            ฿{overlapCashTotal.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                        <div className="bg-emerald-50/70 p-3 rounded-2xl text-center border border-emerald-100 min-w-0">
                          <span className="text-xs text-emerald-700 font-medium block">
                            {isPartialOverlap ? 'จ่ายตรงรอบนี้แล้ว' : 'จ่ายแล้วทั้งหมด'}
                          </span>
                          <span className="font-mono font-black text-emerald-800 text-sm sm:text-lg truncate block">
                            ฿{totalPaidAmount.toFixed(2)}
                          </span>
                        </div>

                        {isPartialOverlap ? (
                          <div className="bg-orange-50/80 p-3 rounded-2xl text-center border border-orange-200 min-w-0">
                            <span className="text-xs text-orange-700 font-medium block">
                              ยอดทับซ้อนรอบอื่น
                            </span>
                            <span className="font-mono font-black text-orange-800 text-sm sm:text-lg truncate block">
                              ฿{overlapTotal.toFixed(2)}
                            </span>
                          </div>
                        ) : (
                          <div
                            className={`p-3 rounded-2xl text-center border min-w-0 ${
                              remainingUnpaid > 0
                                ? 'bg-orange-50/70 border-orange-200 text-orange-800'
                                : 'bg-gray-50 border-gray-200 text-gray-600'
                            }`}
                          >
                            <span className="text-xs font-medium block">ยังไม่จ่าย</span>
                            <span className="font-mono font-black text-sm sm:text-lg truncate block">
                              ฿{remainingUnpaid.toFixed(2)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="bg-emerald-50/50 border border-emerald-100 rounded-xl px-3 py-2 flex items-center justify-between gap-1.5 min-w-0">
                          <span className="flex items-center space-x-1 text-emerald-700 font-semibold truncate">
                            <CreditCard size={13} className="shrink-0" />
                            <span>โอนจ่าย</span>
                          </span>
                          <span className="font-mono font-bold text-emerald-800 shrink-0">
                            ฿{totalPaidTransfer.toFixed(2)}
                          </span>
                        </div>
                        <div className="bg-blue-50/50 border border-blue-100 rounded-xl px-3 py-2 flex items-center justify-between gap-1.5 min-w-0">
                          <span className="flex items-center space-x-1 text-blue-700 font-semibold truncate">
                            <Banknote size={13} className="shrink-0" />
                            <span>เงินสด</span>
                          </span>
                          <span className="font-mono font-bold text-blue-800 shrink-0">
                            ฿{totalPaidCash.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* การ์ดสรุป 5 ช่อง (กดที่วันทำงาน / เวลาสาย เพื่อเปิดป๊อปอัปได้) */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => handleOpenDailyModal('all')}
                  className="w-full bg-white hover:bg-emerald-50/40 active:scale-[0.98] p-3.5 sm:p-4 rounded-2xl border border-gray-100 hover:border-emerald-200 shadow-sm flex items-center justify-between gap-2 min-w-0 transition cursor-pointer text-left"
                >
                  <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 bg-emerald-100/70 text-emerald-700 rounded-xl flex items-center justify-center shrink-0">
                      <CheckCircle2 size={18} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">
                        {isPartTime ? 'ชั่วโมงทำงาน' : 'วันทำงาน'}
                      </span>
                      <span className="text-sm sm:text-base font-extrabold text-gray-800 font-mono truncate block">
                        {isPartTime ? `${hoursWorked} ชม.` : `${daysWorked} วัน`}
                      </span>
                    </div>
                  </div>
                  <ChevronRight size={15} className="text-gray-300 shrink-0" />
                </button>

                <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-purple-100/70 text-purple-700 rounded-xl flex items-center justify-center shrink-0">
                    <Calendar size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">วันลาอนุมัติ</span>
                    <span className="text-sm sm:text-base font-extrabold text-gray-800 font-mono truncate block">{leaveDays} วัน</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenDailyModal(lateDailyCount > 0 ? 'late' : 'all')}
                  className="w-full bg-white hover:bg-orange-50/40 active:scale-[0.98] p-3.5 sm:p-4 rounded-2xl border border-gray-100 hover:border-orange-200 shadow-sm flex items-center justify-between gap-2 min-w-0 transition cursor-pointer text-left"
                >
                  <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 bg-orange-100/80 text-orange-700 rounded-xl flex items-center justify-center shrink-0">
                      <Clock size={18} />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">เวลาสาย</span>
                      <span className="text-sm sm:text-base font-extrabold text-gray-800 font-mono truncate block">{lateMinutes} นาที</span>
                    </div>
                  </div>
                  <ChevronRight size={15} className="text-gray-300 shrink-0" />
                </button>

                <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-blue-100/70 text-blue-700 rounded-xl flex items-center justify-center shrink-0">
                    <Banknote size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">เบิกล่วงหน้า</span>
                    <span className="text-sm sm:text-base font-extrabold text-gray-800 font-mono truncate block">
                      ฿{Number(advanceAmount || 0).toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="col-span-2 md:col-span-1 bg-white p-3.5 sm:p-4 rounded-2xl border border-teal-100 shadow-sm flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-teal-100/80 text-teal-700 rounded-xl flex items-center justify-center shrink-0">
                    <TrendingUp size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">ค่าโอที (OT)</span>
                    <span className="text-sm sm:text-base font-extrabold text-[#15803d] font-mono truncate block">
                      {otAmount > 0 ? `+฿${otAmount.toFixed(2)}` : '฿0.00'}
                    </span>
                  </div>
                </div>
              </div>

              {/* ปุ่มแถวเดียวสำหรับเปิดป๊อปอัปประวัติการลงเวลา & รายได้รายวัน */}
              <button
                type="button"
                onClick={() => handleOpenDailyModal('all')}
                className="w-full bg-white hover:bg-emerald-50/50 active:scale-[0.99] px-4 py-3.5 rounded-2xl border border-emerald-100 shadow-sm flex items-center justify-between gap-3 transition cursor-pointer text-left"
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <div className="w-9 h-9 bg-emerald-100/80 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                    <History size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-gray-800 text-xs sm:text-sm block truncate">
                      ประวัติการลงเวลา &amp; รายได้รายวัน
                    </span>
                    <span className="text-[11px] text-gray-400 block truncate">
                      {dailyRecords.length > 0
                        ? 'แตะเพื่อดูเวลาเข้า–ออก และยอดเงินแยกตามวัน'
                        : 'ยังไม่มีประวัติการลงเวลาในช่วงวันที่เลือก'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center space-x-1.5 shrink-0">
                  <span className="text-[10px] font-bold text-[#15803d] bg-emerald-50 border border-emerald-100 px-2.5 py-0.5 rounded-full">
                    {dailyRecords.length} รายการ
                  </span>
                  <ChevronRight size={18} className="text-gray-400" />
                </div>
              </button>

              {/* 2 คอลัมน์บนจอคอมพิวเตอร์: รายละเอียดยอดเงิน & หลักฐานการจ่ายเงินทั้งเดือน */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-start">
                {/* รายละเอียดสรุปรายรับ - รายหัก */}
                <div className="bg-white p-4 sm:p-5 rounded-3xl border border-gray-100 shadow-sm space-y-3 text-xs sm:text-sm">
                  <h3 className="font-bold text-gray-800 text-xs sm:text-sm border-b pb-2.5 flex items-center justify-between gap-2">
                    <span>รายละเอียดสรุปยอดเงิน</span>
                    <span className="text-[10px] sm:text-xs text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full font-semibold shrink-0">
                      คำนวณอัตโนมัติ
                    </span>
                  </h3>

                  <div className="flex justify-between items-center gap-2 text-gray-600">
                    <span className="min-w-0">
                      {isPartTime
                        ? `ค่าจ้างรวม (${hoursWorked} ชม. × ฿${rateVal})`
                        : `ค่าจ้างรวม (${daysWorked} วัน × ฿${rateVal})`}
                    </span>
                    <span className="font-bold font-mono text-gray-800 shrink-0">฿{grossSalary.toFixed(2)}</span>
                  </div>

                  {otAmount > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center gap-2 text-teal-700">
                        <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                          <span>ค่าล่วงเวลา (OT)</span>
                          {otEntries.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowOtDetails((prev) => !prev)}
                              className="inline-flex items-center space-x-0.5 text-[10px] text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-1.5 py-0.5 rounded-md font-bold transition cursor-pointer"
                            >
                              <span>{showOtDetails ? `ซ่อน (${otEntries.length})` : `ดู (${otEntries.length} รายการ)`}</span>
                              {showOtDetails ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </button>
                          )}
                        </div>
                        <span className="font-bold font-mono shrink-0">+฿{otAmount.toFixed(2)}</span>
                      </div>

                      {otEntries.length > 0 && showOtDetails && (
                        <>
                          <div className="bg-teal-50/70 border border-teal-100 rounded-xl p-2.5 pr-2 space-y-1.5 max-h-36 overflow-y-auto">
                            {otEntries.map((item) => (
                              <div
                                key={item.id}
                                className="flex justify-between items-center gap-2 text-[11px] text-teal-900"
                              >
                                <span className="truncate">
                                  - {formatThaiDate(item.ot_date)}
                                  {item.note ? ` (${item.note})` : ''}
                                </span>
                                <span className="font-mono font-bold text-[#15803d] shrink-0">
                                  +฿{Number(item.amount || 0).toFixed(2)}
                                </span>
                              </div>
                            ))}
                          </div>
                          {otEntries.length > 4 && (
                            <p className="text-[10px] text-teal-600/80 text-right">
                              เลื่อนในกรอบเพื่อดูครบทั้ง {otEntries.length} รายการ
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {latePenalty > 0 && (
                    <div className="flex justify-between items-center gap-2 text-orange-600">
                      <span>หักมาสาย ({lateMinutes} นาที)</span>
                      <span className="font-bold font-mono shrink-0">-฿{latePenalty.toFixed(2)}</span>
                    </div>
                  )}

                  {advanceAmount > 0 && (
                    <div className="flex justify-between items-center gap-2 text-blue-600">
                      <span>หักเบิกล่วงหน้า</span>
                      <span className="font-bold font-mono shrink-0">-฿{advanceAmount.toFixed(2)}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t flex justify-between items-center gap-2 font-bold text-gray-700">
                    <span>ยอดสุทธิที่คำนวณได้</span>
                    <span className="font-mono text-emerald-800 text-sm sm:text-base shrink-0">฿{totalNetSalary.toFixed(2)}</span>
                  </div>

                  {totalPaidTransfer > 0 && (
                    <div className="flex justify-between items-center gap-2 text-emerald-700 font-semibold bg-emerald-50/80 p-2.5 rounded-xl">
                      <span className="flex items-center space-x-1.5">
                        <CreditCard size={14} className="shrink-0" />
                        <span>หัก โอนจ่ายแล้ว</span>
                      </span>
                      <span className="font-mono font-bold shrink-0">-฿{totalPaidTransfer.toFixed(2)}</span>
                    </div>
                  )}

                  {totalPaidCash > 0 && (
                    <div className="flex justify-between items-center gap-2 text-blue-700 font-semibold bg-blue-50/80 p-2.5 rounded-xl">
                      <span className="flex items-center space-x-1.5">
                        <Banknote size={14} className="shrink-0" />
                        <span>หัก จ่ายเงินสดแล้ว</span>
                      </span>
                      <span className="font-mono font-bold shrink-0">-฿{totalPaidCash.toFixed(2)}</span>
                    </div>
                  )}

                  {isCoveredByOther ? (
                    <div className="pt-2 border-t flex justify-between items-center gap-2 text-xs sm:text-sm bg-indigo-50/70 p-2.5 rounded-xl text-indigo-900">
                      <span className="font-bold flex items-center space-x-1.5">
                        <Layers size={15} className="text-indigo-600 shrink-0" />
                        <span>สถานะช่วงนี้</span>
                      </span>
                      <span className="font-bold text-indigo-700 shrink-0">
                        จ่ายครอบคลุมในรอบอื่นแล้ว
                      </span>
                    </div>
                  ) : isPartialOverlap ? (
                    <div className="pt-2 border-t bg-orange-50/80 p-2.5 rounded-xl text-orange-900 text-xs space-y-1">
                      <div className="flex justify-between items-center gap-2 font-bold">
                        <span className="flex items-center space-x-1">
                          <AlertTriangle size={14} className="text-orange-600 shrink-0" />
                          <span>ยอดที่จ่ายทับซ้อนรอบอื่น</span>
                        </span>
                        <span className="font-mono shrink-0">฿{overlapTotal.toFixed(2)}</span>
                      </div>
                      <p className="text-[11px] text-orange-800/90 leading-snug">
                        มีวันทำงานทับซ้อน {payrollCoverage.coveredDays}/{payrollCoverage.totalTargetDays} วัน กรุณาตรวจสอบรายการหลักฐานด้านล่าง
                      </p>
                    </div>
                  ) : (
                    <div className="pt-2 border-t flex justify-between items-center gap-2 text-sm sm:text-base">
                      <span className="font-bold text-gray-800">ยอดคงเหลือที่ยังไม่จ่าย</span>
                      <span
                        className={`font-black font-mono text-base sm:text-lg shrink-0 ${
                          remainingUnpaid > 0 ? 'text-orange-600' : 'text-[#15803d]'
                        }`}
                      >
                        ฿{remainingUnpaid.toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>

                {/* ส่วนหลักฐานการจ่ายเงินทั้งหมดของเดือนนี้ + รอบที่ทับซ้อน */}
                {slipsSection}
              </div>
            </>
          )}
        </div>
      </div>

      {/* MODAL แสดงสลิปโอนเงิน / ใบจ่ายเงินสด + รายละเอียดรายการเงินได้/รายการหัก */}
      {showSlipModal && selectedSlip && (
        <div
          onClick={() => setShowSlipModal(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
          >
            <div className="p-4 px-5 border-b flex justify-between items-center gap-2 bg-white shrink-0">
              <div className="min-w-0 text-left">
                <h3 className="font-bold text-gray-800 text-base sm:text-lg truncate">
                  {isSelectedCash ? 'ใบจ่ายเงินเดือน (เงินสด)' : 'สลิปการโอนเงิน'}
                </h3>
                <p
                  className={`text-xs sm:text-sm font-semibold mt-0.5 truncate ${
                    isSelectedCash ? 'text-blue-700' : 'text-emerald-700'
                  }`}
                >
                  งวด: {selectedSlip.month} ({selectedSlip.periodLabel || getPeriodLabel(selectedSlip.period)})
                </p>
              </div>
              <div className="flex items-center space-x-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handlePreviewPayslipImage(selectedSlip)}
                  className={`px-2.5 py-1.5 border rounded-xl text-xs font-bold flex items-center space-x-1 transition cursor-pointer ${
                    isSelectedCash
                      ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
                      : 'bg-emerald-50 hover:bg-emerald-100 text-[#15803d] border-emerald-200'
                  }`}
                >
                  <Eye size={14} />
                  <span>รูปใบแจ้งยอด</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSlipModal(false)}
                  className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm flex-1">
              <div
                className={`p-4 rounded-3xl border text-center ${
                  isSelectedCash
                    ? 'bg-blue-50/70 border-blue-100'
                    : 'bg-emerald-50/70 border-emerald-100'
                }`}
              >
                <span className="text-gray-500 text-xs font-medium block">
                  {isSelectedCash ? 'ยอดเงินสดสุทธิที่ได้รับ' : 'ยอดเงินโอนสุทธิ'}
                </span>
                <span
                  className={`text-3xl font-black font-mono mt-1 block ${
                    isSelectedCash ? 'text-blue-700' : 'text-[#15803d]'
                  }`}
                >
                  ฿{Number(selectedSlip.net_amount || 0).toFixed(2)}
                </span>
                <div className="mt-2 flex items-center justify-center flex-wrap gap-1.5">
                  <div
                    className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/90 border ${
                      isSelectedCash ? 'border-blue-200 text-blue-700' : 'border-emerald-200 text-emerald-700'
                    }`}
                  >
                    {isSelectedCash ? (
                      <>
                        <Banknote size={13} />
                        <span>วิธีจ่าย: เงินสด</span>
                      </>
                    ) : (
                      <>
                        <CreditCard size={13} />
                        <span>วิธีจ่าย: โอนเงิน</span>
                      </>
                    )}
                  </div>
                  {selectedSlip.relation && (
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        getRelationBadge(selectedSlip.relation).className
                      }`}
                    >
                      {getRelationBadge(selectedSlip.relation).text}
                    </span>
                  )}
                </div>
                <span className="block text-[11px] text-gray-500 mt-1.5">
                  {isSelectedCash ? 'จ่ายเงินสดเมื่อ' : 'โอนเมื่อ'}{' '}
                  {new Date(selectedSlip.created_at).toLocaleDateString('th-TH')}
                </span>
              </div>

              {/* รายละเอียดการคำนวณในรายการนี้ */}
              <div className="bg-gray-50 p-3.5 rounded-2xl border border-gray-100 space-y-2 text-xs">
                <div className="flex justify-between items-center gap-2 text-gray-600">
                  <span>ค่าจ้างพื้นฐาน:</span>
                  <span className="font-mono font-bold text-gray-800 shrink-0">
                    ฿{Number(selectedSlip.gross_amount || 0).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2 text-teal-700">
                  <span>ค่าล่วงเวลา (OT):</span>
                  <span className="font-mono font-bold shrink-0">
                    {Number(selectedSlip.ot_amount || 0) > 0
                      ? `+฿${Number(selectedSlip.ot_amount || 0).toFixed(2)}`
                      : '฿0.00'}
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2 text-red-600">
                  <span>หักมาสาย:</span>
                  <span className="font-mono font-bold shrink-0">
                    -฿{Number(selectedSlip.late_penalty || 0).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2 text-red-600">
                  <span>หักเบิกล่วงหน้า:</span>
                  <span className="font-mono font-bold shrink-0">
                    -฿{Number(selectedSlip.advance_deduction || 0).toFixed(2)}
                  </span>
                </div>
              </div>

              {loadingSlipProof ? (
                <div className="py-8 flex flex-col items-center justify-center space-y-2 text-xs sm:text-sm text-gray-400 bg-gray-50 rounded-2xl border">
                  <Loader2 size={22} className="animate-spin text-emerald-600" />
                  <span>กำลังโหลดรูปหลักฐาน...</span>
                </div>
              ) : selectedSlip.transfer_slip_url ? (
                <div className="border rounded-2xl p-3 bg-gray-50 text-center space-y-2.5">
                  <img
                    src={selectedSlip.transfer_slip_url}
                    alt={isSelectedCash ? 'หลักฐานการรับเงินสด' : 'สลิปโอนเงิน'}
                    className="w-full max-h-72 sm:max-h-80 object-contain rounded-xl mx-auto shadow-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      downloadDataUrl(
                        selectedSlip.transfer_slip_url,
                        `${isSelectedCash ? 'CashReceipt' : 'TransferSlip'}_${selectedSlip.month || 'Payment'}.png`
                      )
                    }
                    className={`px-3.5 py-2 border rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 shadow-xs transition active:scale-95 cursor-pointer ${
                      isSelectedCash
                        ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-[#15803d] border-emerald-200'
                    }`}
                  >
                    <Download size={14} />
                    <span>
                      {isSelectedCash ? 'บันทึกรูปหลักฐานรับเงินสด' : 'บันทึกรูปสลิปโอนเงิน'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="py-8 text-center text-xs sm:text-sm text-gray-400 italic bg-gray-50 rounded-2xl border">
                  {isSelectedCash
                    ? 'ชำระด้วยเงินสดเรียบร้อยแล้ว (ไม่มีรูปหลักฐานแนบ)'
                    : 'ไม่มีไฟล์รูปภาพสลิปการโอน'}
                </div>
              )}
            </div>

            <div className="p-4 bg-gray-50 border-t shrink-0">
              <button
                type="button"
                onClick={() => setShowSlipModal(false)}
                className={`w-full py-3 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm cursor-pointer ${
                  isSelectedCash
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-[#15803d] hover:bg-emerald-800'
                }`}
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ประวัติการลงเวลา & รายได้รายวัน */}
      {showDailyModal && (
        <div
          onClick={() => setShowDailyModal(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88dvh] overflow-hidden text-left"
          >
            {/* Header ป๊อปอัป */}
            <div className="p-4 px-5 border-b flex justify-between items-center gap-2 bg-white shrink-0">
              <div className="flex items-center space-x-2.5 min-w-0">
                <div className="w-9 h-9 bg-emerald-100/80 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <History size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-gray-800 text-sm sm:text-base truncate">
                    ประวัติการลงเวลา &amp; รายได้รายวัน
                  </h3>
                  <p className="text-[11px] text-gray-500 truncate">
                    {selectedPeriod === 'custom'
                      ? `${formatShortDate(customStartDate)} – ${formatShortDate(customEndDate)}`
                      : `รอบ ${currentPeriodLabel}`}{' '}
                    ({dailyRecords.length} รายการ)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDailyModal(false)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* สรุปย่อ + ตัวกรอง (ตรึงไว้ด้านบนไม่เลื่อนหาย) */}
            <div className="px-4 pt-3 pb-2.5 border-b border-gray-100 space-y-2.5 bg-white shrink-0">
              <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="bg-emerald-50/70 border border-emerald-100 rounded-xl py-1.5 px-2">
                  <span className="text-emerald-700/80 block text-[10px]">
                    {isPartTime ? 'รวมชั่วโมง' : 'วันทำงาน'}
                  </span>
                  <span className="font-mono font-bold text-emerald-800">
                    {isPartTime ? `${hoursWorked} ชม.` : `${daysWorked} วัน`}
                  </span>
                </div>
                <div className="bg-teal-50/70 border border-teal-100 rounded-xl py-1.5 px-2">
                  <span className="text-teal-700/80 block text-[10px]">ค่า OT รวม</span>
                  <span className="font-mono font-bold text-[#15803d]">
                    {otAmount > 0 ? `+฿${otAmount.toFixed(2)}` : '฿0.00'}
                  </span>
                </div>
                <div className="bg-orange-50/70 border border-orange-100 rounded-xl py-1.5 px-2">
                  <span className="text-orange-700/80 block text-[10px]">หักมาสาย</span>
                  <span className="font-mono font-bold text-orange-700">
                    {latePenalty > 0 ? `-฿${latePenalty.toFixed(2)}` : '฿0.00'}
                  </span>
                </div>
              </div>

              {dailyRecords.length > 0 && (
                <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-2xl text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setDailyFilter('all');
                      setVisibleDailyCount(DAILY_PAGE_SIZE);
                      setExpandedDailyId(null);
                    }}
                    className={`py-1.5 px-1 rounded-xl font-bold text-[11px] transition cursor-pointer truncate ${
                      dailyFilter === 'all' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-500'
                    }`}
                  >
                    ทั้งหมด ({dailyRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDailyFilter('present');
                      setVisibleDailyCount(DAILY_PAGE_SIZE);
                      setExpandedDailyId(null);
                    }}
                    className={`py-1.5 px-1 rounded-xl font-bold text-[11px] transition cursor-pointer truncate ${
                      dailyFilter === 'present' ? 'bg-white text-emerald-700 shadow-xs' : 'text-gray-500'
                    }`}
                  >
                    ตรงเวลา ({onTimeDailyCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDailyFilter('late');
                      setVisibleDailyCount(DAILY_PAGE_SIZE);
                      setExpandedDailyId(null);
                    }}
                    className={`py-1.5 px-1 rounded-xl font-bold text-[11px] transition cursor-pointer truncate ${
                      dailyFilter === 'late' ? 'bg-white text-orange-600 shadow-xs' : 'text-gray-500'
                    }`}
                  >
                    มาสาย ({lateDailyCount})
                  </button>
                </div>
              )}
            </div>

            {/* รายการรายวัน (เลื่อนดูภายในป๊อปอัปได้) */}
            <div className="p-4 overflow-y-auto overscroll-contain flex-1 space-y-2.5">
              {filteredDailyRecords.length === 0 ? (
                <div className="bg-gray-50 p-8 rounded-2xl border border-gray-100 text-center text-xs sm:text-sm text-gray-400">
                  {dailyRecords.length === 0
                    ? 'ยังไม่มีประวัติการลงเวลาในช่วงวันที่เลือก'
                    : 'ไม่พบรายการลงเวลาตามตัวกรองที่เลือก'}
                </div>
              ) : (
                <>
                  <div className="divide-y divide-gray-100">
                    {visibleDailyRecords.map((item) => {
                      const isExpanded = expandedDailyId === item.id;
                      return (
                        <div key={item.id} className="py-2.5 first:pt-0.5 last:pb-0.5">
                          <button
                            type="button"
                            onClick={() => setExpandedDailyId(isExpanded ? null : item.id)}
                            className="w-full text-left flex items-start justify-between gap-2.5 rounded-2xl p-1.5 -mx-1.5 hover:bg-gray-50/80 transition cursor-pointer"
                          >
                            <div className="min-w-0 space-y-1 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-gray-800 text-xs sm:text-sm">
                                  {formatWorkDateThai(item.workDate)}
                                </span>
                                <span className="text-[10px] text-gray-400">
                                  (กะ {item.shiftStart}
                                  {item.shiftEnd ? `–${item.shiftEnd}` : ''})
                                </span>
                                {item.lateMinutes > 0 ? (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-orange-50 text-orange-700 border border-orange-200/70">
                                    สาย {item.lateMinutes} น.
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                    ปกติ
                                  </span>
                                )}
                                {item.otAmount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200/70">
                                    OT +฿{item.otAmount.toFixed(2)}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-1.5 text-xs font-mono text-gray-600">
                                <span className="font-semibold text-gray-700">
                                  {formatTimeShort(item.clockIn)}
                                </span>
                                <span className="text-gray-300">–</span>
                                {item.clockOut ? (
                                  <span className="font-semibold text-gray-700">
                                    {formatTimeShort(item.clockOut)} น.
                                  </span>
                                ) : (
                                  <span className="font-sans text-[11px] font-semibold text-amber-600">
                                    ยังไม่ลงเวลาออก
                                  </span>
                                )}
                                {!item.isIncomplete && (
                                  <span className="font-sans text-[11px] text-gray-400">
                                    ({item.hoursWorked} ชม.)
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center space-x-1.5 shrink-0 pt-0.5">
                              <div className="text-right">
                                <span className="font-extrabold font-mono text-sm sm:text-base text-[#15803d] block leading-tight">
                                  ฿{item.netPay.toFixed(2)}
                                </span>
                                <span className="text-[10px] text-gray-400 block">สุทธิวันนี้</span>
                              </div>
                              {isExpanded ? (
                                <ChevronUp size={16} className="text-gray-400 shrink-0" />
                              ) : (
                                <ChevronDown size={16} className="text-gray-400 shrink-0" />
                              )}
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="mt-2 bg-gray-50 border border-gray-100 rounded-2xl p-3 space-y-1.5 text-xs">
                              <div className="flex justify-between items-center gap-2 text-gray-600">
                                <span>
                                  {isPartTime
                                    ? `ค่าจ้างพื้นฐาน (${item.hoursWorked} ชม. × ฿${rateVal})`
                                    : `ค่าจ้างรายวัน (฿${rateVal})`}
                                </span>
                                <span className="font-mono font-bold text-gray-800 shrink-0">
                                  ฿{item.basePay.toFixed(2)}
                                </span>
                              </div>

                              {item.otItems.length > 0 && (
                                <div className="space-y-1 pt-0.5">
                                  {item.otItems.map((ot) => (
                                    <div
                                      key={ot.id}
                                      className="flex justify-between items-center gap-2 text-teal-700"
                                    >
                                      <span className="truncate">
                                        ค่าล่วงเวลา (OT){ot.note ? ` • ${ot.note}` : ''}
                                      </span>
                                      <span className="font-mono font-bold shrink-0">
                                        +฿{Number(ot.amount || 0).toFixed(2)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {item.latePenalty > 0 && (
                                <div className="flex justify-between items-center gap-2 text-orange-600">
                                  <span>
                                    หักมาสาย ({item.lateMinutes} นาที × ฿{penaltyRateVal})
                                  </span>
                                  <span className="font-mono font-bold shrink-0">
                                    -฿{item.latePenalty.toFixed(2)}
                                  </span>
                                </div>
                              )}

                              {isPartTime && item.isIncomplete && (
                                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/70 rounded-xl px-2.5 py-1.5">
                                  ยังไม่ได้ลงเวลาออกงาน จึงยังไม่นำชั่วโมงของวันนี้มาคำนวณค่าจ้าง
                                </p>
                              )}

                              <div className="pt-1.5 mt-1 border-t border-gray-200/80 flex justify-between items-center font-bold text-gray-800">
                                <span>รวมสุทธิวันนี้</span>
                                <span className="font-mono text-[#15803d]">
                                  ฿{item.netPay.toFixed(2)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {remainingDailyCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setVisibleDailyCount((prev) => prev + DAILY_PAGE_SIZE)}
                      className="w-full py-2.5 bg-emerald-50/70 hover:bg-emerald-100/70 text-[#15803d] font-bold text-xs rounded-2xl border border-emerald-200/80 flex items-center justify-center space-x-1 transition cursor-pointer"
                    >
                      <ChevronDown size={15} />
                      <span>ดูเพิ่มเติม (เหลืออีก {remainingDailyCount} รายการ)</span>
                    </button>
                  )}

                  {filteredDailyRecords.length > DAILY_PAGE_SIZE && remainingDailyCount === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleDailyCount(DAILY_PAGE_SIZE);
                        setExpandedDailyId(null);
                      }}
                      className="w-full py-2 text-gray-400 hover:text-gray-600 font-semibold text-xs flex items-center justify-center space-x-1 transition cursor-pointer"
                    >
                      <ChevronUp size={14} />
                      <span>ย่อรายการ</span>
                    </button>
                  )}

                  {(advanceAmount > 0 || unmatchedOtEntries.length > 0) && (
                    <div className="pt-2 border-t border-gray-100 space-y-1 text-[11px] text-gray-500">
                      {advanceAmount > 0 && (
                        <p>
                          - ยอดสุทธิรายวันยังไม่หักเงินเบิกล่วงหน้า (฿{advanceAmount.toFixed(2)}) ซึ่งถูกหักรวมในยอดสรุปรอบนี้แล้ว
                        </p>
                      )}
                      {unmatchedOtEntries.length > 0 && (
                        <p className="text-teal-700">
                          - มีรายการ OT อีก {unmatchedOtEntries.length} รายการในวันที่ไม่มีประวัติลงเวลา (รวมอยู่ในยอดค่าโอทีด้านบนแล้ว)
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer ป๊อปอัป */}
            <div className="p-4 bg-gray-50 border-t shrink-0">
              <button
                type="button"
                onClick={() => setShowDailyModal(false)}
                className="w-full py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm cursor-pointer"
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal แสดงตัวอย่างรูปใบแจ้งรายละเอียดเงินเดือนก่อนบันทึก */}
      <PayslipImagePreviewModal
        isOpen={!!previewSlipData}
        onClose={() => setPreviewSlipData(null)}
        imageDataUrl={previewSlipData?.dataUrl}
        fileName={previewSlipData?.fileName}
        empName={previewSlipData?.empName}
      />

      {/* BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md sm:max-w-lg bg-white/95 backdrop-blur-md rounded-3xl shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('home') : onBack())}
          className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={22} className="text-gray-400" />
          <span className="text-[10px] sm:text-xs mt-0.5">หน้าแรก</span>
        </button>

        <button
          type="button"
          className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer"
        >
          <Wallet size={22} className="text-[#15803d]" />
          <span className="text-[10px] sm:text-xs mt-0.5">เงินเดือน</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('profile') : onBack())}
          className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <User size={22} className="text-gray-400" />
          <span className="text-[10px] sm:text-xs mt-0.5">ฉัน</span>
        </button>
      </div>
    </div>
  );
}