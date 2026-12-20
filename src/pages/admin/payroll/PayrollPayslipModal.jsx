import React, { useState, useEffect } from 'react';
import {
  X, Clock, TrendingUp, TrendingDown, CreditCard,
  Download, Image as ImageIcon, Trash2, Upload, CheckCircle2, Eye, Plus,
  ChevronDown, ChevronUp
} from 'lucide-react';
import { formatThaiDate } from './payrollHelpers';

export default function PayrollPayslipModal({
  isOpen,
  onClose,
  selectedEmp,
  paidData,
  activeStart,
  activeEnd,
  transferSlip,
  onSlipUpload,
  onClearSlip,
  onDownloadQR,
  onConfirmPayment,
  onPreviewPayslipImage,
  onOpenOtModal,
  isSaving
}) {
  const [showOtDetails, setShowOtDetails] = useState(true);

  useEffect(() => {
    if (isOpen && selectedEmp) {
      setShowOtDetails((selectedEmp.otEntries || []).length <= 3);
    }
  }, [isOpen, selectedEmp?.id]);

  if (!isOpen || !selectedEmp) return null;

  const formatShortDate = (d) =>
    d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

  const isPartTime = selectedEmp.employment_type === 'part_time';

  const grossVal = paidData ? paidData.grossAmount : selectedEmp.grossSalary || 0;
  const otVal = paidData ? paidData.otAmount || 0 : selectedEmp.otAmount || 0;
  const otEntries = selectedEmp.otEntries || [];
  const lateVal = paidData ? paidData.latePenalty : selectedEmp.latePenalty || 0;
  const advanceVal = paidData ? paidData.advanceDeduction : selectedEmp.advanceDeduction || 0;
  const netVal = paidData ? paidData.finalNet : selectedEmp.netSalary || 0;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-md sm:max-w-lg rounded-t-4xl sm:rounded-4xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-left">
        {/* Header */}
        <div className="p-4 px-5 border-b flex justify-between items-center gap-2 bg-white shrink-0">
          <div className="min-w-0 text-left">
            <h3 className="font-bold text-gray-800 text-base sm:text-lg truncate">
              {paidData ? 'สลิปเงินเดือน (โอนแล้ว)' : 'รายละเอียดเงินเดือน & ยืนยันจ่าย'}
            </h3>
            <p className="text-xs sm:text-sm text-emerald-700 font-semibold mt-0.5 truncate">
              {selectedEmp.name} ({selectedEmp.position || 'พนักงาน'})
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
              onClick={onClose}
              className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm flex-1">
          {/* 1. สรุปยอดโอนสุทธิ */}
          <div className="bg-emerald-50/70 p-4 rounded-3xl border border-emerald-100 text-center">
            <span className="text-gray-500 text-xs font-medium block">ยอดเงินสุทธิที่โอนจริง</span>
            <span className="text-3xl font-black text-[#15803d] font-mono mt-1 block">
              ฿{Number(netVal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-[11px] text-emerald-700/80 mt-1 block">
              รอบวันที่: {formatShortDate(activeStart)} – {formatShortDate(activeEnd)}
            </span>
          </div>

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
                  {isPartTime ? `${selectedEmp.hoursWorked} ชม.` : `${selectedEmp.daysWorked} วัน`}
                </span>
                {isPartTime && (
                  <span className="text-[9px] text-gray-400 block">
                    (เข้างานทั้งหมด {selectedEmp.daysWorked} วัน)
                  </span>
                )}
              </div>
              <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-100">
                <span className="text-[10px] sm:text-xs text-gray-400 font-medium block">เวลามาสายสะสม</span>
                <span className="font-bold text-orange-600 font-mono text-xs sm:text-sm">
                  {selectedEmp.lateMinutes} นาที
                </span>
                <span className="text-[9px] text-gray-400 block">
                  (หัก ฿{selectedEmp.late_penalty_rate || 0}/นาที)
                </span>
              </div>
            </div>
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
                  {isPartTime
                    ? `ค่าจ้างพื้นฐาน (${selectedEmp.hoursWorked} ชม. × ฿${selectedEmp.salary_rate})`
                    : `ค่าจ้างพื้นฐาน (${selectedEmp.daysWorked} วัน × ฿${selectedEmp.salary_rate})`}
                </span>
                <span className="font-bold text-gray-800 font-mono shrink-0">฿{Number(grossVal).toFixed(2)}</span>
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
                  {otVal > 0 ? `+฿${Number(otVal).toFixed(2)}` : '฿0.00'}
                </span>
              </div>

              {otEntries.length > 0 && showOtDetails && (
                <>
                  <div className="ml-2 mt-1 bg-teal-50/70 border border-teal-100 rounded-xl p-2.5 pr-2 space-y-1.5 max-h-36 overflow-y-auto">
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
                <span>หักมาสาย ({selectedEmp.lateMinutes} นาที)</span>
                <span className="font-bold text-red-600 font-mono shrink-0">-฿{Number(lateVal).toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center gap-2 text-gray-600 pl-2">
                <span>
                  หักเบิกเงินล่วงหน้า{' '}
                  {selectedEmp.approvedAdvancesCount > 0 && (
                    <span className="text-[10px] text-orange-600 font-bold">
                      (อนุมัติแล้ว {selectedEmp.approvedAdvancesCount} รายการ)
                    </span>
                  )}
                </span>
                <span className="font-bold text-red-600 font-mono shrink-0">-฿{Number(advanceVal).toFixed(2)}</span>
              </div>
            </div>
          </div>

          {/* 4. ข้อมูลบัญชีรับเงินพนักงาน */}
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
                        onClick={() => onDownloadQR(selectedEmp.qr_code_url, selectedEmp.name)}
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

          {/* 5. แนบหลักฐานสลิปการโอนเงิน */}
          <div className="p-4 bg-emerald-50/50 border border-emerald-100 rounded-2xl space-y-3 text-left">
            <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-emerald-900">
              <div className="flex items-center space-x-1.5">
                <ImageIcon size={16} className="text-emerald-700 shrink-0" />
                <span>หลักฐานสลิปการโอนเงิน</span>
              </div>
              {transferSlip && !paidData && (
                <button
                  type="button"
                  onClick={onClearSlip}
                  className="text-red-500 hover:text-red-700 flex items-center space-x-0.5 text-[10px] sm:text-xs cursor-pointer"
                >
                  <Trash2 size={12} />
                  <span>ลบสลิป</span>
                </button>
              )}
            </div>

            {transferSlip ? (
              <div className="relative rounded-2xl overflow-hidden border border-emerald-200 bg-white p-2 text-center shadow-sm">
                <img
                  src={transferSlip}
                  alt="สลิปการโอนเงิน"
                  className="max-h-56 w-auto mx-auto rounded-xl object-contain"
                />
                <span className="block text-[10px] sm:text-xs text-emerald-600 font-bold mt-1.5">
                  ✓ แนบสลิปการโอนแล้ว
                </span>
              </div>
            ) : (
              <label className="border-2 border-dashed border-emerald-300 hover:border-emerald-500 rounded-2xl p-4 flex flex-col items-center justify-center bg-white cursor-pointer transition group">
                <div className="w-10 h-10 bg-emerald-100/70 text-emerald-700 rounded-full flex items-center justify-center mb-1.5 group-hover:scale-110 transition">
                  <Upload size={18} />
                </div>
                <span className="text-xs sm:text-sm font-bold text-emerald-800">คลิกเพื่อแนบสลิปโอนเงิน</span>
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
              disabled={isSaving}
              className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-lg transition text-xs sm:text-sm flex items-center justify-center space-x-2 active:scale-[0.98] disabled:bg-gray-400 cursor-pointer"
            >
              <CheckCircle2 size={18} />
              <span>{isSaving ? 'กำลังบันทึกลงระบบ...' : 'ยืนยันโอนเงิน & ส่งสลิป'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}