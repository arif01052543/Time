import React, { useState, useEffect } from 'react';
import {
  X, FileSpreadsheet, Download, Calendar, CreditCard, Banknote, Clock,
  Layers, AlertTriangle, Loader2, AlertCircle
} from 'lucide-react';
import { supabase } from '../../../services/supabaseClient';
import {
  exportPayrollTableImage,
  getPeriodDateStrings,
  getPeriodLabel,
  formatThaiDate
} from './payrollHelpers';

// แปลงรายการรอบจ่ายที่ทับซ้อนเป็นข้อความสั้นสำหรับรูปตาราง PNG
const formatOverlapShort = (cov, isCovered, isPartial) => {
  if (!cov || (!isCovered && !isPartial)) return '-';
  const recs = cov.overlapRecords || [];
  if (recs.length === 0) return '-';
  if (recs.length === 1) {
    const r = recs[0];
    const baseLabel = String(r.periodLabel || r.period || '');
    const shortLabel = baseLabel.replace(/\s*\(.*?\)\s*/g, '').trim() || baseLabel || '-';
    const methodTag = r.paymentMethod === 'cash' ? 'สด' : 'โอน';
    return isPartial
      ? `${cov.coveredDays}/${cov.totalTargetDays}วัน ${shortLabel}`
      : `${shortLabel} (${methodTag})`;
  }
  return isPartial
    ? `${cov.coveredDays}/${cov.totalTargetDays}วัน (${recs.length} รอบ)`
    : `รวม ${recs.length} รอบ`;
};

const getYearOptions = (selectedYear) => {
  const currentYear = new Date().getFullYear();
  const years = new Set();
  for (let y = currentYear - 2; y <= currentYear + 2; y += 1) {
    years.add(y);
  }
  const parsedSelected = Number(selectedYear);
  if (Number.isInteger(parsedSelected) && parsedSelected >= 2000 && parsedSelected <= 2100) {
    years.add(parsedSelected);
  }
  return Array.from(years).sort((a, b) => a - b);
};

