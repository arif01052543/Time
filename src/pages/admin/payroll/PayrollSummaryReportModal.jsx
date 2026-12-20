import React, { useState, useEffect } from 'react';
import { X, FileSpreadsheet, Download, Calendar } from 'lucide-react';
import { supabase } from '../../../services/supabaseClient';
import { exportPayrollTableImage } from './payrollHelpers';

export default function PayrollSummaryReportModal({
  isOpen,
  onClose,
  selectedBranch,
  selectedMonth,
  currentPeriodLabel,
  employees,
  paidRecords
}) {
  const [reportTab, setReportTab] = useState('monthly'); // 'monthly' | 'yearly'
  const [selectedYear, setSelectedYear] = useState(() =>
    (selectedMonth || new Date().toISOString().slice(0, 7)).slice(0, 4)
  );
  const [yearlyPayrolls, setYearlyPayrolls] = useState([]);
  const [loadingYear, setLoadingYear] = useState(false);

  useEffect(() => {
    if (isOpen && selectedMonth) {
      setSelectedYear(selectedMonth.slice(0, 4));
    }
  }, [isOpen, selectedMonth]);

  useEffect(() => {
    if (!isOpen || reportTab !== 'yearly' || !selectedBranch?.id) return;

    const fetchYearlyData = async () => {
      setLoadingYear(true);
      try {
        const { data, error } = await supabase
          .from('payrolls')
          .select('*')
          .eq('shop_id', selectedBranch.id)
          .like('month', `${selectedYear}-%`);

        if (!error) {
          setYearlyPayrolls(data || []);
        }
      } catch (err) {
        console.error('Error loading yearly payrolls:', err);
      } finally {
        setLoadingYear(false);
      }
    };

    fetchYearlyData();
  }, [isOpen, reportTab, selectedYear, selectedBranch?.id]);

  if (!isOpen) return null;

  const shortMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  // เตรียมข้อมูลตารางรายเดือน (ประจำ = รายวัน | พาร์ทไทม์ = รายชั่วโมง)
  const monthlyRows = employees.map((emp, index) => {
    const paid = paidRecords[emp.id];
    const isPartTime = emp.employment_type === 'part_time';
    const workText = isPartTime ? `${emp.hoursWorked} ชม.` : `${emp.daysWorked} วัน`;
    const gross = paid ? paid.grossAmount : emp.grossSalary;
    const ot = paid ? Number(paid.otAmount || 0) : Number(emp.otAmount || 0);
    const late = paid ? paid.latePenalty : emp.latePenalty;
    const adv = paid ? paid.advanceDeduction : emp.advanceDeduction;
    const net = paid ? paid.finalNet : emp.netSalary;
    const statusText = paid ? 'โอนแล้ว' : 'รอโอน';

    return {
      id: emp.id,
      cells: [
        index + 1,
        emp.name,
        isPartTime ? 'พาร์ทไทม์' : 'ประจำ',
        workText,
        gross.toFixed(2),
        ot > 0 ? `+${ot.toFixed(2)}` : '0.00',
        late > 0 ? `-${late.toFixed(2)}` : '0.00',
        adv > 0 ? `-${adv.toFixed(2)}` : '0.00',
        statusText,
        net.toFixed(2)
      ],
      gross,
      ot,
      late,
      adv,
      net
    };
  });

  const sumMonthlyGross = monthlyRows.reduce((s, r) => s + r.gross, 0);
  const sumMonthlyOt = monthlyRows.reduce((s, r) => s + r.ot, 0);
  const sumMonthlyLate = monthlyRows.reduce((s, r) => s + r.late, 0);
  const sumMonthlyAdv = monthlyRows.reduce((s, r) => s + r.adv, 0);
  const sumMonthlyNet = monthlyRows.reduce((s, r) => s + r.net, 0);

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
        emp.name,
        ...monthTotals.map((val) => (val > 0 ? val.toLocaleString('en-US', { minimumFractionDigits: 0 }) : '-')),
        yearTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })
      ],
      monthTotals,
      yearTotal
    };
  });

  const yearlyColTotals = Array.from({ length: 12 }, (_, mIdx) =>
    yearlyRows.reduce((sum, r) => sum + r.monthTotals[mIdx], 0)
  );
  const grandYearlyTotal = yearlyRows.reduce((sum, r) => sum + r.yearTotal, 0);

  const handleDownloadExcelImage = () => {
    const shopName = selectedBranch?.shop_name || 'สาขาหลัก';
    if (reportTab === 'monthly') {
      exportPayrollTableImage({
        title: `ตารางสรุปเงินเดือนพนักงาน - ร้าน${shopName}`,
        subtitle: `ประจำเดือน: ${selectedMonth} | งวด: ${currentPeriodLabel}`,
        headers: ['ลำดับ', 'ชื่อพนักงาน', 'ประเภท', 'เวลาทำงาน', 'ค่าจ้างรวม', 'ค่า OT', 'หักสาย', 'หักเบิก', 'สถานะ', 'รับสุทธิ (บาท)'],
        rows: monthlyRows.map((r) => r.cells),
        footerRow: [
          '',
          `รวมทั้งหมด (${employees.length} คน)`,
          '',
          '',
          sumMonthlyGross.toFixed(2),
          sumMonthlyOt > 0 ? `+${sumMonthlyOt.toFixed(2)}` : '0.00',
          sumMonthlyLate > 0 ? `-${sumMonthlyLate.toFixed(2)}` : '0.00',
          sumMonthlyAdv > 0 ? `-${sumMonthlyAdv.toFixed(2)}` : '0.00',
          '',
          `฿${sumMonthlyNet.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
        ],
        fileName: `Payroll_${shopName}_${selectedMonth}.png`
      });
    } else {
      exportPayrollTableImage({
        title: `รายงานสรุปยอดจ่ายเงินเดือนรายปี ${selectedYear} - ร้าน${shopName}`,
        subtitle: `สรุปยอดโอนจ่ายสุทธิ (รวมค่า OT) แยกตามรายเดือน (มกราคม - ธันวาคม ${selectedYear})`,
        headers: ['ลำดับ', 'ชื่อพนักงาน', ...shortMonths, 'รวมทั้งปี (บาท)'],
        rows: yearlyRows.map((r) => r.cells),
        footerRow: [
          '',
          'รวมรายจ่ายทั้งร้าน',
          ...yearlyColTotals.map((v) => (v > 0 ? v.toLocaleString('en-US', { minimumFractionDigits: 0 }) : '-')),
          `฿${grandYearlyTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
        ],
        fileName: `Payroll_Yearly_${shopName}_${selectedYear}.png`
      });
    }
  };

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
              className="px-3 py-2 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-xl text-xs flex items-center space-x-1.5 shadow-sm transition active:scale-95 cursor-pointer"
            >
              <Download size={15} />
              <span>บันทึกรูปตาราง</span>
            </button>
            <button
              onClick={onClose}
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
                {[2024, 2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={String(y)}>
                    ปี {y}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* พื้นที่ตารางเสมือน Excel เลื่อนซ้าย-ขวาได้ */}
        <div className="p-4 sm:p-6 overflow-auto flex-1 bg-white">
          {reportTab === 'monthly' ? (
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
                    <th className="border border-gray-300 px-3 py-2.5 text-right text-[#15803d]">รับสุทธิ (บาท)</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyRows.map((r, idx) => (
                    <tr key={r.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                      <td className="border border-gray-300 px-3 py-2 text-center text-gray-500">{r.cells[0]}</td>
                      <td className="border border-gray-300 px-3 py-2 font-bold text-gray-800 sticky left-0 bg-inherit z-10">
                        {r.cells[1]}
                      </td>
                      <td className="border border-gray-300 px-3 py-2 text-center text-gray-600">{r.cells[2]}</td>
                      <td className="border border-gray-300 px-3 py-2 text-right font-mono">{r.cells[3]}</td>
                      <td className="border border-gray-300 px-3 py-2 text-right font-mono">{r.cells[4]}</td>
                      <td
                        className={`border border-gray-300 px-3 py-2 text-right font-mono ${
                          r.ot > 0 ? 'text-[#15803d] font-bold' : 'text-gray-400'
                        }`}
                      >
                        {r.cells[5]}
                      </td>
                      <td className="border border-gray-300 px-3 py-2 text-right font-mono text-red-600">{r.cells[6]}</td>
                      <td className="border border-gray-300 px-3 py-2 text-right font-mono text-red-600">{r.cells[7]}</td>
                      <td className="border border-gray-300 px-3 py-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.cells[8] === 'โอนแล้ว'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {r.cells[8]}
                        </span>
                      </td>
                      <td className="border border-gray-300 px-3 py-2 text-right font-mono font-extrabold text-[#15803d]">
                        {r.cells[9]}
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
                    <td className="border border-gray-300 px-3 py-2.5 text-right font-mono text-sm text-[#15803d]">
                      ฿{sumMonthlyNet.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : loadingYear ? (
            <div className="text-center py-12 text-gray-400 text-xs">กำลังโหลดสรุปข้อมูลทั้งปี {selectedYear}...</div>
          ) : (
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
                      {r.cells.slice(2, 14).map((val, mIdx) => (
                        <td key={mIdx} className="border border-gray-300 px-2.5 py-2 text-right font-mono text-gray-700">
                          {val}
                        </td>
                      ))}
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
                        {val > 0 ? val.toLocaleString('en-US', { minimumFractionDigits: 0 }) : '-'}
                      </td>
                    ))}
                    <td className="border border-gray-300 px-3 py-2.5 text-right font-mono text-sm text-[#15803d]">
                      ฿{grandYearlyTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}