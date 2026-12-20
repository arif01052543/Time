import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, Calendar, Clock, CheckCircle2,
  Banknote, FileText, X, ChevronDown, ChevronUp,
  Home, Wallet, User, ChevronRight, FileCheck, Eye, Download, TrendingUp
} from 'lucide-react';
import {
  calculateLateMinutes,
  calculateEntryHours,
  toLocalDateStr,
  formatThaiDate,
  generateEmployeePayslipDataUrl,
  downloadDataUrl
} from '../admin/payroll/payrollHelpers';
import PayslipImagePreviewModal from '../admin/payroll/PayslipImagePreviewModal';

// แคชข้อมูลชั่วคราวในหน่วยความจำ เพื่อให้เปิดหน้าหรือสลับแท็บกลับมาแสดงผลได้ทันที
const empPayrollCache = {};

export default function EmployeePayroll({ currentUser, selectedBranch, onBack, onTabChange }) {
  const [loading, setLoading] = useState(true);
  const [shopInfo, setShopInfo] = useState(selectedBranch || currentUser?.shops || null);

  const periodOptions = [
    { value: 'full', label: 'เต็มเดือน (1 - สิ้นเดือน)' },
    { value: 'half1', label: 'งวดแรก (วันที่ 1 - 15)' },
    { value: 'half2', label: 'งวดหลัง (16 - สิ้นเดือน)' },
    { value: 'week1', label: 'ราย 7 วัน: งวดที่ 1 (1 - 7)' },
    { value: 'week2', label: 'ราย 7 วัน: งวดที่ 2 (8 - 14)' },
    { value: 'week3', label: 'ราย 7 วัน: งวดที่ 3 (15 - 21)' },
    { value: 'week4', label: 'ราย 7 วัน: งวดที่ 4 (22 - สิ้นเดือน)' },
    { value: 'custom', label: 'กำหนดช่วงวันที่เอง' }
  ];

  const periodLabelMap = Object.fromEntries(periodOptions.map((p) => [p.value, p.label]));

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [selectedPeriod, setSelectedPeriod] = useState('full');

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

  const isPartTime = currentUser?.employment_type === 'part_time';
  const targetShopId = selectedBranch?.id || currentUser?.shop_id || shopInfo?.id;

  const handleMonthChange = (newMonth) => {
    setSelectedMonth(newMonth);
    if (newMonth) {
      const [y, m] = newMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      setCustomStartDate(`${newMonth}-01`);
      setCustomEndDate(`${newMonth}-${String(lastDay).padStart(2, '0')}`);
    }
  };

  // ดึงเฉพาะชื่อร้าน (ถ้ายังไม่มีใน state)
  useEffect(() => {
    const shopId = selectedBranch?.id || currentUser?.shop_id || currentUser?.shops?.id;
    if (!shopId || shopInfo?.shop_name) return;

    setActiveShopId(shopId);
    supabase
      .from('shops')
      .select('id, shop_name')
      .eq('id', shopId)
      .single()
      .then(({ data, error }) => {
        if (!error && data) setShopInfo(data);
      });
  }, [currentUser, selectedBranch]);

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

  // ตัวเลขสรุปยอดเงิน
  const [grossSalary, setGrossSalary] = useState(0);
  const [totalNetSalary, setTotalNetSalary] = useState(0);
  const [totalPaidAmount, setTotalPaidAmount] = useState(0);
  const [remainingUnpaid, setRemainingUnpaid] = useState(0);

  // ข้อมูลสลิปโอนเงินจากแอดมิน & พรีวิวรูปสลิป
  const [paidSlips, setPaidSlips] = useState([]);
  const [selectedSlip, setSelectedSlip] = useState(null);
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
    if (!currentUser?.id) return;
    if (selectedPeriod === 'custom' && (!customStartDate || !customEndDate)) return;

    if (targetShopId) {
      setActiveShopId(targetShopId);
    }

    fetchEmployeePayrollData();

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
          fetchEmployeePayrollData(true);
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
          fetchEmployeePayrollData(true);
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
    setGrossSalary(summary.grossSalary);
    setTotalNetSalary(summary.totalNetSalary);
    setPaidSlips(summary.paidSlips);
    setTotalPaidAmount(summary.totalPaidAmount);
    setRemainingUnpaid(summary.remainingUnpaid);
  };

  const fetchEmployeePayrollData = async (forceRefresh = false) => {
    const periodKey = getActivePeriodKey();
    const cacheKey = `${currentUser.id}_${targetShopId || 'all'}_${selectedMonth}_${periodKey}`;

    if (targetShopId) {
      setActiveShopId(targetShopId);
    }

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

      let schedQuery = supabase
        .from('employee_schedules')
        .select('work_date, start_time, is_off_day')
        .eq('employee_id', currentUser.id)
        .gte('work_date', startDateStr)
        .lte('work_date', endDateStr);
      if (targetShopId) schedQuery = schedQuery.eq('shop_id', targetShopId);

      let timeQuery = supabase
        .from('time_entries')
        .select('clock_in, clock_out, created_at')
        .eq('user_id', currentUser.id)
        .gte('created_at', startIso)
        .lte('created_at', endIso);
      if (targetShopId) timeQuery = timeQuery.eq('shop_id', targetShopId);

      let leaveQuery = supabase
        .from('leaves')
        .select('start_date, end_date')
        .eq('user_id', currentUser.id)
        .eq('status', 'approved')
        .gte('created_at', startIso)
        .lte('created_at', endIso);
      if (targetShopId) leaveQuery = leaveQuery.eq('shop_id', targetShopId);

      let advQuery = supabase
        .from('advances')
        .select('amount')
        .eq('user_id', currentUser.id)
        .eq('status', 'approved')
        .gte('created_at', startIso)
        .lte('created_at', endIso);
      if (targetShopId) advQuery = advQuery.eq('shop_id', targetShopId);

      let otQuery = supabase
        .from('ot_entries')
        .select('id, ot_date, amount, note, created_at')
        .eq('user_id', currentUser.id)
        .gte('ot_date', startDateStr)
        .lte('ot_date', endDateStr)
        .order('ot_date', { ascending: true })
        .order('created_at', { ascending: true });
      if (targetShopId) otQuery = otQuery.eq('shop_id', targetShopId);

      // ไม่ดึง transfer_slip_url (รูปขนาดใหญ่) ออกมาตอนโหลดหน้าแรก ค่อยดึงตอนกดดูสลิป
      let slipQuery = supabase
        .from('payrolls')
        .select('id, month, period, gross_amount, ot_amount, late_penalty, advance_deduction, net_amount, created_at')
        .eq('user_id', currentUser.id)
        .eq('month', selectedMonth)
        .eq('period', periodKey)
        .order('created_at', { ascending: false });
      if (targetShopId) slipQuery = slipQuery.eq('shop_id', targetShopId);

      // ยิงทั้ง 6 คำสั่งพร้อมกันในรอบเดียว
      const [schedRes, timeRes, leaveRes, advRes, otRes, slipRes] = await Promise.all([
        schedQuery,
        timeQuery,
        leaveQuery,
        advQuery,
        otQuery,
        slipQuery
      ]);

      const otRows = otRes.error ? [] : otRes.data || [];

      let slipRows = [];
      if (slipRes.error) {
        const errMsg = String(slipRes.error.message || '').toLowerCase();
        if (errMsg.includes('ot_amount') || slipRes.error.code === '42703') {
          let fallbackSlipQuery = supabase
            .from('payrolls')
            .select('id, month, period, gross_amount, late_penalty, advance_deduction, net_amount, created_at')
            .eq('user_id', currentUser.id)
            .eq('month', selectedMonth)
            .eq('period', periodKey)
            .order('created_at', { ascending: false });
          if (targetShopId) fallbackSlipQuery = fallbackSlipQuery.eq('shop_id', targetShopId);
          const fallbackSlipRes = await fallbackSlipQuery;
          if (!fallbackSlipRes.error) slipRows = fallbackSlipRes.data || [];
        } else {
          throw slipRes.error;
        }
      } else {
        slipRows = slipRes.data || [];
      }

      const scheduleMap = {};
      (schedRes.data || []).forEach((s) => {
        scheduleMap[s.work_date] = s;
      });

      const entries = timeRes.data || [];
      const workedCount = entries.length;

      let totalLateMins = 0;
      let rawHours = 0;
      let missingOutCount = 0;

      entries.forEach((entry) => {
        const clockInStr = entry.clock_in || entry.created_at;
        const workDate = toLocalDateStr(clockInStr);
        const daySched = scheduleMap[workDate];
        const effectiveStart = daySched?.start_time || currentUser.work_start || '16:00';

        totalLateMins += calculateLateMinutes(clockInStr, effectiveStart);

        const { hours, isIncomplete } = calculateEntryHours(entry);
        rawHours += hours;
        if (isIncomplete) missingOutCount += 1;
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

      const rate = Number(currentUser.salary_rate) || 0;
      const penaltyRate = Number(currentUser.late_penalty_rate) || 0;

      const gross = isPartTime
        ? Number((totalHours * rate).toFixed(2))
        : Number((workedCount * rate).toFixed(2));
      const penalty = Number((totalLateMins * penaltyRate).toFixed(2));
      const net = Math.max(0, Number((gross + totalOt - penalty - totalAdv).toFixed(2)));

      const paidSum = slipRows.reduce((sum, item) => sum + Number(item.net_amount || 0), 0);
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
        grossSalary: gross,
        totalNetSalary: net,
        paidSlips: slipRows,
        totalPaidAmount: paidSum,
        remainingUnpaid: remaining
      };

      empPayrollCache[cacheKey] = summary;
      applySummaryState(summary);
    } catch (err) {
      console.error('Error fetching employee payroll:', err);
    } finally {
      setLoading(false);
    }
  };

  // โหลดรูปสลิปโอนเงินเฉพาะตอนกดเปิดดูรายละเอียดใบนั้น
  const handleOpenSlip = async (slip) => {
    setSelectedSlip(slip);
    setShowSlipModal(true);

    if (slip?.id && !slip.transfer_slip_url) {
      try {
        const { data } = await supabase
          .from('payrolls')
          .select('transfer_slip_url')
          .eq('id', slip.id)
          .single();

        if (data?.transfer_slip_url) {
          setSelectedSlip((prev) =>
            prev && prev.id === slip.id ? { ...prev, transfer_slip_url: data.transfer_slip_url } : prev
          );
          setPaidSlips((prev) =>
            prev.map((s) => (s.id === slip.id ? { ...s, transfer_slip_url: data.transfer_slip_url } : s))
          );
        }
      } catch (err) {
        console.error('Error loading transfer slip image:', err);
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

  const getSlipPeriodText = (periodCode) => {
    if (!periodCode) return '';
    if (periodLabelMap[periodCode]) return periodLabelMap[periodCode];
    if (String(periodCode).startsWith('custom_')) {
      const [, s, e] = String(periodCode).split('_');
      if (s && e) return `${formatShortDate(s)} - ${formatShortDate(e)}`;
      return 'กำหนดช่วงวันที่เอง';
    }
    return periodCode;
  };

  // สร้างและเปิดดูรูปสลิปเงินเดือนก่อนบันทึก (เหมือนฝั่งแอดมิน)
  const handlePreviewPayslipImage = (slipObj = null) => {
    const { start, end } = getDateRange();
    const latestSlip = slipObj || paidSlips[0] || null;
    const paidData = latestSlip
      ? {
          grossAmount: Number(latestSlip.gross_amount ?? grossSalary),
          otAmount: Number(latestSlip.ot_amount ?? 0),
          latePenalty: Number(latestSlip.late_penalty ?? latePenalty),
          advanceDeduction: Number(latestSlip.advance_deduction ?? advanceAmount),
          finalNet: Number(latestSlip.net_amount ?? totalNetSalary)
        }
      : null;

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
      periodText: `${formatDateDisplay(start)} – ${formatDateDisplay(end)}`,
      selectedMonth
    });

    if (generated) {
      setPreviewSlipData({
        ...generated,
        empName: currentUser?.name
      });
    }
  };

  const rateVal = Number(currentUser?.salary_rate) || 0;

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      <div className="flex-1 pb-28 w-full">
        {/* Header สีเขียวพร้อมปุ่มเลือกเดือนและเลือกงวด */}
        <div className="bg-[#15803d] p-4 sm:p-6 text-white rounded-b-3xl sm:rounded-b-4xl shadow-md sticky top-0 z-20 w-full">
          <div className="max-w-3xl lg:max-w-5xl mx-auto space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-3 min-w-0">
                <button
                  onClick={onBack}
                  className="w-10 h-10 bg-white/10 hover:bg-white/20 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
                >
                  <ArrowLeft size={20} />
                </button>
                <div className="min-w-0">
                  <h1 className="font-extrabold text-base sm:text-lg leading-tight truncate">ข้อมูลเงินเดือนของฉัน</h1>
                  <p className="text-[11px] sm:text-xs text-emerald-100 font-light truncate">
                    ชื่อร้าน: {shopInfo?.shop_name || 'กำลังโหลดชื่อร้าน...'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handlePreviewPayslipImage()}
                className="bg-white text-[#15803d] hover:bg-emerald-50 font-bold text-xs px-3 py-2 rounded-2xl flex items-center space-x-1.5 shadow-md transition active:scale-95 cursor-pointer shrink-0"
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

              <div className="relative min-w-0">
                <button
                  onClick={() => setShowPeriodDropdown(!showPeriodDropdown)}
                  className="w-full flex items-center justify-between bg-[#0b4822] px-3 py-2 rounded-xl text-white font-semibold border border-emerald-500/50 hover:bg-[#093d1c] transition cursor-pointer"
                >
                  <span className="truncate text-xs sm:text-sm">{periodLabelMap[selectedPeriod]}</span>
                  <ChevronDown size={15} className="shrink-0 ml-1" />
                </button>

                {showPeriodDropdown && (
                  <div className="absolute top-11 left-0 sm:left-auto sm:right-0 w-full sm:w-64 bg-[#1b4332] text-white rounded-2xl shadow-2xl overflow-hidden z-30 border border-emerald-500/40 py-1 text-xs sm:text-sm font-medium max-h-64 overflow-y-auto">
                    {periodOptions.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => {
                          setSelectedPeriod(opt.value);
                          setShowPeriodDropdown(false);
                        }}
                        className={`w-full text-left px-3.5 py-2.5 transition cursor-pointer ${
                          selectedPeriod === opt.value
                            ? 'bg-[#2d6a4f] font-bold text-white'
                            : 'text-emerald-100 hover:bg-[#2d6a4f]/50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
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
          {loading ? (
            <div className="text-center py-16 text-xs sm:text-sm text-gray-400">กำลังคำนวณข้อมูลเงินเดือนตามช่วงเวลา...</div>
          ) : (
            <>
              {/* การ์ดแสดงยอดเงินรับสุทธิ และสถานะยอดโอน/ยังไม่โอน */}
              <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-emerald-100 relative overflow-hidden space-y-3.5">
                <div className="text-center pt-1">
                  <p className="text-xs sm:text-sm text-gray-500 font-medium px-2">
                    {selectedPeriod === 'custom'
                      ? `ประมาณการเงินเดือนรับสุทธิ (${formatShortDate(customStartDate)} - ${formatShortDate(customEndDate)})`
                      : `ประมาณการเงินเดือนรับสุทธิรอบ ${periodLabelMap[selectedPeriod]}`}
                  </p>
                  <h2 className="text-3xl sm:text-4xl font-black text-[#15803d] font-mono mt-1 mb-1">
                    ฿{totalNetSalary.toFixed(2)}
                  </h2>
                  <p className="text-xs text-gray-400">
                    อัตราค่าจ้าง: ฿{rateVal} / {isPartTime ? 'ชม. (พาร์ทไทม์)' : 'วัน (ประจำ)'}
                  </p>
                  {isPartTime && incompleteShifts > 0 && (
                    <p className="text-[11px] text-amber-600 font-semibold mt-1">
                      มี {incompleteShifts} กะที่ยังไม่ได้ลงเวลาออกงาน (ยังไม่นำมานับชั่วโมง)
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:gap-3 pt-3 border-t border-gray-100 text-xs sm:text-sm">
                  <div className="bg-emerald-50/70 p-3 rounded-2xl text-center border border-emerald-100 min-w-0">
                    <span className="text-xs text-emerald-700 font-medium block">โอนจ่ายแล้ว</span>
                    <span className="font-mono font-black text-emerald-800 text-sm sm:text-lg truncate block">
                      ฿{totalPaidAmount.toFixed(2)}
                    </span>
                  </div>

                  <div
                    className={`p-3 rounded-2xl text-center border min-w-0 ${
                      remainingUnpaid > 0
                        ? 'bg-orange-50/70 border-orange-200 text-orange-800'
                        : 'bg-gray-50 border-gray-200 text-gray-600'
                    }`}
                  >
                    <span className="text-xs font-medium block">ยังไม่ได้โอน</span>
                    <span className="font-mono font-black text-sm sm:text-lg truncate block">
                      ฿{remainingUnpaid.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* การ์ดสรุป 5 ช่อง (รวมค่าโอที OT) */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 sm:gap-3">
                <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center space-x-2.5 sm:space-x-3 min-w-0">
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

                <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-purple-100/70 text-purple-700 rounded-xl flex items-center justify-center shrink-0">
                    <Calendar size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">วันลาอนุมัติ</span>
                    <span className="text-sm sm:text-base font-extrabold text-gray-800 font-mono truncate block">{leaveDays} วัน</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-orange-100/80 text-orange-700 rounded-xl flex items-center justify-center shrink-0">
                    <Clock size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">เวลาสาย</span>
                    <span className="text-sm sm:text-base font-extrabold text-gray-800 font-mono truncate block">{lateMinutes} นาที</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-sm flex items-center space-x-2.5 sm:space-x-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-blue-100/70 text-blue-700 rounded-xl flex items-center justify-center shrink-0">
                    <Banknote size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-xs text-gray-400 block font-medium truncate">เบิกล่วงหน้า</span>
                    <span className="text-sm sm:text-base font-extrabold text-gray-800 font-mono truncate block">฿{advanceAmount}</span>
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

              {/* 2 คอลัมน์บนจอคอมพิวเตอร์: รายละเอียดยอดเงิน & สลิปหลักฐานโอนเงิน */}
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
                                  • {formatThaiDate(item.ot_date)}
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

                  {totalPaidAmount > 0 && (
                    <div className="flex justify-between items-center gap-2 text-emerald-700 font-semibold bg-emerald-50/80 p-2.5 rounded-xl">
                      <span>หัก โอนจ่ายแล้ว</span>
                      <span className="font-mono font-bold shrink-0">-฿{totalPaidAmount.toFixed(2)}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t flex justify-between items-center gap-2 text-sm sm:text-base">
                    <span className="font-bold text-gray-800">ยอดคงเหลือที่ยังไม่โอน</span>
                    <span
                      className={`font-black font-mono text-base sm:text-lg shrink-0 ${
                        remainingUnpaid > 0 ? 'text-orange-600' : 'text-[#15803d]'
                      }`}
                    >
                      ฿{remainingUnpaid.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* ส่วนสลิปเงินเดือนที่ได้รับจากแอดมิน */}
                <div className="bg-white p-4 sm:p-5 rounded-3xl border border-gray-100 shadow-sm space-y-3">
                  <h3 className="font-bold text-gray-800 text-xs sm:text-sm border-b pb-2.5 flex items-center space-x-1.5">
                    <FileText size={16} className="text-emerald-700 shrink-0" />
                    <span>สลิปหลักฐานโอนเงิน</span>
                  </h3>

                  {paidSlips.length === 0 ? (
                    <div className="bg-gray-50 p-5 rounded-2xl border border-gray-100 text-center text-xs sm:text-sm text-gray-400">
                      ยังไม่มีสลิปโอนเงินสำหรับ {selectedMonth} ({periodLabelMap[selectedPeriod]})
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {paidSlips.map((slip) => (
                        <div
                          key={slip.id}
                          onClick={() => handleOpenSlip(slip)}
                          className="bg-gray-50/70 p-3.5 rounded-2xl border border-emerald-200/80 shadow-xs flex justify-between items-center gap-2 cursor-pointer hover:bg-emerald-50/60 transition group"
                        >
                          <div className="flex items-center space-x-3 min-w-0">
                            <div className="w-10 h-10 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                              <FileCheck size={20} />
                            </div>
                            <div className="min-w-0">
                              <h4 className="font-bold text-gray-800 text-xs sm:text-sm group-hover:text-emerald-800 truncate">
                                สลิปเงินเดือนงวด {slip.month}
                              </h4>
                              <p className="text-[10px] sm:text-xs text-gray-400 truncate">
                                โอนแล้วเมื่อ {new Date(slip.created_at).toLocaleDateString('th-TH')}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center space-x-1.5 shrink-0">
                            <span className="font-mono font-bold text-emerald-700 text-xs sm:text-sm">
                              ฿{Number(slip.net_amount || 0).toFixed(2)}
                            </span>
                            <ChevronRight size={18} className="text-gray-300 group-hover:text-emerald-600" />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* MODAL แสดงสลิปการโอนเงิน + รายละเอียดรายการเงินได้/รายการหัก */}
      {showSlipModal && selectedSlip && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
            <div className="p-4 px-5 border-b flex justify-between items-center gap-2 bg-white shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-gray-800 text-base sm:text-lg truncate">สลิปการโอนเงิน</h3>
                <p className="text-xs sm:text-sm text-emerald-700 font-semibold mt-0.5 truncate">
                  งวด: {selectedSlip.month} ({getSlipPeriodText(selectedSlip.period)})
                </p>
              </div>
              <div className="flex items-center space-x-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handlePreviewPayslipImage(selectedSlip)}
                  className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] border border-emerald-200 rounded-xl text-xs font-bold flex items-center space-x-1 transition cursor-pointer"
                >
                  <Eye size={14} />
                  <span>รูปใบแจ้งยอด</span>
                </button>
                <button
                  onClick={() => setShowSlipModal(false)}
                  className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm flex-1">
              <div className="bg-emerald-50/70 p-4 rounded-3xl border border-emerald-100 text-center">
                <span className="text-gray-500 text-xs font-medium block">ยอดเงินโอนสุทธิ</span>
                <span className="text-3xl font-black text-[#15803d] font-mono mt-1 block">
                  ฿{Number(selectedSlip.net_amount || 0).toFixed(2)}
                </span>
              </div>

              {/* รายละเอียดการคำนวณในสลิปนี้ */}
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

              {selectedSlip.transfer_slip_url ? (
                <div className="border rounded-2xl p-3 bg-gray-50 text-center space-y-2.5">
                  <img
                    src={selectedSlip.transfer_slip_url}
                    alt="สลิปโอนเงิน"
                    className="w-full max-h-72 sm:max-h-80 object-contain rounded-xl mx-auto shadow-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      downloadDataUrl(
                        selectedSlip.transfer_slip_url,
                        `TransferSlip_${selectedSlip.month || 'Payment'}.png`
                      )
                    }
                    className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] border border-emerald-200 rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 shadow-xs transition active:scale-95 cursor-pointer"
                  >
                    <Download size={14} />
                    <span>บันทึกรูปสลิปโอนเงิน</span>
                  </button>
                </div>
              ) : (
                <div className="py-8 text-center text-xs sm:text-sm text-gray-400 italic bg-gray-50 rounded-2xl border">
                  ไม่มีไฟล์รูปภาพสลิปการโอน
                </div>
              )}
            </div>

            <div className="p-4 bg-gray-50 border-t shrink-0">
              <button
                onClick={() => setShowSlipModal(false)}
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
          onClick={() => (onTabChange ? onTabChange('home') : onBack())}
          className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={22} className="text-gray-400" />
          <span className="text-[10px] sm:text-xs mt-0.5">หน้าแรก</span>
        </button>

        <button className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer">
          <Wallet size={22} className="text-[#15803d]" />
          <span className="text-[10px] sm:text-xs mt-0.5">เงินเดือน</span>
        </button>

        <button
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