export default function PayrollSummaryReportModal({
  isOpen,
  onClose,
  selectedBranch,
  selectedMonth,
  currentPeriodLabel,
  employees = [],
  paidRecords = {},
  payrollCoverageByEmp = {}
}) {
  const [reportTab, setReportTab] = useState('monthly'); // 'monthly' | 'yearly'
  const [selectedYear, setSelectedYear] = useState(() =>
    (selectedMonth || new Date().toISOString().slice(0, 7)).slice(0, 4)
  );
  const [yearlyPayrolls, setYearlyPayrolls] = useState([]);
  const [loadingYear, setLoadingYear] = useState(false);
  const [yearlyError, setYearlyError] = useState('');
  const [yearReloadTick, setYearReloadTick] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  useEffect(() => {
    if (isOpen && selectedMonth) {
      setSelectedYear(selectedMonth.slice(0, 4));
      setExportError('');
    }
  }, [isOpen, selectedMonth]);

  useEffect(() => {
    setExportError('');
  }, [reportTab, selectedYear]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isExporting) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isExporting, onClose]);

  useEffect(() => {
    if (!isOpen || reportTab !== 'yearly' || !selectedBranch?.id) return;

    let cancelled = false;

    const fetchYearlyData = async () => {
      setLoadingYear(true);
      setYearlyError('');
      setYearlyPayrolls([]);

      try {
        // ไม่ดึง transfer_slip_url (รูป Base64) เพื่อให้โหลดรายงานทั้งปีได้รวดเร็ว
        let res = await supabase
          .from('payrolls')
          .select('id, user_id, month, period, net_amount, payment_method, created_at')
          .eq('shop_id', selectedBranch.id)
          .like('month', `${selectedYear}-%`);

        // Fallback กันหน้าขาวกรณีฐานข้อมูลยังไม่มีคอลัมน์ payment_method
        if (res.error) {
          const errMsg = String(res.error.message || '').toLowerCase();
          if (
            errMsg.includes('payment_method') ||
            res.error.code === '42703' ||
            res.error.code === 'PGRST204'
          ) {
            res = await supabase
              .from('payrolls')
              .select('id, user_id, month, period, net_amount, created_at')
              .eq('shop_id', selectedBranch.id)
              .like('month', `${selectedYear}-%`);
          }
        }

        if (cancelled) return;

        if (res.error) {
          throw res.error;
        }

        setYearlyPayrolls(
          (res.data || []).map((row) => ({
            ...row,
            payment_method: row.payment_method === 'cash' ? 'cash' : 'transfer'
          }))
        );
      } catch (err) {
        if (cancelled) return;
        console.error('Error loading yearly payrolls:', err);
        setYearlyPayrolls([]);
        setYearlyError(
          `โหลดข้อมูลสรุปรายปี ${selectedYear} ไม่สำเร็จ (${err?.message || 'เชื่อมต่อฐานข้อมูลไม่ได้'})`
        );
      } finally {
        if (!cancelled) {
          setLoadingYear(false);
        }
      }
    };

    fetchYearlyData();

    return () => {
      cancelled = true;
    };
  }, [isOpen, reportTab, selectedYear, selectedBranch?.id, yearReloadTick]);

  if (!isOpen) return null;

  const yearOptions = getYearOptions(selectedYear);
  const shortMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const fmtMoney = (val) =>
    Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtCompact = (val) =>
    Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  // เตรียมข้อมูลตารางรายเดือน (รองรับสถานะ จ่ายรอบอื่นแล้ว / จ่ายบางส่วน)
  const monthlyRows = employees.map((emp, index) => {
    const paid = paidRecords[emp.id];
    const cov = payrollCoverageByEmp?.[emp.id] || null;
    const isCovered = !paid && cov?.status === 'covered';
    const isPartial = !paid && cov?.status === 'partial';
    const overlapRecords = cov?.overlapRecords || [];
    const isPartTime = emp.employment_type === 'part_time';
    const workText = isPartTime
      ? `${Number(emp.hoursWorked || 0)} ชม.`
      : `${Number(emp.daysWorked || 0)} วัน`;
    const gross = paid ? Number(paid.grossAmount ?? 0) : Number(emp.grossSalary || 0);
    const ot = paid ? Number(paid.otAmount ?? 0) : Number(emp.otAmount || 0);
    const late = paid ? Number(paid.latePenalty ?? 0) : Number(emp.latePenalty || 0);
    const adv = paid ? Number(paid.advanceDeduction ?? 0) : Number(emp.advanceDeduction || 0);
    const net = paid ? Number(paid.finalNet ?? 0) : Number(emp.netSalary || 0);
    const paymentMethod = paid ? (paid.paymentMethod === 'cash' ? 'cash' : 'transfer') : null;
    const statusText = paid
      ? paymentMethod === 'cash'
        ? 'จ่ายเงินสด'
        : 'โอนแล้ว'
      : isCovered
      ? 'จ่ายรอบอื่นแล้ว'
      : isPartial
      ? 'จ่ายบางส่วน'
      : 'ยังไม่จ่าย';

    return {
      id: emp.id,
      index: index + 1,
      name: emp.name || 'ไม่ระบุชื่อ',
      typeLabel: isPartTime ? 'พาร์ทไทม์' : 'ประจำ',
      workText,
      gross,
      ot,
      late,
      adv,
      net,
      statusText,
      isPaid: !!paid,
      isCovered,
      isPartial,
      cov,
      overlapRecords,
      overlapShortText: formatOverlapShort(cov, isCovered, isPartial),
      paymentMethod
    };
  });

  const sumMonthlyGross = monthlyRows.reduce((s, r) => s + r.gross, 0);
  const sumMonthlyOt = monthlyRows.reduce((s, r) => s + r.ot, 0);
  const sumMonthlyLate = monthlyRows.reduce((s, r) => s + r.late, 0);
  const sumMonthlyAdv = monthlyRows.reduce((s, r) => s + r.adv, 0);
  const sumMonthlyNet = monthlyRows.reduce((s, r) => s + r.net, 0);

  const transferMonthlyRows = monthlyRows.filter((r) => r.paymentMethod === 'transfer');
  const cashMonthlyRows = monthlyRows.filter((r) => r.paymentMethod === 'cash');
  const coveredMonthlyRows = monthlyRows.filter((r) => r.isCovered);
  const partialMonthlyRows = monthlyRows.filter((r) => r.isPartial);
  // กลุ่มยังไม่จ่าย = ยังไม่ตรงรอบ และไม่ได้ถูกจ่ายรอบอื่นครอบคลุมครบ (รวมจ่ายบางส่วนไว้ติดตามยอดต่อ)
  const pendingMonthlyRows = monthlyRows.filter((r) => !r.isPaid && !r.isCovered);

  const sumMonthlyTransfer = transferMonthlyRows.reduce((s, r) => s + r.net, 0);
  const sumMonthlyCash = cashMonthlyRows.reduce((s, r) => s + r.net, 0);
  const sumMonthlyCovered = coveredMonthlyRows.reduce((s, r) => s + r.net, 0);
  const sumMonthlyPending = pendingMonthlyRows.reduce((s, r) => s + r.net, 0);
  const hasOverlapAny = coveredMonthlyRows.length > 0 || partialMonthlyRows.length > 0;

  // เตรียมข้อมูลตารางรายปี (รวมยอดที่จ่ายจริงในแต่ละเดือน 01 - 12)
  const yearlyRows = employees.map((emp, index) => {
    const empRecords = yearlyPayrolls.filter((p) => p.user_id === emp.id);
    const monthTotals = Array.from({ length: 12 }, (_, mIdx) => {
      const mKey = `${selectedYear}-${String(mIdx + 1).padStart(2, '0')}`;
      return empRecords
        .filter((r) => r.month === mKey)
        .reduce((sum, r) => sum + Number(r.net_amount || 0), 0);
    });
    const yearTotal = monthTotals.reduce((a, b) => a + b, 0);

    return {
      id: emp.id,
      cells: [
        index + 1,
        emp.name || 'ไม่ระบุชื่อ',
        ...monthTotals.map((val) => (val > 0 ? fmtCompact(val) : '-')),
        fmtMoney(yearTotal)
      ],
      monthTotals,
      yearTotal
    };
  });

  const yearlyColTotals = Array.from({ length: 12 }, (_, mIdx) =>
    yearlyRows.reduce((sum, r) => sum + r.monthTotals[mIdx], 0)
  );
  const grandYearlyTotal = yearlyRows.reduce((sum, r) => sum + r.yearTotal, 0);

  const empIdSet = new Set(employees.map((e) => e.id));
  const empNameById = Object.fromEntries(employees.map((e) => [e.id, e.name || 'พนักงาน']));
  const matchedYearlyPayrolls = yearlyPayrolls.filter((p) => empIdSet.has(p.user_id));
  const yearlyTransferRecords = matchedYearlyPayrolls.filter((p) => p.payment_method !== 'cash');
  const yearlyCashRecords = matchedYearlyPayrolls.filter((p) => p.payment_method === 'cash');
  const yearlyTransferTotal = yearlyTransferRecords.reduce((sum, p) => sum + Number(p.net_amount || 0), 0);
  const yearlyCashTotal = yearlyCashRecords.reduce((sum, p) => sum + Number(p.net_amount || 0), 0);

  // ตรวจจับรายการจ่ายที่ช่วงวันที่ทับซ้อนกันของพนักงานคนเดียวกันในรอบปีที่เลือก (กันยอดรายปีบวมจากการบันทึกซ้ำ)
  const yearlyOverlaps = [];
  const yearlyOverlapCellSet = new Set();
  const yearlyByEmp = {};
  matchedYearlyPayrolls.forEach((rec) => {
    const range = getPeriodDateStrings(rec.month, rec.period);
    if (!range) return;
    if (!yearlyByEmp[rec.user_id]) yearlyByEmp[rec.user_id] = [];
    yearlyByEmp[rec.user_id].push({ ...rec, startStr: range.startStr, endStr: range.endStr });
  });

  Object.entries(yearlyByEmp).forEach(([empId, recs]) => {
    const sorted = [...recs].sort((a, b) => a.startStr.localeCompare(b.startStr));
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const a = sorted[i];
        const b = sorted[j];
        if (b.startStr > a.endStr) break;
        const overlapEnd = a.endStr < b.endStr ? a.endStr : b.endStr;
        yearlyOverlaps.push({
          key: `${a.id}_${b.id}`,
          empName: empNameById[empId] || 'พนักงาน',
          monthLabel: a.month === b.month ? a.month : `${a.month} / ${b.month}`,
          labelA: getPeriodLabel(a.period),
          labelB: getPeriodLabel(b.period),
          amountA: Number(a.net_amount || 0),
          amountB: Number(b.net_amount || 0),
          rangeText: `${formatThaiDate(b.startStr)} – ${formatThaiDate(overlapEnd)}`
        });
        yearlyOverlapCellSet.add(`${empId}_${a.month}`);
        yearlyOverlapCellSet.add(`${empId}_${b.month}`);
      }
    }
  });

  const handleDownloadExcelImage = async () => {
    if (isExporting) return;
    if (reportTab === 'yearly' && (loadingYear || yearlyError)) return;

    setIsExporting(true);
    setExportError('');
    const shopName = selectedBranch?.shop_name || 'สาขาหลัก';

    try {
      if (reportTab === 'monthly') {
        const headers = hasOverlapAny
          ? ['ลำดับ', 'ชื่อพนักงาน', 'ประเภท', 'เวลาทำงาน', 'ค่าจ้างรวม', 'ค่า OT', 'หักสาย', 'หักเบิก', 'สถานะ', 'รอบที่จ่ายทับซ้อน', 'รับสุทธิ (บาท)']
          : ['ลำดับ', 'ชื่อพนักงาน', 'ประเภท', 'เวลาทำงาน', 'ค่าจ้างรวม', 'ค่า OT', 'หักสาย', 'หักเบิก', 'สถานะ', 'รับสุทธิ (บาท)'];

        const rows = monthlyRows.map((r) => {
          const base = [
            r.index,
            r.name,
            r.typeLabel,
            r.workText,
            r.gross.toFixed(2),
            r.ot > 0 ? `+${r.ot.toFixed(2)}` : '0.00',
            r.late > 0 ? `-${r.late.toFixed(2)}` : '0.00',
            r.adv > 0 ? `-${r.adv.toFixed(2)}` : '0.00',
            r.statusText
          ];
          if (hasOverlapAny) base.push(r.overlapShortText);
          base.push(r.net.toFixed(2));
          return base;
        });

        const footerRow = [
          '',
          `รวมทั้งหมด (${employees.length} คน)`,
          '',
          '',
          sumMonthlyGross.toFixed(2),
          sumMonthlyOt > 0 ? `+${sumMonthlyOt.toFixed(2)}` : '0.00',
          sumMonthlyLate > 0 ? `-${sumMonthlyLate.toFixed(2)}` : '0.00',
          sumMonthlyAdv > 0 ? `-${sumMonthlyAdv.toFixed(2)}` : '0.00',
          ''
        ];
        if (hasOverlapAny) footerRow.push('');
        footerRow.push(`฿${fmtMoney(sumMonthlyNet)}`);

        const extraSubtitle = [
          coveredMonthlyRows.length > 0 ? `จ่ายรอบอื่นแล้ว: ${coveredMonthlyRows.length} คน` : '',
          partialMonthlyRows.length > 0 ? `จ่ายบางส่วน: ${partialMonthlyRows.length} คน` : ''
        ]
          .filter(Boolean)
          .join(' | ');

        await exportPayrollTableImage({
          title: `ตารางสรุปเงินเดือนพนักงาน - ร้าน${shopName}`,
          subtitle: `ประจำเดือน: ${selectedMonth} | งวด: ${currentPeriodLabel} | โอน: ฿${fmtMoney(sumMonthlyTransfer)} | เงินสด: ฿${fmtMoney(sumMonthlyCash)}${extraSubtitle ? ` | ${extraSubtitle}` : ''}`,
          headers,
          rows,
          footerRow,
          fileName: `Payroll_${shopName}_${selectedMonth}.png`
        });
      } else {
        await exportPayrollTableImage({
          title: `รายงานสรุปยอดจ่ายเงินเดือนรายปี ${selectedYear} - ร้าน${shopName}`,
          subtitle: `ยอดจ่ายสุทธิ (รวมค่า OT) ปี ${selectedYear} | โอน: ฿${fmtMoney(yearlyTransferTotal)} | เงินสด: ฿${fmtMoney(yearlyCashTotal)}${yearlyOverlaps.length > 0 ? ` | พบช่วงวันที่ทับซ้อน ${yearlyOverlaps.length} คู่` : ''}`,
          headers: ['ลำดับ', 'ชื่อพนักงาน', ...shortMonths, 'รวมทั้งปี (บาท)'],
          rows: yearlyRows.map((r) => r.cells),
          footerRow: [
            '',
            'รวมรายจ่ายทั้งร้าน',
            ...yearlyColTotals.map((v) => (v > 0 ? fmtCompact(v) : '-')),
            `฿${fmtMoney(grandYearlyTotal)}`
          ],
          fileName: `Payroll_Yearly_${shopName}_${selectedYear}.png`
        });
      }
    } catch (err) {
      console.error('Export payroll table image failed:', err);
      setExportError('บันทึกรูปตารางไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsExporting(false);
    }
  };

  const isDownloadDisabled =
    isExporting || (reportTab === 'yearly' && (loadingYear || Boolean(yearlyError)));

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-6xl rounded-t-4xl sm:rounded-4xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-left">
        {/* Header */}
        <div className="p-4 sm:px-6 border-b flex items-center justify-between gap-2 bg-white shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0 text-left">
            <div className="w-9 h-9 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
              <FileSpreadsheet size={20} />
            </div>
            <div className="min-w-0 text-left">
              <h3 className="font-extrabold text-gray-800 text-sm sm:text-base truncate">
                ตารางสรุปเงินเดือน
              </h3>
              <p className="text-[11px] text-gray-500 truncate">
                ร้าน: {selectedBranch?.shop_name || 'สาขาหลัก'}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadExcelImage}
              disabled={isDownloadDisabled}
              className="px-3 py-2 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs flex items-center space-x-1.5 shadow-sm transition active:scale-95 cursor-pointer"
            >
              {isExporting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>กำลังสร้างรูป...</span>
                </>
              ) : (
                <>
                  <Download size={15} />
                  <span>บันทึกรูปตาราง</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่าง"
              className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* ตัวเลือกสลับ รายเดือน / รายปี */}
        <div className="px-4 sm:px-6 pt-3 pb-2 bg-gray-50 border-b flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="grid grid-cols-2 gap-1 bg-gray-200/80 p-1 rounded-xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setReportTab('monthly')}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                reportTab === 'monthly' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-600'
              }`}
            >
              สรุปรายเดือน ({selectedMonth})
            </button>
            <button
              type="button"
              onClick={() => setReportTab('yearly')}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                reportTab === 'yearly' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-600'
              }`}
            >
              สรุปรายปี (12 เดือน)
            </button>
          </div>

          {reportTab === 'yearly' && (
            <div className="flex items-center space-x-2 bg-white px-3 py-1.5 rounded-xl border border-gray-200 text-xs">
              <Calendar size={14} className="text-[#15803d]" />
              <span className="font-bold text-gray-600">เลือก:</span>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="font-bold text-gray-800 bg-transparent focus:outline-none cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={String(y)}>
                    ปี {y}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* พื้นที่ตารางเสมือน Excel เลื่อนซ้าย-ขวาได้ */}
        <div className="p-4 sm:p-6 overflow-auto flex-1 bg-white space-y-3">
          {exportError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl px-3 py-2 text-xs font-semibold flex items-center space-x-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          {reportTab === 'monthly' ? (
            <>
              {/* สรุปยอดแยกช่องทางจ่าย & สถานะความครอบคลุม (รายเดือน) */}
              <div
                className={`grid grid-cols-1 gap-2 text-xs ${
                  coveredMonthlyRows.length > 0 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
                }`}
              >
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <span className="flex items-center space-x-1.5 text-emerald-800 font-bold">
                    <CreditCard size={14} className="shrink-0" />
                    <span>โอนแล้ว ({transferMonthlyRows.length} คน)</span>
                  </span>
                  <span className="font-mono font-extrabold text-[#15803d]">
                    ฿{fmtMoney(sumMonthlyTransfer)}
                  </span>
                </div>
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <span className="flex items-center space-x-1.5 text-blue-800 font-bold">
                    <Banknote size={14} className="shrink-0" />
                    <span>จ่ายเงินสด ({cashMonthlyRows.length} คน)</span>
                  </span>
                  <span className="font-mono font-extrabold text-blue-700">
                    ฿{fmtMoney(sumMonthlyCash)}
                  </span>
                </div>
                {coveredMonthlyRows.length > 0 && (
                  <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="flex items-center space-x-1.5 text-indigo-800 font-bold">
                        <Layers size={14} className="shrink-0" />
                        <span>จ่ายรอบอื่นแล้ว ({coveredMonthlyRows.length} คน)</span>
                      </span>
                      <span className="text-[10px] text-indigo-600 block">
                        ประมาณการช่วงนี้ (ดูยอดจริงในตาราง)
                      </span>
                    </div>
                    <span className="font-mono font-extrabold text-indigo-700 shrink-0">
                      ฿{fmtMoney(sumMonthlyCovered)}
                    </span>
                  </div>
                )}
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="flex items-center space-x-1.5 text-amber-800 font-bold">
                      <Clock size={14} className="shrink-0" />
                      <span>ยังไม่จ่าย ({pendingMonthlyRows.length} คน)</span>
                    </span>
                    {partialMonthlyRows.length > 0 && (
                      <span className="text-[10px] text-orange-700 font-semibold block">
                        รวมจ่ายบางส่วน {partialMonthlyRows.length} คน
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-extrabold text-amber-700 shrink-0">
                    ฿{fmtMoney(sumMonthlyPending)}
                  </span>
                </div>
              </div>

              {hasOverlapAny && (
                <div className="bg-indigo-50/70 border border-indigo-200 text-indigo-950 rounded-xl px-3 py-2 text-[11px] flex items-start space-x-2">
                  <AlertTriangle size={15} className="text-indigo-600 shrink-0 mt-0.5" />
                  <p className="leading-snug">
                    พบพนักงานที่มีรายการจ่ายจากรอบอื่นทับซ้อนช่วงวันที่นี้ ระบบแยกสถานะ{' '}
                    <strong>จ่ายรอบอื่นแล้ว</strong> และ <strong>จ่ายบางส่วน</strong> ออกจากรายการ{' '}
                    <strong>ยังไม่จ่าย</strong> พร้อมแสดงรอบที่เคยจ่ายจริงในคอลัมน์{' '}
                    <strong>รอบที่จ่ายทับซ้อน</strong>
                  </p>
                </div>
              )}

              <div className="border border-gray-300 rounded-xl overflow-x-auto shadow-xs">
                <table className="w-full border-collapse text-xs whitespace-nowrap">
                  <thead>
                    <tr className="bg-slate-200 text-slate-800 font-bold">
                      <th className="border border-gray-300 px-3 py-2.5 text-center w-12">#</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-left sticky left-0 bg-slate-200 z-10">
                        ชื่อพนักงาน
                      </th>
                      <th className="border border-gray-300 px-3 py-2.5 text-center">ประเภท</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-right">เวลาทำงาน</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-right">ค่าจ้างรวม</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-right text-teal-800">ค่า OT</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-right text-red-700">หักสาย</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-right text-red-700">หักเบิก</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-center">สถานะ</th>
                      {hasOverlapAny && (
                        <th className="border border-gray-300 px-3 py-2.5 text-left text-indigo-900">
                          รอบที่จ่ายทับซ้อน
                        </th>
                      )}
                      <th className="border border-gray-300 px-3 py-2.5 text-right text-[#15803d]">รับสุทธิ (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyRows.map((r, idx) => (
                      <tr key={r.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        <td className="border border-gray-300 px-3 py-2 text-center text-gray-500">{r.index}</td>
                        <td className="border border-gray-300 px-3 py-2 font-bold text-gray-800 sticky left-0 bg-inherit z-10">
                          {r.name}
                        </td>
                        <td className="border border-gray-300 px-3 py-2 text-center text-gray-600">{r.typeLabel}</td>
                        <td className="border border-gray-300 px-3 py-2 text-right font-mono">{r.workText}</td>
                        <td className="border border-gray-300 px-3 py-2 text-right font-mono">{r.gross.toFixed(2)}</td>
                        <td
                          className={`border border-gray-300 px-3 py-2 text-right font-mono ${
                            r.ot > 0 ? 'text-[#15803d] font-bold' : 'text-gray-400'
                          }`}
                        >
                          {r.ot > 0 ? `+${r.ot.toFixed(2)}` : '0.00'}
                        </td>
                        <td className="border border-gray-300 px-3 py-2 text-right font-mono text-red-600">
                          {r.late > 0 ? `-${r.late.toFixed(2)}` : '0.00'}
                        </td>
                        <td className="border border-gray-300 px-3 py-2 text-right font-mono text-red-600">
                          {r.adv > 0 ? `-${r.adv.toFixed(2)}` : '0.00'}
                        </td>
                        <td className="border border-gray-300 px-3 py-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              r.paymentMethod === 'cash'
                                ? 'bg-blue-100 text-blue-700'
                                : r.paymentMethod === 'transfer'
                                ? 'bg-emerald-100 text-emerald-700'
                                : r.isCovered
                                ? 'bg-indigo-100 text-indigo-700'
                                : r.isPartial
                                ? 'bg-orange-100 text-orange-700'
                                : 'bg-amber-100 text-amber-700'
                            }`}
                          >
                            {r.statusText}
                          </span>
                        </td>
                        {hasOverlapAny && (
                          <td className="border border-gray-300 px-3 py-2 text-left text-[11px]">
                            {(r.isCovered || r.isPartial) && r.overlapRecords.length > 0 ? (
                              <div className="space-y-0.5">
                                {r.isPartial && r.cov && (
                                  <span className="block text-[10px] font-bold text-orange-700">
                                    ทับซ้อน {r.cov.coveredDays}/{r.cov.totalTargetDays} วัน
                                  </span>
                                )}
                                {r.overlapRecords.map((rec) => {
                                  const recIsCash = rec.paymentMethod === 'cash';
                                  return (
                                    <div key={rec.id} className="leading-snug">
                                      <span className="font-semibold text-gray-800">{rec.periodLabel}</span>{' '}
                                      <span
                                        className={`font-bold ${
                                          recIsCash ? 'text-blue-700' : 'text-emerald-700'
                                        }`}
                                      >
                                        ({recIsCash ? 'เงินสด' : 'โอน'})
                                      </span>{' '}
                                      <span className="font-mono text-gray-600">
                                        ฿{fmtMoney(rec.net_amount)}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-gray-300">-</span>
                            )}
                          </td>
                        )}
                        <td
                          className={`border border-gray-300 px-3 py-2 text-right font-mono font-extrabold ${
                            r.isCovered ? 'text-indigo-700' : 'text-[#15803d]'
                          }`}
                        >
                          {r.net.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-emerald-50 font-extrabold text-emerald-900">
                      <td colSpan={4} className="border border-gray-300 px-3 py-2.5 text-left">
                        รวมทั้งหมด ({employees.length} คน)
                      </td>
                      <td className="border border-gray-300 px-3 py-2.5 text-right font-mono">
                        {sumMonthlyGross.toFixed(2)}
                      </td>
                      <td className="border border-gray-300 px-3 py-2.5 text-right font-mono text-[#15803d]">
                        {sumMonthlyOt > 0 ? `+${sumMonthlyOt.toFixed(2)}` : '0.00'}
                      </td>
                      <td className="border border-gray-300 px-3 py-2.5 text-right font-mono text-red-700">
                        {sumMonthlyLate > 0 ? `-${sumMonthlyLate.toFixed(2)}` : '0.00'}
                      </td>
                      <td className="border border-gray-300 px-3 py-2.5 text-right font-mono text-red-700">
                        {sumMonthlyAdv > 0 ? `-${sumMonthlyAdv.toFixed(2)}` : '0.00'}
                      </td>
                      <td className="border border-gray-300 px-3 py-2.5"></td>
                      {hasOverlapAny && <td className="border border-gray-300 px-3 py-2.5"></td>}
                      <td className="border border-gray-300 px-3 py-2.5 text-right font-mono text-sm text-[#15803d]">
                        ฿{fmtMoney(sumMonthlyNet)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          ) : loadingYear ? (
            <div className="text-center py-12 text-gray-400 text-xs flex items-center justify-center space-x-2">
              <Loader2 size={16} className="animate-spin" />
              <span>กำลังโหลดสรุปข้อมูลทั้งปี {selectedYear}...</span>
            </div>
          ) : yearlyError ? (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-2xl p-6 text-center space-y-3 text-xs">
              <AlertCircle size={24} className="mx-auto text-red-600" />
              <p className="font-bold">{yearlyError}</p>
              <button
                type="button"
                onClick={() => setYearReloadTick((t) => t + 1)}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl transition cursor-pointer"
              >
                ลองโหลดใหม่
              </button>
            </div>
          ) : (
            <>
              {/* สรุปยอดแยกช่องทางจ่าย (รายปี) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <span className="flex items-center space-x-1.5 text-emerald-800 font-bold">
                    <CreditCard size={14} className="shrink-0" />
                    <span>โอนจ่ายทั้งปี ({yearlyTransferRecords.length} รายการ)</span>
                  </span>
                  <span className="font-mono font-extrabold text-[#15803d]">
                    ฿{fmtMoney(yearlyTransferTotal)}
                  </span>
                </div>
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <span className="flex items-center space-x-1.5 text-blue-800 font-bold">
                    <Banknote size={14} className="shrink-0" />
                    <span>จ่ายเงินสดทั้งปี ({yearlyCashRecords.length} รายการ)</span>
                  </span>
                  <span className="font-mono font-extrabold text-blue-700">
                    ฿{fmtMoney(yearlyCashTotal)}
                  </span>
                </div>
              </div>

              {/* แจ้งเตือนหากพบรายการบันทึกจ่ายช่วงวันที่ทับซ้อนกันในปีนี้ */}
              {yearlyOverlaps.length > 0 && (
                <div className="bg-orange-50 border border-orange-300 text-orange-950 rounded-xl p-3 text-xs space-y-1.5">
                  <div className="flex items-start space-x-2">
                    <AlertTriangle size={16} className="text-orange-600 shrink-0 mt-0.5" />
                    <p className="font-bold">
                      พบรายการจ่ายที่มีช่วงวันที่ทับซ้อนกัน {yearlyOverlaps.length} คู่ในปี {selectedYear} (ช่องเดือนถูกไฮไลต์สีส้ม)
                    </p>
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 pl-6 text-[11px] text-orange-900">
                    {yearlyOverlaps.map((ov) => (
                      <p key={ov.key}>
                        • <strong>{ov.empName}</strong> ({ov.monthLabel}): {ov.labelA} (฿{fmtMoney(ov.amountA)}) ทับซ้อนกับ{' '}
                        {ov.labelB} (฿{fmtMoney(ov.amountB)}) ช่วง {ov.rangeText}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              <div className="border border-gray-300 rounded-xl overflow-x-auto shadow-xs">
                <table className="w-full border-collapse text-xs whitespace-nowrap">
                  <thead>
                    <tr className="bg-slate-200 text-slate-800 font-bold">
                      <th className="border border-gray-300 px-2.5 py-2.5 text-center w-10">#</th>
                      <th className="border border-gray-300 px-3 py-2.5 text-left sticky left-0 bg-slate-200 z-10">
                        ชื่อพนักงาน
                      </th>
                      {shortMonths.map((m) => (
                        <th key={m} className="border border-gray-300 px-2.5 py-2.5 text-right">
                          {m}
                        </th>
                      ))}
                      <th className="border border-gray-300 px-3 py-2.5 text-right text-[#15803d]">รวมทั้งปี</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearlyRows.map((r, idx) => (
                      <tr key={r.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        <td className="border border-gray-300 px-2.5 py-2 text-center text-gray-500">{r.cells[0]}</td>
                        <td className="border border-gray-300 px-3 py-2 font-bold text-gray-800 sticky left-0 bg-inherit z-10">
                          {r.cells[1]}
                        </td>
                        {r.cells.slice(2, 14).map((val, mIdx) => {
                          const mKey = `${selectedYear}-${String(mIdx + 1).padStart(2, '0')}`;
                          const hasCellOverlap = yearlyOverlapCellSet.has(`${r.id}_${mKey}`);
                          return (
                            <td
                              key={mIdx}
                              title={
                                hasCellOverlap
                                  ? 'พบรายการจ่ายช่วงวันที่ทับซ้อนกันในเดือนนี้ โปรดตรวจสอบรายการด้านบน'
                                  : undefined
                              }
                              className={`border border-gray-300 px-2.5 py-2 text-right font-mono ${
                                hasCellOverlap
                                  ? 'bg-orange-100/80 text-orange-900 font-bold'
                                  : 'text-gray-700'
                              }`}
                            >
                              {val}
                              {hasCellOverlap ? ' *' : ''}
                            </td>
                          );
                        })}
                        <td className="border border-gray-300 px-3 py-2 text-right font-mono font-extrabold text-[#15803d]">
                          {r.cells[14]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-emerald-50 font-extrabold text-emerald-900">
                      <td colSpan={2} className="border border-gray-300 px-3 py-2.5 text-left sticky left-0 bg-emerald-50 z-10">
                        รวมรายจ่ายทั้งร้าน
                      </td>
                      {yearlyColTotals.map((val, idx) => (
                        <td key={idx} className="border border-gray-300 px-2.5 py-2.5 text-right font-mono">
                          {val > 0 ? fmtCompact(val) : '-'}
                        </td>
                      ))}
                      <td className="border border-gray-300 px-3 py-2.5 text-right font-mono text-sm text-[#15803d]">
                        ฿{fmtMoney(grandYearlyTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {yearlyOverlaps.length > 0 && (
                <p className="text-[11px] text-orange-700">
                  * หมายเหตุ: ช่องที่มีเครื่องหมาย * คือเดือนที่พบรายการบันทึกจ่ายช่วงวันที่ทับซ้อนกัน กรุณาตรวจสอบว่าเป็นการจ่ายเพิ่มจริงหรือไม่
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}