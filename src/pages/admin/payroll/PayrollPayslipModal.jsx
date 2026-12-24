import React, { useState, useEffect } from 'react';
import {
  X, Clock, TrendingUp, TrendingDown, CreditCard, Banknote,
  Download, Image as ImageIcon, Trash2, Upload, CheckCircle2, Eye, Plus,
  ChevronDown, ChevronUp, AlertTriangle, Layers
} from 'lucide-react';
import { formatThaiDate } from './payrollHelpers';

const safeFormatShortDate = (d) => {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

const safeFormatPaidDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

export default function PayrollPayslipModal({
  isOpen,
  onClose,
  selectedEmp,
  paidData,
  overlapInfo = null,
  activeStart,
  activeEnd,
  transferSlip,
  paymentMethod = 'transfer',
  onPaymentMethodChange,
  onSlipUpload,
  onClearSlip,
  onDownloadQR,
  onConfirmPayment,
  onPreviewPayslipImage,
  onOpenOtModal,
  isSaving
}) {
  const [showOtDetails, setShowOtDetails] = useState(true);
  const [ackOverlap, setAckOverlap] = useState(false);

  const overlapCount = overlapInfo?.overlapRecords?.length || 0;

  useEffect(() => {
    if (isOpen && selectedEmp) {
      setShowOtDetails((selectedEmp.otEntries || []).length <= 3);
      setAckOverlap(false);
    }
  }, [isOpen, selectedEmp?.id, overlapInfo?.status, overlapCount]);

  if (!isOpen || !selectedEmp) return null;

  const isPartTime = selectedEmp.employment_type === 'part_time';
  const activeMethod = paidData ? (paidData.paymentMethod || 'transfer') : paymentMethod;
  const isCash = activeMethod === 'cash';

  const hasOverlapWarning =
    !paidData &&
    overlapInfo &&
    (overlapInfo.status === 'covered' || overlapInfo.status === 'partial') &&
    overlapCount > 0;
  const isCoveredByOther = hasOverlapWarning && overlapInfo.status === 'covered';

  const salaryRate = Number(selectedEmp.salary_rate || 0);
  const hoursWorked = Number(selectedEmp.hoursWorked || 0);
  const daysWorked = Number(selectedEmp.daysWorked || 0);
  const lateMinutes = Number(selectedEmp.lateMinutes || 0);
  const lateRate = Number(selectedEmp.late_penalty_rate || 0);
  const incompleteShifts = Number(selectedEmp.incompleteShifts || 0);
  const invalidShifts = Number(selectedEmp.invalidShifts || 0);

  const grossVal = paidData ? Number(paidData.grossAmount ?? 0) : Number(selectedEmp.grossSalary || 0);
  const otVal = paidData ? Number(paidData.otAmount ?? 0) : Number(selectedEmp.otAmount || 0);
  const otEntries = selectedEmp.otEntries || [];
  const liveOtSum = otEntries.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const isOtListMismatch = Boolean(paidData) && otEntries.length > 0 && Math.abs(liveOtSum - otVal) > 0.01;
  const lateVal = paidData ? Number(paidData.latePenalty ?? 0) : Number(selectedEmp.latePenalty || 0);
  const advanceVal = paidData ? Number(paidData.advanceDeduction ?? 0) : Number(selectedEmp.advanceDeduction || 0);
  const netVal = paidData ? Number(paidData.finalNet ?? 0) : Number(selectedEmp.netSalary || 0);
  const paidDateLabel = paidData?.paidAt ? safeFormatPaidDate(paidData.paidAt) : '';

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-md sm:max-w-lg rounded-t-4xl sm:rounded-4xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-left">
        {/* Header */}
        <div className="p-4 px-5 border-b flex justify-between items-center gap-2 bg-white shrink-0">
          <div className="min-w-0 text-left">
            <h3 className="font-bold text-gray-800 text-base sm:text-lg truncate">
              {paidData
                ? isCash
                  ? 'ใบจ่ายเงินเดือน (เงินสด)'
                  : 'สลิปเงินเดือน (โอนแล้ว)'
                : isCoveredByOther
                ? 'ตรวจสอบยอด (มีจ่ายรอบอื่นแล้ว)'
                : 'รายละเอียดเงินเดือน & ยืนยันจ่าย'}
            </h3>
            <p className="text-xs sm:text-sm text-emerald-700 font-semibold mt-0.5 truncate">
              {selectedEmp.name || 'ไม่ระบุชื่อ'} ({selectedEmp.position || 'พนักงาน'})
            </p>
          </div>
          <div className="flex items-center space-x-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onPreviewPayslipImage && onPreviewPayslipImage(selectedEmp)}
              title="ดูตัวอย่างรูปสลิปก่อนบันทึก"
              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] border border-emerald-200 rounded-xl text-xs font-bold flex items-center space-x-1 transition active:scale-95 cursor-pointer"
            >
              <Eye size={14} />
              <span>ดูรูปสลิป</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm flex-1">
          {/* 1. สรุปยอดสุทธิ */}
          <div
            className={`p-4 rounded-3xl border text-center transition ${
              isCash
                ? 'bg-blue-50/70 border-blue-100'
                : 'bg-emerald-50/70 border-emerald-100'
            }`}
          >
            <span className="text-gray-500 text-xs font-medium block">
              {paidData
                ? isCash
                  ? 'ยอดเงินสุทธิที่จ่ายเงินสด'
                  : 'ยอดเงินสุทธิที่โอนจริง'
                : hasOverlapWarning
                ? 'ประมาณการยอดสุทธิช่วงวันที่นี้'
                : isCash
                ? 'ยอดเงินสุทธิที่จ่ายเงินสด'
                : 'ยอดเงินสุทธิที่โอนจริง'}
            </span>
            <span
              className={`text-3xl font-black font-mono mt-1 block ${
                isCash ? 'text-blue-700' : 'text-[#15803d]'
              }`}
            >
              ฿{netVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span
              className={`text-[11px] mt-1 block ${
                isCash ? 'text-blue-700/80' : 'text-emerald-700/80'
              }`}
            >
              รอบวันที่: {safeFormatShortDate(activeStart)} – {safeFormatShortDate(activeEnd)}
            </span>
            {paidDateLabel && (
              <span className="text-[10px] text-gray-500 mt-0.5 block">
                บันทึกจ่ายเมื่อ: {paidDateLabel}
              </span>
            )}
            <div
              className={`mt-2 inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/90 border ${
                isCash ? 'border-blue-200 text-blue-700' : 'border-emerald-200 text-emerald-700'
              }`}
            >
              {isCash ? (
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
          </div>

          {/* คำเตือนป้องกันการจ่ายซ้ำ เมื่อช่วงวันที่ทับซ้อนกับรอบอื่นที่เคยจ่ายแล้ว */}
          {hasOverlapWarning && (
            <div
              className={`p-3.5 rounded-2xl border space-y-2.5 text-left ${
                isCoveredByOther
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-950'
                  : 'bg-orange-50 border-orange-300 text-orange-950'
              }`}
            >
              <div className="flex items-start space-x-2">
                {isCoveredByOther ? (
                  <Layers size={18} className="text-indigo-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle size={18} className="text-orange-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-bold text-xs sm:text-sm leading-snug">
                    {isCoveredByOther
                      ? 'คำเตือน: ช่วงวันที่นี้มีรายการจ่ายครอบคลุมครบแล้ว!'
                      : 'แจ้งเตือน: พบรายการจ่ายที่ทับซ้อนบางวันในงวดนี้'}
                  </p>
                  <p
                    className={`text-[11px] mt-0.5 ${
                      isCoveredByOther ? 'text-indigo-800' : 'text-orange-800'
                    }`}
                  >
                    {isCoveredByOther
                      ? 'กรุณาตรวจสอบรายการด้านล่างก่อนกดบันทึก เพื่อป้องกันการจ่ายเงินซ้ำซ้อน'
                      : `พบวันจ่ายทับซ้อนแล้ว ${overlapInfo.coveredDays}/${overlapInfo.totalTargetDays} วัน กรุณาตรวจสอบยอดที่จ่ายไปแล้วก่อนบันทึกเพิ่ม`}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                {overlapInfo.overlapRecords.map((rec) => {
                  const recIsCash = rec.paymentMethod === 'cash';
                  const recPaidDate = safeFormatPaidDate(rec.created_at);
                  return (
                    <div
                      key={rec.id}
                      className="bg-white/90 border border-black/10 rounded-xl p-2.5 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center flex-wrap gap-1">
                          <span className="font-bold text-gray-800">
                            {rec.periodLabel || rec.period || 'ไม่ระบุรอบ'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold ${
                              recIsCash
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {recIsCash ? 'เงินสด' : 'โอนเงิน'}
                          </span>
                        </div>
                        <p className="text-gray-500 mt-0.5">
                          {recPaidDate ? `จ่ายเมื่อ ${recPaidDate}` : 'บันทึกจ่ายแล้ว'}
                          {rec.startStr && rec.endStr
                            ? ` • ${formatThaiDate(rec.startStr)} – ${formatThaiDate(rec.endStr)}`
                            : ''}
                        </p>
                      </div>
                      <span
                        className={`font-mono font-black text-xs shrink-0 ${
                          recIsCash ? 'text-blue-700' : 'text-[#15803d]'
                        }`}
                      >
                        ฿{Number(rec.net_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  );
                })}
              </div>

              <label className="flex items-start space-x-2 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={ackOverlap}
                  onChange={(e) => setAckOverlap(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                />
                <span className="text-[11px] font-bold leading-snug">
                  {isCoveredByOther
                    ? 'ฉันตรวจสอบแล้ว และยืนยันต้องการบันทึกจ่ายซ้ำ/เพิ่มเติมจริง'
                    : 'ฉันตรวจสอบยอดที่จ่ายไปก่อนหน้าแล้ว และยืนยันบันทึกจ่ายรอบนี้'}
                </span>
              </label>
            </div>
          )}

          {/* 2. สรุปการทำงานรอบนี้ */}
          <div className="bg-gray-50 p-3.5 rounded-2xl border border-gray-100 space-y-2 text-left">
            <div className="flex items-center space-x-1.5 text-gray-700 font-bold text-xs sm:text-sm border-b pb-1.5">
              <Clock size={15} className="text-emerald-600 shrink-0" />
              <span>สรุปเวลาทำงานในรอบนี้</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-100">
                <span className="text-[10px] sm:text-xs text-gray-400 font-medium block">
                  {isPartTime ? 'ชั่วโมงทำงานรวม' : 'จำนวนวันทำงาน'}
                </span>
                <span className="font-bold text-gray-800 font-mono text-xs sm:text-sm">
                  {isPartTime ? `${hoursWorked} ชม.` : `${daysWorked} วัน`}
                </span>
                {isPartTime && (
                  <span className="text-[9px] text-gray-400 block">
                    (เข้างานทั้งหมด {daysWorked} วัน)
                  </span>
                )}
              </div>
              <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-100">
                <span className="text-[10px] sm:text-xs text-gray-400 font-medium block">เวลามาสายสะสม</span>
                <span className="font-bold text-orange-600 font-mono text-xs sm:text-sm">
                  {lateMinutes} นาที
                </span>
                <span className="text-[9px] text-gray-400 block">
                  (หัก ฿{lateRate}/นาที)
                </span>
              </div>
            </div>

            {!paidData && isPartTime && (incompleteShifts > 0 || invalidShifts > 0) && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-[11px] text-amber-800 space-y-0.5">
                {incompleteShifts > 0 && (
                  <p className="flex items-center space-x-1.5 font-semibold">
                    <AlertTriangle size={12} className="text-amber-600 shrink-0" />
                    <span>มี {incompleteShifts} กะที่ยังไม่ลงเวลาออกงาน (ยังไม่ถูกนับชั่วโมง)</span>
                  </p>
                )}
                {invalidShifts > 0 && (
                  <p className="flex items-center space-x-1.5 font-semibold text-red-700">
                    <AlertTriangle size={12} className="text-red-600 shrink-0" />
                    <span>มี {invalidShifts} กะที่เวลาออกน้อยกว่าเวลาเข้า กรุณาตรวจสอบ</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 3. รายการเงินได้ (+) & รายการเงินหักอัตโนมัติ (-) */}
          <div className="p-3.5 sm:p-4 bg-white border border-gray-100 rounded-2xl space-y-3 text-left">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 border-b pb-1">
                <div className="flex items-center space-x-1 text-emerald-700 font-bold text-xs sm:text-sm">
                  <TrendingUp size={15} className="shrink-0" />
                  <span>รายการเงินได้ (+)</span>
                </div>
                {!paidData && onOpenOtModal && (
                  <button
                    type="button"
                    onClick={() => onOpenOtModal(selectedEmp)}
                    className="px-2 py-0.5 bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 rounded-lg text-[11px] font-bold flex items-center space-x-1 transition cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>จัดการ OT</span>
                  </button>
                )}
              </div>

              <div className="flex justify-between items-center gap-2 text-gray-600 pl-2">
                <span>
                  {paidData
                    ? 'ค่าจ้างพื้นฐาน (ตามยอดบันทึกจ่าย)'
                    : isPartTime
                    ? `ค่าจ้างพื้นฐาน (${hoursWorked} ชม. × ฿${salaryRate})`
                    : `ค่าจ้างพื้นฐาน (${daysWorked} วัน × ฿${salaryRate})`}
                </span>
                <span className="font-bold text-gray-800 font-mono shrink-0">฿{grossVal.toFixed(2)}</span>
              </div>

              <div className="flex justify-between items-center gap-2 text-gray-600 pl-2">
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
                <span
                  className={`font-bold font-mono shrink-0 ${
                    otVal > 0 ? 'text-[#15803d]' : 'text-gray-400'
                  }`}
                >
                  {otVal > 0 ? `+฿${otVal.toFixed(2)}` : '฿0.00'}
                </span>
              </div>

              {otEntries.length > 0 && showOtDetails && (
                <>
                  <div className="ml-2 mt-1 bg-teal-50/70 border border-teal-100 rounded-xl p-2.5 pr-2 space-y-1.5 max-h-36 overflow-y-auto">
                    {otEntries.map((item, idx) => (
                      <div
                        key={item.id || idx}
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
                  {isOtListMismatch && (
                    <p className="ml-2 text-[10px] text-amber-700 font-medium">
                      * รายการ OT ปัจจุบันรวม ฿{liveOtSum.toFixed(2)} (ไม่ตรงกับยอดที่บันทึกจ่ายจริง ฿{otVal.toFixed(2)})
                    </p>
                  )}
                  {otEntries.length > 4 && (
                    <p className="ml-2 text-[10px] text-teal-600/80 text-right">
                      เลื่อนในกรอบเพื่อดูครบทั้ง {otEntries.length} รายการ
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-gray-100">
              <div className="flex items-center space-x-1 text-red-600 font-bold text-xs sm:text-sm border-b pb-1">
                <TrendingDown size={15} className="shrink-0" />
                <span>รายการเงินหักอัตโนมัติ (-)</span>
              </div>
              <div className="flex justify-between items-center gap-2 text-gray-600 pl-2">
                <span>
                  {paidData ? 'หักมาสาย (ตามยอดบันทึกจ่าย)' : `หักมาสาย (${lateMinutes} นาที)`}
                </span>
                <span className="font-bold text-red-600 font-mono shrink-0">-฿{lateVal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center gap-2 text-gray-600 pl-2">
                <span>
                  หักเบิกเงินล่วงหน้า{' '}
                  {!paidData && selectedEmp.approvedAdvancesCount > 0 && (
                    <span className="text-[10px] text-orange-600 font-bold">
                      (อนุมัติแล้ว {selectedEmp.approvedAdvancesCount} รายการ)
                    </span>
                  )}
                </span>
                <span className="font-bold text-red-600 font-mono shrink-0">-฿{advanceVal.toFixed(2)}</span>
              </div>
            </div>
          </div>

          {/* เลือกประเภทการจ่ายเงิน: โอนเงิน / เงินสด */}
          {!paidData && onPaymentMethodChange && (
            <div className="p-3.5 bg-white border border-gray-200 rounded-2xl space-y-2 text-left">
              <span className="text-xs sm:text-sm font-bold text-gray-800 block">
                เลือกประเภทการจ่ายเงิน
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onPaymentMethodChange('transfer')}
                  className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                    !isCash
                      ? 'bg-emerald-50 border-[#15803d] text-[#15803d] ring-1 ring-[#15803d]/30'
                      : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'
                  }`}
                >
                  <CreditCard size={16} />
                  <span>โอนเงิน</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPaymentMethodChange('cash')}
                  className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                    isCash
                      ? 'bg-blue-50 border-blue-600 text-blue-700 ring-1 ring-blue-600/30'
                      : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'
                  }`}
                >
                  <Banknote size={16} />
                  <span>เงินสด</span>
                </button>
              </div>
            </div>
          )}

          {/* 4. ข้อมูลบัญชีรับเงินพนักงาน (ซ่อนเมื่อเลือกเงินสด) */}
          {!isCash && (
            <div className="p-4 bg-gray-50 border rounded-2xl space-y-3 text-left">
              <div className="flex items-center space-x-1.5 text-gray-800 font-bold text-xs sm:text-sm">
                <CreditCard size={15} className="text-emerald-700 shrink-0" />
                <span>ข้อมูลบัญชีรับเงินพนักงาน</span>
              </div>

              {selectedEmp.bank_name || selectedEmp.bank_account_no ? (
                <div className="space-y-2 text-xs sm:text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">ธนาคาร:</span>
                    <span className="font-bold text-emerald-800 text-right">{selectedEmp.bank_name || 'ไม่ระบุ'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">เลขบัญชี/พร้อมเพย์:</span>
                    <span className="font-mono font-bold text-gray-800 text-right">{selectedEmp.bank_account_no || 'ไม่ระบุ'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-400">ชื่อบัญชี:</span>
                    <span className="font-semibold text-gray-700 text-right">{selectedEmp.bank_account_name || selectedEmp.name}</span>
                  </div>

                  {selectedEmp.qr_code_url && (
                    <div className="pt-2 border-t border-gray-200 text-center space-y-1.5">
                      <span className="text-[10px] sm:text-xs text-gray-500 font-bold block">
                        รูป QR Code สำหรับสแกนรับเงิน
                      </span>
                      <div className="p-2 bg-white rounded-xl border border-gray-200 inline-block shadow-sm">
                        <img
                          src={selectedEmp.qr_code_url}
                          alt="QR Code รับเงิน"
                          className="w-36 h-36 object-contain rounded-lg mx-auto"
                        />
                      </div>
                      <div>
                        <button
                          type="button"
                          onClick={() => onDownloadQR && onDownloadQR(selectedEmp.qr_code_url, selectedEmp.name)}
                          className="mt-1 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold text-[11px] sm:text-xs rounded-xl inline-flex items-center space-x-1.5 border border-emerald-200 transition active:scale-95 shadow-sm cursor-pointer"
                        >
                          <Download size={13} />
                          <span>ดาวน์โหลด QR Code สแกนจ่าย</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-amber-600 italic">พนักงานยังไม่ได้กรอกข้อมูลธนาคาร</p>
              )}
            </div>
          )}

          {/* 5. แนบหลักฐานสลิปการโอนเงิน / หลักฐานรับเงินสด */}
          <div
            className={`p-4 border rounded-2xl space-y-3 text-left ${
              isCash
                ? 'bg-blue-50/40 border-blue-100'
                : 'bg-emerald-50/50 border-emerald-100'
            }`}
          >
            <div
              className={`flex items-center justify-between text-xs sm:text-sm font-bold ${
                isCash ? 'text-blue-900' : 'text-emerald-900'
              }`}
            >
              <div className="flex items-center space-x-1.5">
                <ImageIcon
                  size={16}
                  className={isCash ? 'text-blue-700 shrink-0' : 'text-emerald-700 shrink-0'}
                />
                <span>{isCash ? 'หลักฐานรับเงินสด (ไม่บังคับ)' : 'หลักฐานสลิปการโอนเงิน'}</span>
              </div>
              {transferSlip && !paidData && (
                <button
                  type="button"
                  onClick={onClearSlip}
                  className="text-red-500 hover:text-red-700 flex items-center space-x-0.5 text-[10px] sm:text-xs cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>{isCash ? 'ลบรูป' : 'ลบสลิป'}</span>
                </button>
              )}
            </div>

            {transferSlip ? (
              <div
                className={`relative rounded-2xl overflow-hidden border bg-white p-2 text-center shadow-sm ${
                  isCash ? 'border-blue-200' : 'border-emerald-200'
                }`}
              >
                <img
                  src={transferSlip}
                  alt={isCash ? 'หลักฐานการรับเงินสด' : 'สลิปการโอนเงิน'}
                  className="max-h-56 w-auto mx-auto rounded-xl object-contain"
                />
                <span
                  className={`block text-[10px] sm:text-xs font-bold mt-1.5 ${
                    isCash ? 'text-blue-600' : 'text-emerald-600'
                  }`}
                >
                  {isCash ? '✓ แนบรูปหลักฐานแล้ว' : '✓ แนบสลิปการโอนแล้ว'}
                </span>
              </div>
            ) : paidData ? (
              <div className="bg-white rounded-2xl p-4 border border-gray-200 text-center text-xs text-gray-500">
                {isCash
                  ? 'ชำระด้วยเงินสดเรียบร้อยแล้ว (ไม่มีรูปหลักฐานแนบ)'
                  : 'ไม่มีรูปภาพสลิปการโอน'}
              </div>
            ) : (
              <label
                className={`border-2 border-dashed rounded-2xl p-4 flex flex-col items-center justify-center bg-white cursor-pointer transition group ${
                  isCash
                    ? 'border-blue-300 hover:border-blue-500'
                    : 'border-emerald-300 hover:border-emerald-500'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center mb-1.5 group-hover:scale-110 transition ${
                    isCash
                      ? 'bg-blue-100/70 text-blue-700'
                      : 'bg-emerald-100/70 text-emerald-700'
                  }`}
                >
                  <Upload size={18} />
                </div>
                <span
                  className={`text-xs sm:text-sm font-bold ${
                    isCash ? 'text-blue-800' : 'text-emerald-800'
                  }`}
                >
                  {isCash
                    ? 'คลิกเพื่อแนบใบเซ็นรับ / รูปหลักฐาน (ไม่บังคับ)'
                    : 'คลิกเพื่อแนบสลิปโอนเงิน'}
                </span>
                <span className="text-[10px] sm:text-xs text-gray-400 mt-0.5">รองรับไฟล์ภาพ JPG, PNG</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={onSlipUpload}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-gray-50 border-t shrink-0">
          {paidData ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 bg-gray-200 hover:bg-gray-300 text-gray-700 font-bold rounded-2xl transition text-xs sm:text-sm flex items-center justify-center space-x-2 cursor-pointer"
            >
              <span>ปิดหน้าต่าง</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onConfirmPayment}
              disabled={isSaving || (hasOverlapWarning && !ackOverlap)}
              className={`w-full py-3.5 text-white font-bold rounded-2xl shadow-lg transition text-xs sm:text-sm flex items-center justify-center space-x-2 active:scale-[0.98] disabled:bg-gray-400 disabled:cursor-not-allowed cursor-pointer ${
                isCash
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-[#15803d] hover:bg-emerald-800'
              }`}
            >
              <CheckCircle2 size={18} />
              <span>
                {isSaving
                  ? 'กำลังบันทึกลงระบบ...'
                  : hasOverlapWarning
                  ? isCoveredByOther
                    ? isCash
                      ? 'ยืนยันจ่ายซ้ำ/เพิ่มเติม (เงินสด)'
                      : 'ยืนยันจ่ายซ้ำ/เพิ่มเติม (โอนเงิน)'
                    : isCash
                    ? 'ยืนยันจ่ายเพิ่ม (เงินสด)'
                    : 'ยืนยันจ่ายเพิ่ม (โอนเงิน)'
                  : isCash
                  ? 'ยืนยันจ่ายเงินสด'
                  : 'ยืนยันโอนเงิน & ส่งสลิป'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}