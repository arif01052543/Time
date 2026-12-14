import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, Calendar, ChevronDown, CheckCircle2,
  Banknote, FileText, Check, Home, Users,
  Calculator, Settings, Clock, CalendarRange, FileSpreadsheet, Download
} from 'lucide-react';

import {
  calculateLateMinutes,
  calculateEntryHours,
  toLocalDateStr,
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

// ย่อขนาดรูปสลิปโอนเงินก่อนแปลงเป็น Base64 ให้บันทึกไวและไม่หนักฐานข้อมูล
const compressSlipImage = (file, maxWidth = 800, quality = 0.75) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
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

export default function AdminPayroll({ selectedBranch, onBack, onTabChange }) {
  const [employees, setEmployees] = useState([]);
  const [filterType, setFilterType] = useState('full_time'); // 'full_time' | 'part_time'
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all'); // 'all' | 'pending' | 'paid'
  const [loading, setLoading] = useState(true);

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [selectedPeriod, setSelectedPeriod] = useState('full');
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

  const [paidRecords, setPaidRecords] = useState({});
  const [successToast, setSuccessToast] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [transferSlip, setTransferSlip] = useState(null);

  const handleMonthChange = (newMonth) => {
    setSelectedMonth(newMonth);
    if (newMonth) {
      const [y, m] = newMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      setCustomStart(`${newMonth}-01`);
      setCustomEnd(`${newMonth}-${String(lastDay).padStart(2, '0')}`);
    }
  };

  const getActivePeriodKey = () => {
    if (selectedPeriod === 'custom') {
      return `custom_${customStart}_${customEnd}`;
    }
    return selectedPeriod;
  };

  const getDateRange = () => {
    if (selectedPeriod === 'custom') {
      const [sy, sm, sd] = (customStart || `${selectedMonth}-01`).split('-').map(Number);
      const [ey, em, ed] = (customEnd || `${selectedMonth}-01`).split('-').map(Number);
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
    if (selectedPeriod === 'custom' && (!customStart || !customEnd)) return;
    if (selectedBranch?.id) {
      setActiveShopId(selectedBranch.id);
    }
    loadAllPayrollData();
  }, [selectedBranch, selectedMonth, selectedPeriod, customStart, customEnd]);

  // ดึงข้อมูลทั้งหมดพร้อมกันในรอบเดียว (ตัดรูป Base64 ออกทั้งหมดเพื่อให้คำนวณและแสดงผลทันที)
  const loadAllPayrollData = async () => {
    if (!selectedBranch?.id) {
      setEmployees([]);
      setPaidRecords({});
      setLoading(false);
      return;
    }

    const shopId = selectedBranch.id;
    const periodKey = getActivePeriodKey();
    const cacheKey = `${shopId}_${selectedMonth}_${periodKey}`;

    if (payrollCache[cacheKey]) {
      setEmployees(payrollCache[cacheKey].employees);
      setPaidRecords(payrollCache[cacheKey].paidRecords);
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

      // จังหวะที่ 1: ยิง 5 ตารางพร้อมกันทีเดียว (ไม่ดึง avatar_url, qr_code_url, transfer_slip_url)
      const [empRes, schedRes, timeRes, advRes, paidRes] = await Promise.all([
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
          .from('payrolls')
          .select('id, user_id, created_at, gross_amount, late_penalty, advance_deduction, net_amount')
          .eq('month', selectedMonth)
          .eq('period', periodKey)
          .eq('shop_id', shopId)
      ]);

      if (empRes.error) throw empRes.error;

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

      const cachedAvatars = avatarCacheByShop[shopId] || {};

      const updatedEmps = (empRes.data || []).map((emp) => {
        const entries = entriesByUser[emp.id] || [];
        const advances = advancesByUser[emp.id] || [];
        const daysWorked = entries.length;

        let totalLateMinutes = 0;
        let rawHoursWorked = 0;
        let incompleteShifts = 0;

        entries.forEach((entry) => {
          const clockInStr = entry.clock_in || entry.created_at;
          const workDate = toLocalDateStr(clockInStr);
          const daySched = scheduleMap[`${emp.id}_${workDate}`];
          const effectiveStart = daySched?.start_time || emp.work_start || '16:00';

          totalLateMinutes += calculateLateMinutes(clockInStr, effectiveStart);

          const { hours, isIncomplete } = calculateEntryHours(entry);
          rawHoursWorked += hours;
          if (isIncomplete) incompleteShifts += 1;
        });

        const hoursWorked = Number(rawHoursWorked.toFixed(2));
        const approvedAdvancesCount = advances.length;
        const totalAdvances = advances.reduce((sum, item) => sum + Number(item.amount || 0), 0);

        const rate = Number(emp.salary_rate) || 0;
        const isPartTime = emp.employment_type === 'part_time';

        const gross = isPartTime
          ? Number((hoursWorked * rate).toFixed(2))
          : Number((daysWorked * rate).toFixed(2));

        const latePenalty = Number((totalLateMinutes * (Number(emp.late_penalty_rate) || 0)).toFixed(2));
        const net = Math.max(0, Number((gross - latePenalty - totalAdvances).toFixed(2)));

        return {
          ...emp,
          avatar_url: cachedAvatars[emp.id] || '',
          daysWorked,
          hoursWorked,
          incompleteShifts,
          lateMinutes: totalLateMinutes,
          latePenalty,
          grossSalary: gross,
          advanceDeduction: totalAdvances,
          approvedAdvancesCount,
          netSalary: net
        };
      });

      const recordMap = {};
      (paidRes.data || []).forEach((item) => {
        recordMap[item.user_id] = {
          id: item.id,
          paidAt: item.created_at,
          grossAmount: Number(item.gross_amount || 0),
          latePenalty: Number(item.late_penalty || 0),
          advanceDeduction: Number(item.advance_deduction || 0),
          finalNet: Number(item.net_amount || 0),
          transferSlip: null
        };
      });

      payrollCache[cacheKey] = {
        employees: updatedEmps,
        paidRecords: recordMap
      };

      setEmployees(updatedEmps);
      setPaidRecords(recordMap);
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
      console.error('Error calculating payroll:', err);
      setLoading(false);
    }
  };

  // ดึง QR Code และสลิปโอนเงินเฉพาะของพนักงานที่กดเปิด Modal
  const handleOpenModal = async (emp) => {
    setSelectedEmp(emp);
    const paidInfo = paidRecords[emp.id];
    setTransferSlip(paidInfo?.transferSlip || null);
    setShowPayslipModal(true);

    try {
      const promises = [];
      if (!emp.qr_code_url) {
        promises.push(
          supabase
            .from('users')
            .select('qr_code_url')
            .eq('id', emp.id)
            .single()
            .then(({ data }) => {
              if (data?.qr_code_url) {
                setSelectedEmp((prev) => (prev && prev.id === emp.id ? { ...prev, qr_code_url: data.qr_code_url } : prev));
              }
            })
        );
      }
      if (paidInfo?.id && !paidInfo.transferSlip) {
        promises.push(
          supabase
            .from('payrolls')
            .select('transfer_slip_url')
            .eq('id', paidInfo.id)
            .single()
            .then(({ data }) => {
              if (data?.transfer_slip_url) {
                setTransferSlip(data.transfer_slip_url);
                setPaidRecords((prev) => ({
                  ...prev,
                  [emp.id]: { ...prev[emp.id], transferSlip: data.transfer_slip_url }
                }));
              }
            })
        );
      }
      await Promise.all(promises);
    } catch (err) {
      console.error('Error loading slip details:', err);
    }
  };

  // เปิดหน้าต่างแสดงตัวอย่างรูปสลิปเงินเดือนรายบุคคลก่อนบันทึก
  const handlePreviewPayslipImage = (emp) => {
    if (!emp) return;
    const generated = generateEmployeePayslipDataUrl({
      shopName: selectedBranch?.shop_name || 'สาขาหลัก',
      emp,
      paidData: paidRecords[emp.id],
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
    if (!selectedEmp || !selectedBranch?.id) return;
    setIsSaving(true);
    setActiveShopId(selectedBranch.id);

    try {
      const periodKey = getActivePeriodKey();
      const payload = {
        user_id: selectedEmp.id,
        shop_id: selectedBranch.id,
        month: selectedMonth,
        period: periodKey,
        gross_amount: selectedEmp.grossSalary,
        bonus: 0,
        deduction: 0,
        late_penalty: selectedEmp.latePenalty,
        advance_deduction: selectedEmp.advanceDeduction,
        net_amount: selectedEmp.netSalary,
        transfer_slip_url: transferSlip,
        status: 'paid'
      };

      const { data, error } = await supabase
        .from('payrolls')
        .insert([payload])
        .select('id, created_at');
      if (error) throw error;

      const updatedPaid = {
        ...paidRecords,
        [selectedEmp.id]: {
          id: data[0].id,
          paidAt: data[0].created_at,
          grossAmount: selectedEmp.grossSalary,
          latePenalty: selectedEmp.latePenalty,
          advanceDeduction: selectedEmp.advanceDeduction,
          finalNet: selectedEmp.netSalary,
          transferSlip
        }
      };

      setPaidRecords(updatedPaid);

      const cacheKey = `${selectedBranch.id}_${selectedMonth}_${periodKey}`;
      if (payrollCache[cacheKey]) {
        payrollCache[cacheKey].paidRecords = updatedPaid;
      }

      setShowPayslipModal(false);
      setSuccessToast(true);
      setTimeout(() => setSuccessToast(false), 3000);
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการบันทึกสลิป: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const fullTimeEmps = employees.filter((e) => e.employment_type !== 'part_time');
  const partTimeEmps = employees.filter((e) => e.employment_type === 'part_time');
  const currentTypeEmps = filterType === 'full_time' ? fullTimeEmps : partTimeEmps;

  const pendingEmps = currentTypeEmps.filter((e) => !paidRecords[e.id]);
  const paidEmps = currentTypeEmps.filter((e) => !!paidRecords[e.id]);

  let displayedEmps = currentTypeEmps;
  if (paymentStatusFilter === 'pending') displayedEmps = pendingEmps;
  else if (paymentStatusFilter === 'paid') displayedEmps = paidEmps;

  const totalCycleAmount = employees.reduce((sum, e) => {
    const paidInfo = paidRecords[e.id];
    return sum + (paidInfo ? paidInfo.finalNet : e.netSalary);
  }, 0);

  const totalTransferred = Object.values(paidRecords).reduce((sum, r) => sum + r.finalNet, 0);

  const periodOptions = [
    { key: 'full', label: 'เต็มเดือน (1 - สิ้นเดือน)', group: 'รายเดือน / ครึ่งเดือน' },
    { key: 'half1', label: 'งวดแรก (วันที่ 1 - 15)', group: 'รายเดือน / ครึ่งเดือน' },
    { key: 'half2', label: 'งวดหลัง (16 - สิ้นเดือน)', group: 'รายเดือน / ครึ่งเดือน' },
    { key: 'week1', label: 'ราย 7 วัน - งวด 1 (วันที่ 1 - 7)', group: 'งวด 7 วันจ่ายครั้ง' },
    { key: 'week2', label: 'ราย 7 วัน - งวด 2 (วันที่ 8 - 14)', group: 'งวด 7 วันจ่ายครั้ง' },
    { key: 'week3', label: 'ราย 7 วัน - งวด 3 (วันที่ 15 - 21)', group: 'งวด 7 วันจ่ายครั้ง' },
    { key: 'week4', label: 'ราย 7 วัน - งวด 4 (วันที่ 22 - สิ้นเดือน)', group: 'งวด 7 วันจ่ายครั้ง' },
    { key: 'custom', label: 'กำหนดช่วงวันที่เอง', group: 'กำหนดเอง' }
  ];

  const currentPeriodLabel =
    periodOptions.find((p) => p.key === selectedPeriod)?.label || 'เต็มเดือน (1 - สิ้นเดือน)';

  const { start: activeStart, end: activeEnd } = getDateRange();
  const formatShortDate = (d) =>
    d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      <div className="flex-1 pb-24 w-full">
        {/* Header สีเขียวทรงโค้ง เต็มจอ 100% ไม่ตัดคำบนมือถือ */}
        <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full">
          <div className="w-full max-w-7xl mx-auto space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              {/* แถวบน: ปุ่มย้อนกลับ + ชื่อหน้า & ชื่อร้าน (เห็นเต็มข้อความ 100%) */}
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
                onClick={() => setShowReportModal(true)}
                className="w-full sm:w-auto bg-white text-[#15803d] hover:bg-emerald-50 font-bold text-xs sm:text-sm px-4 py-2.5 rounded-2xl flex items-center justify-center space-x-1.5 shadow-md transition active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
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
                  onClick={() => setShowPeriodDropdown(!showPeriodDropdown)}
                  className="w-full flex items-center justify-between bg-[#0b4822] px-3 py-2.5 rounded-xl text-white font-semibold border border-emerald-500/50 hover:bg-[#093d1c] transition cursor-pointer"
                >
                  <span className="truncate text-xs sm:text-sm">{currentPeriodLabel}</span>
                  <ChevronDown size={15} className="shrink-0 ml-1" />
                </button>

                {showPeriodDropdown && (
                  <div className="absolute top-12 right-0 left-0 sm:left-auto sm:w-80 bg-[#1b4332] text-white rounded-2xl shadow-2xl z-30 border border-emerald-500/40 py-1.5 text-xs sm:text-sm font-medium max-h-72 overflow-y-auto text-left">
                    {periodOptions.map((opt, idx) => {
                      const showGroupHeader = idx === 0 || periodOptions[idx - 1].group !== opt.group;
                      return (
                        <React.Fragment key={opt.key}>
                          {showGroupHeader && (
                            <div className="px-3.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300/80 border-t border-emerald-700/50 first:border-t-0">
                              {opt.group}
                            </div>
                          )}
                          <button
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
              <div className="grid grid-cols-2 gap-2.5 bg-[#0b4822]/90 p-2.5 rounded-2xl border border-emerald-400/40 text-xs text-left">
                <div className="min-w-0">
                  <label className="text-[10px] text-emerald-200 font-semibold block mb-1">ตั้งแต่วันที่</label>
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => {
                      setCustomStart(e.target.value);
                      if (e.target.value) setSelectedMonth(e.target.value.slice(0, 7));
                    }}
                    className="w-full min-w-0 box-border px-2.5 py-1.5 rounded-xl bg-white text-gray-800 font-mono font-bold text-xs focus:outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="text-[10px] text-emerald-200 font-semibold block mb-1">ถึงวันที่</label>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="w-full min-w-0 box-border px-2.5 py-1.5 rounded-xl bg-white text-gray-800 font-mono font-bold text-xs focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-center space-x-1.5 text-[11px] sm:text-xs text-emerald-100 bg-white/10 py-1.5 px-3 rounded-xl">
              <CalendarRange size={13} className="text-emerald-200 shrink-0" />
              <span>
                ช่วงวันที่คำนวณ: <strong>{formatShortDate(activeStart)}</strong> – <strong>{formatShortDate(activeEnd)}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* คอนเทนเนอร์หลักเต็มพื้นที่ Responsive */}
        <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4">
          {successToast && (
            <div className="p-3.5 bg-emerald-100 border border-emerald-300 text-[#15803d] rounded-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 shadow-sm">
              <CheckCircle2 size={18} />
              <span>บันทึกการจ่ายเงินเดือนและส่งสลิปเรียบร้อยแล้ว</span>
            </div>
          )}

          {/* การ์ดสรุปยอดเงินรวม */}
          <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-emerald-100/80 flex justify-between items-center text-left">
            <div>
              <p className="text-xs sm:text-sm text-gray-500 font-medium">ยอดรวมรอบนี้</p>
              <h2 className="text-2xl sm:text-3xl font-black text-[#15803d] font-mono mt-0.5">
                ฿{totalCycleAmount.toFixed(2)}
              </h2>
            </div>
            <div className="text-right">
              <span className="text-xs text-gray-400 block font-medium">โอนจ่ายแล้ว</span>
              <span className="inline-block mt-1 px-3.5 py-1 bg-emerald-50 text-emerald-700 font-mono font-bold text-xs sm:text-sm rounded-full border border-emerald-200/60">
                ฿{totalTransferred.toFixed(2)}
              </span>
            </div>
          </div>

          {/* แถบตัวกรองประเภทพนักงาน + สถานะการโอน */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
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

            <div className="flex bg-gray-200/60 p-1.5 rounded-2xl text-xs font-semibold space-x-1">
              <button
                onClick={() => setPaymentStatusFilter('all')}
                className={`flex-1 py-2 rounded-xl transition cursor-pointer ${
                  paymentStatusFilter === 'all' ? 'bg-white text-gray-800 shadow-sm font-bold' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                ทั้งหมด ({currentTypeEmps.length})
              </button>
              <button
                onClick={() => setPaymentStatusFilter('pending')}
                className={`flex-1 py-2 rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer ${
                  paymentStatusFilter === 'pending' ? 'bg-amber-500 text-white shadow-sm font-bold' : 'text-amber-700 hover:bg-amber-100/50'
                }`}
              >
                <Clock size={13} />
                <span>ยังไม่ได้โอน ({pendingEmps.length})</span>
              </button>
              <button
                onClick={() => setPaymentStatusFilter('paid')}
                className={`flex-1 py-2 rounded-xl transition flex items-center justify-center space-x-1 cursor-pointer ${
                  paymentStatusFilter === 'paid' ? 'bg-[#15803d] text-white shadow-sm font-bold' : 'text-emerald-700 hover:bg-emerald-100/50'
                }`}
              >
                <CheckCircle2 size={13} />
                <span>โอนแล้ว ({paidEmps.length})</span>
              </button>
            </div>
          </div>

          {/* รายการพนักงาน */}
          <div className="pt-1">
            {loading ? (
              <div className="text-center py-12 text-xs sm:text-sm text-gray-400">กำลังคำนวณเงินเดือนจากฐานข้อมูล...</div>
            ) : displayedEmps.length === 0 ? (
              <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
                {paymentStatusFilter === 'pending'
                  ? 'ไม่มีรายการที่รอโอนจ่าย'
                  : paymentStatusFilter === 'paid'
                  ? 'ยังไม่มีรายการที่โอนจ่ายแล้ว'
                  : 'ไม่พบรายชื่อพนักงานในหมวดนี้'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                {displayedEmps.map((emp) => {
                  const paidData = paidRecords[emp.id];
                  const isPaid = !!paidData;
                  const netShow = isPaid ? paidData.finalNet : emp.netSalary;
                  const isEmpPartTime = emp.employment_type === 'part_time';

                  return (
                    <div
                      key={emp.id}
                      className={`bg-white rounded-3xl p-4 sm:p-5 shadow-sm border transition relative overflow-hidden flex flex-col justify-between text-left ${
                        isPaid ? 'border-emerald-500 ring-1 ring-emerald-500/30' : 'border-gray-100'
                      }`}
                    >
                      {isPaid ? (
                        <div className="absolute top-0 right-0 bg-[#15803d] text-white text-[10px] sm:text-xs font-bold px-3.5 py-1 rounded-bl-2xl flex items-center space-x-1 shadow-sm">
                          <Check size={13} />
                          <span>โอนแล้ว</span>
                        </div>
                      ) : (
                        <div className="absolute top-0 right-0 bg-amber-500 text-white text-[10px] sm:text-xs font-bold px-3.5 py-1 rounded-bl-2xl flex items-center space-x-1 shadow-sm">
                          <Clock size={13} />
                          <span>ยังไม่ได้โอน</span>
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
                                  - มี {emp.incompleteShifts} กะที่ยังไม่ลงเวลาออกงาน
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="text-right pt-2 shrink-0">
                            <span className="text-[10px] sm:text-xs text-gray-400 block">
                              {isPaid ? 'ยอดโอนจริง' : 'รับสุทธิ'}
                            </span>
                            <span className="text-lg sm:text-xl font-black text-[#15803d] font-mono">
                              ฿{netShow.toFixed(2)}
                            </span>
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-gray-50 text-xs sm:text-sm space-y-1">
                          <div className="flex justify-between text-gray-600">
                            <span className="text-gray-400">
                              ค่าจ้างรวม{' '}
                              <span className="text-[10px] sm:text-xs">
                                ({isEmpPartTime ? `ชม.ละ ฿${emp.salary_rate}` : `วันละ ฿${emp.salary_rate}`})
                              </span>
                            </span>
                            <span className="font-semibold text-gray-700">฿{emp.grossSalary.toFixed(2)}</span>
                          </div>

                          {emp.latePenalty > 0 && (
                            <div className="flex justify-between text-red-600 font-medium">
                              <span>หักมาสาย ({emp.lateMinutes} นาที)</span>
                              <span>-฿{emp.latePenalty.toFixed(2)}</span>
                            </div>
                          )}

                          {emp.advanceDeduction > 0 && (
                            <div className="flex justify-between text-orange-600 font-medium">
                              <span>หักเบิกล่วงหน้า (อนุมัติแล้ว)</span>
                              <span>-฿{emp.advanceDeduction.toFixed(2)}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* ปุ่มจัดการรายบุคคล + ปุ่มแสดงรูปสลิปก่อนบันทึก */}
                      <div className="mt-4 flex items-center gap-2">
                        {isPaid ? (
                          <button
                            onClick={() => handleOpenModal(emp)}
                            className="flex-1 py-2.5 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 border border-gray-200 transition cursor-pointer"
                          >
                            <FileText size={16} className="text-emerald-700" />
                            <span>ดูสลิปย้อนหลัง</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleOpenModal(emp)}
                            className="flex-1 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 border border-emerald-200/80 transition active:scale-[0.98] cursor-pointer"
                          >
                            <Banknote size={17} />
                            <span>ตรวจสอบรายละเอียด & จ่ายเงิน</span>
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
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal 1: สลิปและยืนยันจ่ายเงิน */}
      <PayrollPayslipModal
        isOpen={showPayslipModal}
        onClose={() => setShowPayslipModal(false)}
        selectedEmp={selectedEmp}
        paidData={selectedEmp ? paidRecords[selectedEmp.id] : null}
        activeStart={activeStart}
        activeEnd={activeEnd}
        transferSlip={transferSlip}
        onSlipUpload={handleSlipUpload}
        onClearSlip={() => setTransferSlip(null)}
        onDownloadQR={handleDownloadQR}
        onConfirmPayment={handleConfirmPayment}
        onPreviewPayslipImage={handlePreviewPayslipImage}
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
      />

      {/* Modal 3: แสดงตัวอย่างรูปภาพสลิปเงินเดือนก่อนบันทึก */}
      <PayslipImagePreviewModal
        isOpen={!!previewSlipData}
        onClose={() => setPreviewSlipData(null)}
        imageDataUrl={previewSlipData?.dataUrl}
        fileName={previewSlipData?.fileName}
        empName={previewSlipData?.empName}
      />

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