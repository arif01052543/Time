import React from 'react';
import { X, Plus, Edit3, RotateCcw, Check, ShieldAlert } from 'lucide-react';
import { formatTime, formatThaiDate } from './attendanceHelpers';

export function PhotoPreviewModal({ previewPhoto, onClose }) {
  if (!previewPhoto) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl overflow-hidden max-w-md w-full shadow-2xl border border-gray-200 text-left"
      >
        <div className="bg-[#15803d] text-white px-5 py-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-extrabold text-sm sm:text-base truncate">
              {previewPhoto.title}
            </h3>
            <p className="text-[11px] text-emerald-100 truncate">
              {previewPhoto.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 bg-white/15 hover:bg-white/25 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="bg-black flex items-center justify-center max-h-[70dvh] min-h-[200px] overflow-hidden">
          {previewPhoto.url ? (
            <img
              src={previewPhoto.url}
              alt={previewPhoto.title || 'รูปถ่ายลงเวลา'}
              className="w-full h-auto max-h-[70dvh] object-contain"
            />
          ) : (
            <p className="text-gray-400 text-xs sm:text-sm py-10">ไม่พบรูปภาพ</p>
          )}
        </div>

        <div className="p-3.5 bg-white text-center">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-2xl text-xs sm:text-sm cursor-pointer"
          >
            ปิดรูปภาพ
          </button>
        </div>
      </div>
    </div>
  );
}

export function AttendanceEntryModal({
  entryModal,
  setEntryModal,
  employees,
  isSavingEntry,
  onClose,
  onSave,
  onShiftLookup
}) {
  if (!entryModal.open) return null;

  const isWarningHint =
    typeof entryModal.shiftHint === 'string' &&
    (entryModal.shiftHint.includes('หมายเหตุ') || entryModal.shiftHint.includes('ไม่สำเร็จ'));

  return (
    <div
      onClick={() => !isSavingEntry && onClose()}
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-md rounded-t-[32px] sm:rounded-[32px] p-5 sm:p-6 shadow-2xl space-y-4 text-xs sm:text-sm max-h-[92dvh] overflow-y-auto overscroll-contain text-left"
      >
        <div className="flex justify-between items-center gap-2 border-b pb-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-9 h-9 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
              {entryModal.mode === 'create' ? <Plus size={18} /> : <Edit3 size={18} />}
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-gray-800 text-sm sm:text-base truncate">
                {entryModal.mode === 'create' ? 'เพิ่มการลงเวลาย้อนหลัง' : 'แก้ไขเวลาเข้า–ออกงาน'}
              </h3>
              {entryModal.mode === 'edit' && (
                <p className="text-[11px] text-emerald-700 font-semibold truncate">
                  พนักงาน: {entryModal.empName}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={isSavingEntry}
            onClick={onClose}
            className="w-8 h-8 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed text-gray-500 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={onSave} className="space-y-3.5">
          {entryModal.mode === 'create' && (
            <div className="min-w-0">
              <label className="font-bold text-gray-700 block mb-1">เลือกพนักงาน</label>
              <select
                value={entryModal.userId}
                onChange={(e) => {
                  const newUserId = e.target.value;
                  const emp = employees.find((item) => item.id === newUserId);
                  setEntryModal((prev) => ({
                    ...prev,
                    userId: newUserId,
                    empName: emp?.name || '',
                    ...(!newUserId ? { shiftHint: '' } : {})
                  }));
                  if (newUserId && entryModal.workDate) {
                    onShiftLookup(newUserId, entryModal.workDate, true);
                  }
                }}
                className="w-full max-w-full min-w-0 p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-semibold box-border cursor-pointer"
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

          <div className="min-w-0">
            <label className="font-bold text-gray-700 block mb-1">วันที่ทำงาน</label>
            <input
              type="date"
              value={entryModal.workDate}
              onChange={(e) => {
                const newDate = e.target.value;
                setEntryModal((prev) => ({
                  ...prev,
                  workDate: newDate,
                  ...(!newDate ? { shiftHint: '' } : {})
                }));
                if (newDate && entryModal.userId) {
                  onShiftLookup(entryModal.userId, newDate, entryModal.mode === 'create');
                }
              }}
              className="w-full max-w-full min-w-0 p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono font-bold box-border appearance-none"
              required
            />
            {entryModal.shiftHint && (
              <p
                className={`text-[11px] font-semibold mt-1 px-1 ${
                  isWarningHint ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {entryModal.shiftHint}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="font-bold text-gray-700 block mb-1">เวลาเข้างาน</label>
              <input
                type="time"
                value={entryModal.checkInTime}
                onChange={(e) =>
                  setEntryModal((prev) => ({ ...prev, checkInTime: e.target.value }))
                }
                className="w-full max-w-full min-w-0 p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono font-bold text-center box-border appearance-none"
                required
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center justify-between gap-1 mb-1">
                <label className="font-bold text-gray-700 truncate">เวลาออกงาน</label>
                {entryModal.checkOutTime && (
                  <button
                    type="button"
                    disabled={isSavingEntry}
                    onClick={() => setEntryModal((prev) => ({ ...prev, checkOutTime: '' }))}
                    className="text-[10px] font-bold text-amber-700 hover:text-amber-900 disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-0.5 cursor-pointer whitespace-nowrap shrink-0"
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
                onChange={(e) =>
                  setEntryModal((prev) => ({ ...prev, checkOutTime: e.target.value }))
                }
                className="w-full max-w-full min-w-0 p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono font-bold text-center box-border appearance-none"
              />
            </div>
          </div>

          <p className="text-[11px] text-gray-500 bg-gray-50 p-2.5 rounded-xl border border-gray-100 leading-relaxed">
            หากเวลาออกงานน้อยกว่าเวลาเข้างาน (เช่น เข้า 16:00 ออก 00:30) ระบบจะนับเป็นวันถัดไปอัตโนมัติ และคำนวณนาทีมาสายใหม่ตามตารางกะของวันนั้น
          </p>

          <div className="min-w-0">
            <label className="font-bold text-gray-700 block mb-1">หมายเหตุการแก้ไข (ถ้ามี)</label>
            <input
              type="text"
              placeholder="เช่น พนักงานลืมกดออกงานตอนปิดร้าน"
              value={entryModal.adminNote}
              onChange={(e) =>
                setEntryModal((prev) => ({ ...prev, adminNote: e.target.value }))
              }
              className="w-full max-w-full min-w-0 p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={isSavingEntry}
              onClick={onClose}
              className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed text-gray-700 font-bold rounded-2xl transition cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSavingEntry}
              className="flex-1 py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition flex items-center justify-center space-x-1.5 cursor-pointer disabled:bg-gray-400 disabled:cursor-not-allowed"
            >
              <Check size={16} />
              <span>{isSavingEntry ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DeleteAttendanceModal({
  deleteTarget,
  isDeletingEntry,
  onClose,
  onConfirm
}) {
  if (!deleteTarget) return null;

  return (
    <div
      onClick={() => !isDeletingEntry && onClose()}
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
          <p className="text-xs text-gray-500 mt-1 leading-relaxed">
            พนักงาน: <span className="font-bold text-gray-800">{deleteTarget.empName}</span>
            <br />
            วันที่ {formatThaiDate(deleteTarget.workDate)} (เข้า {formatTime(deleteTarget.checkInTime)} น.)
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={isDeletingEntry}
            onClick={onClose}
            className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed text-gray-700 font-bold rounded-2xl text-xs cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={isDeletingEntry}
            onClick={onConfirm}
            className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-2xl text-xs shadow-sm cursor-pointer disabled:bg-gray-400 disabled:cursor-not-allowed"
          >
            {isDeletingEntry ? 'กำลังลบ...' : 'ลบรายการนี้'}
          </button>
        </div>
      </div>
    </div>
  );
}