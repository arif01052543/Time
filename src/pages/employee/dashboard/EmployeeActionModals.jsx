import React, { useState, useEffect } from 'react';
import {
  FileText, Banknote, CheckCircle2, XCircle, AlertCircle,
  Clock, Calendar, History, AlertTriangle, Camera, ChevronDown, X
} from 'lucide-react';
import {
  calculateLateMinutes,
  calculateEntryHours,
  toLocalDateStr
} from '../../admin/payroll/payrollHelpers';

const HISTORY_PAGE_SIZE = 15;

export default function EmployeeActionModals({
  alertModal,
  onCloseAlert,
  showAttendanceModal = false,
  onCloseAttendanceModal,
  selectedAttendanceMonth,
  setSelectedAttendanceMonth,
  attendanceHistory = [],
  attendanceSchedulesMap = {},
  loadingAttendanceHistory = false,
  userProfile,
  shopInfo,
  showLeaveModal,
  onCloseLeaveModal,
  leaveModalTab = 'form',
  setLeaveModalTab,
  selectedLeaveMonth,
  setSelectedLeaveMonth,
  myLeaves = [],
  leaveForm,
  setLeaveForm,
  onSubmitLeave,
  showAdvanceModal,
  onCloseAdvanceModal,
  advanceModalTab = 'form',
  setAdvanceModalTab,
  selectedAdvanceMonth,
  setSelectedAdvanceMonth,
  myAdvances = [],
  advanceForm,
  setAdvanceForm,
  onSubmitAdvance,
  submittingRequest = false
}) {
  const [attendanceFilter, setAttendanceFilter] = useState('all'); // 'all' | 'present' | 'late'
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(HISTORY_PAGE_SIZE);
  const [previewSelfie, setPreviewSelfie] = useState(null);

  useEffect(() => {
    setVisibleHistoryCount(HISTORY_PAGE_SIZE);
  }, [selectedAttendanceMonth, attendanceFilter, showAttendanceModal]);

  const filteredLeaves = myLeaves.filter((item) => {
    if (!selectedLeaveMonth) return true;
    const startMonth = (item.start_date || '').slice(0, 7);
    const endMonth = (item.end_date || '').slice(0, 7);
    const createdMonth = (item.created_at || '').slice(0, 7);
    return (
      startMonth === selectedLeaveMonth ||
      endMonth === selectedLeaveMonth ||
      (!startMonth && createdMonth === selectedLeaveMonth)
    );
  });

  const filteredAdvances = myAdvances.filter((item) => {
    if (!selectedAdvanceMonth) return true;
    const createdMonth = (item.created_at || '').slice(0, 7);
    return createdMonth === selectedAdvanceMonth;
  });

  // แปลงรายการลงเวลาของพนักงานพร้อมคำนวณสายและชั่วโมงทำงาน
  const processedAttendance = attendanceHistory.map((entry) => {
    const checkInTime = entry.created_at || entry.clock_in || entry.check_in;
    const checkOutTime = entry.check_out || entry.clock_out || null;
    const workDate = toLocalDateStr(checkInTime);
    const daySched = attendanceSchedulesMap[workDate];
    const effectiveStart =
      daySched?.start_time || userProfile?.work_start || shopInfo?.default_work_start || '16:00';

    const lateMinutes = calculateLateMinutes(checkInTime, effectiveStart);
    const { hours, isIncomplete } = calculateEntryHours(entry);

    return {
      ...entry,
      workDate,
      shiftStart: effectiveStart,
      checkInTime,
      checkOutTime,
      checkInPhoto: entry.check_in_photo || null,
      checkOutPhoto: entry.check_out_photo || null,
      lateMinutes,
      hoursWorked: Number(hours.toFixed(2)),
      isIncomplete,
      statusType: lateMinutes > 0 ? 'late' : 'present'
    };
  });

  const filteredAttendance = processedAttendance.filter((item) => {
    if (attendanceFilter === 'present') return item.statusType === 'present';
    if (attendanceFilter === 'late') return item.statusType === 'late';
    return true;
  });

  const visibleAttendance = filteredAttendance.slice(0, visibleHistoryCount);
  const remainingAttendanceCount = Math.max(0, filteredAttendance.length - visibleHistoryCount);

  const renderStatusPill = (status) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 shrink-0">
          <CheckCircle2 size={12} />
          <span>อนุมัติแล้ว</span>
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 shrink-0">
          <XCircle size={12} />
          <span>ไม่อนุมัติ</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-700 shrink-0">
        <Clock size={12} />
        <span>รออนุมัติ</span>
      </span>
    );
  };

  const formatThaiDateTime = (isoStr) => {
    if (!isoStr) return '';
    return new Date(isoStr).toLocaleDateString('th-TH', {
      day: 'numeric',
      month: 'short',
      year: '2-digit'
    });
  };

  const formatWorkDateThai = (dateStr) => {
    if (!dateStr) return '-';
    const [y, m, d] = dateStr.split('-').map(Number);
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
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  return (
    <>
      {/* CUSTOM ALERT POPUP (อยู่ชั้นบนสุด z-[60] เสมอ) */}
      {alertModal.show && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-center p-4 z-[60] animate-in fade-in zoom-in duration-200">
          <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl text-center space-y-4">
            {alertModal.type === 'success' && (
              <div className="w-16 h-16 bg-emerald-100 text-[#15803d] rounded-full flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 size={40} strokeWidth={2.5} />
              </div>
            )}
            {alertModal.type === 'error' && (
              <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <XCircle size={40} strokeWidth={2.5} />
              </div>
            )}
            {alertModal.type === 'warning' && (
              <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <AlertCircle size={40} strokeWidth={2.5} />
              </div>
            )}

            <div>
              <h3 className="font-extrabold text-gray-800 text-base sm:text-lg">{alertModal.title}</h3>
              <p className="text-xs sm:text-sm text-gray-500 mt-1 leading-relaxed">{alertModal.message}</p>
            </div>

            <button
              onClick={onCloseAlert}
              className="w-full py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm active:scale-95 cursor-pointer"
            >
              ตกลง
            </button>
          </div>
        </div>
      )}

      {/* MODAL แสดงรูปเซลฟี่ลงเวลา (ชั้นบนสุด z-[65]) */}
      {previewSelfie && (
        <div
          onClick={() => setPreviewSelfie(null)}
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-[65]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl overflow-hidden max-w-sm sm:max-w-md w-full shadow-2xl"
          >
            <div className="bg-[#15803d] text-white px-4 py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-bold text-sm truncate">{previewSelfie.title}</h4>
                <p className="text-[11px] text-emerald-100 truncate">{previewSelfie.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSelfie(null)}
                className="w-8 h-8 bg-white/15 hover:bg-white/25 rounded-full flex items-center justify-center cursor-pointer shrink-0 transition"
              >
                <X size={15} />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[65dvh]">
              <img src={previewSelfie.url} alt={previewSelfie.title} className="w-full max-h-[65dvh] object-contain" />
            </div>
            <div className="p-3 bg-white">
              <button
                type="button"
                onClick={() => setPreviewSelfie(null)}
                className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-xl text-xs cursor-pointer transition"
              >
                ปิดรูปภาพ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ประวัติการลงเวลาเข้า-ออกงานของพนักงาน */}
      {showAttendanceModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-3.5 text-xs sm:text-sm max-h-[90dvh] flex flex-col">
            <div className="flex justify-between items-center gap-2 border-b pb-3 shrink-0">
              <div className="flex items-center space-x-2 min-w-0">
                <div className="w-8 h-8 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <History size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-gray-800 text-sm sm:text-base truncate">ประวัติการลงเวลาของฉัน</h3>
                  <p className="text-[11px] text-gray-400">ทั้งหมด {processedAttendance.length} วันในเดือนนี้</p>
                </div>
              </div>
              <button
                onClick={onCloseAttendanceModal}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 font-bold rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* แถบเลือกเดือน */}
            <div className="flex items-center justify-between gap-2 bg-emerald-50/70 p-2.5 rounded-2xl border border-emerald-100 shrink-0">
              <div className="flex items-center space-x-1.5 text-[#15803d] font-bold text-xs whitespace-nowrap shrink-0">
                <Calendar size={15} className="shrink-0" />
                <span>เลือกเดือน:</span>
              </div>
              <input
                type="month"
                value={selectedAttendanceMonth}
                onChange={(e) => e.target.value && setSelectedAttendanceMonth(e.target.value)}
                className="bg-white border border-emerald-200 rounded-xl px-2.5 py-1 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-600 cursor-pointer"
              />
            </div>

            {/* Filter 3 สถานะ */}
            <div className="grid grid-cols-3 gap-1.5 bg-gray-100 p-1 rounded-2xl shrink-0 text-center">
              <button
                type="button"
                onClick={() => setAttendanceFilter('all')}
                className={`py-1.5 px-1 rounded-xl font-bold text-[11px] transition cursor-pointer truncate ${
                  attendanceFilter === 'all' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-500'
                }`}
              >
                ทั้งหมด ({processedAttendance.length})
              </button>
              <button
                type="button"
                onClick={() => setAttendanceFilter('present')}
                className={`py-1.5 px-1 rounded-xl font-bold text-[11px] transition cursor-pointer truncate ${
                  attendanceFilter === 'present' ? 'bg-white text-emerald-700 shadow-xs' : 'text-gray-500'
                }`}
              >
                ตรงเวลา ({processedAttendance.filter((i) => i.statusType === 'present').length})
              </button>
              <button
                type="button"
                onClick={() => setAttendanceFilter('late')}
                className={`py-1.5 px-1 rounded-xl font-bold text-[11px] transition cursor-pointer truncate ${
                  attendanceFilter === 'late' ? 'bg-white text-orange-600 shadow-xs' : 'text-gray-500'
                }`}
              >
                มาสาย ({processedAttendance.filter((i) => i.statusType === 'late').length})
              </button>
            </div>

            {/* รายการประวัติการลงเวลา */}
            <div className="overflow-y-auto flex-1 space-y-2 pr-1">
              {loadingAttendanceHistory ? (
                <div className="text-center py-12 text-gray-400 text-xs">กำลังโหลดประวัติการลงเวลา...</div>
              ) : visibleAttendance.length === 0 ? (
                <div className="text-center py-12 bg-gray-50 rounded-2xl border border-gray-100 text-gray-400 text-xs">
                  ไม่พบประวัติการลงเวลาในเงื่อนไขที่เลือก
                </div>
              ) : (
                <>
                  {visibleAttendance.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-2xl bg-gray-50 border border-gray-100 flex items-center justify-between gap-2 text-left"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-1.5">
                          <span className="font-extrabold text-gray-800 text-xs">
                            {formatWorkDateThai(item.workDate)}
                          </span>
                          <span className="text-[10px] text-gray-400">(กะ {item.shiftStart})</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono">
                          <span className="font-bold text-gray-700">{formatTimeShort(item.checkInTime)}</span>
                          <span className="text-gray-300">–</span>
                          <span className={item.checkOutTime ? 'font-bold text-gray-700' : 'text-amber-600 font-sans text-[10px] font-semibold'}>
                            {item.checkOutTime ? formatTimeShort(item.checkOutTime) : 'ยังไม่ลงเวลาออก'}
                          </span>
                          {!item.isIncomplete && (
                            <span className="text-gray-400 font-sans text-[10px]">
                              • {item.hoursWorked} ชม.
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center space-x-1.5 shrink-0">
                        {item.checkInPhoto && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSelfie({
                                url: item.checkInPhoto,
                                title: 'รูปเข้างาน',
                                subtitle: `${formatWorkDateThai(item.workDate)} • เวลา ${formatTimeShort(item.checkInTime)} น.`
                              })
                            }
                            title="ดูรูปเข้างาน"
                            className="w-7 h-7 bg-emerald-100/80 hover:bg-emerald-200 text-[#15803d] rounded-lg flex items-center justify-center cursor-pointer transition"
                          >
                            <Camera size={13} />
                          </button>
                        )}

                        {item.checkOutPhoto && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSelfie({
                                url: item.checkOutPhoto,
                                title: 'รูปออกงาน',
                                subtitle: `${formatWorkDateThai(item.workDate)} • เวลา ${formatTimeShort(item.checkOutTime)} น.`
                              })
                            }
                            title="ดูรูปออกงาน"
                            className="w-7 h-7 bg-orange-100/80 hover:bg-orange-200 text-orange-700 rounded-lg flex items-center justify-center cursor-pointer transition"
                          >
                            <Camera size={13} />
                          </button>
                        )}

                        {item.statusType === 'late' ? (
                          <span className="px-2 py-1 rounded-lg text-[10px] font-bold bg-orange-100 text-orange-700 inline-flex items-center space-x-0.5">
                            <AlertTriangle size={11} />
                            <span>สาย {item.lateMinutes}น.</span>
                          </span>
                        ) : (
                          <span className="px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-100 text-emerald-700 inline-flex items-center space-x-0.5">
                            <CheckCircle2 size={11} />
                            <span>ปกติ</span>
                          </span>
                        )}
                      </div>
                    </div>
                  ))}

                  {remainingAttendanceCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setVisibleHistoryCount((prev) => prev + HISTORY_PAGE_SIZE)}
                      className="w-full py-2.5 bg-white hover:bg-emerald-50 text-[#15803d] font-bold text-xs rounded-xl border border-emerald-200 flex items-center justify-center space-x-1 cursor-pointer transition"
                    >
                      <ChevronDown size={15} />
                      <span>ดูเพิ่มเติม (เหลืออีก {remainingAttendanceCount} รายการ)</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL ยื่นใบลา & ประวัติการลา */}
      {showLeaveModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 text-xs sm:text-sm max-h-[90dvh] flex flex-col">
            <div className="flex justify-between items-center border-b pb-3 shrink-0">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <FileText size={18} />
                </div>
                <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">การลางาน</h3>
              </div>
              <button
                onClick={onCloseLeaveModal}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 font-bold rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-gray-100 p-1 rounded-2xl shrink-0">
              <button
                type="button"
                onClick={() => setLeaveModalTab && setLeaveModalTab('form')}
                className={`py-2 rounded-xl font-bold text-xs transition cursor-pointer ${
                  leaveModalTab === 'form' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-500'
                }`}
              >
                ยื่นใบลาใหม่
              </button>
              <button
                type="button"
                onClick={() => setLeaveModalTab && setLeaveModalTab('history')}
                className={`py-2 rounded-xl font-bold text-xs transition cursor-pointer ${
                  leaveModalTab === 'history' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-500'
                }`}
              >
                ประวัติเดือนนี้ ({filteredLeaves.length})
              </button>
            </div>

            {leaveModalTab === 'form' ? (
              <form onSubmit={onSubmitLeave} className="space-y-3.5 overflow-y-auto flex-1 text-left">
                <div>
                  <label className="font-bold text-gray-700 block mb-1">ประเภทการลา</label>
                  <select
                    value={leaveForm.leave_type}
                    onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })}
                    className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-medium text-xs sm:text-sm cursor-pointer box-border"
                  >
                    <option value="ลากิจ">ลากิจ</option>
                    <option value="ลาป่วย">ลาป่วย</option>
                    <option value="ลาพักร้อน">ลาพักร้อน</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 w-full box-border">
                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 text-[11px] sm:text-xs">ตั้งแต่วันที่</label>
                    <input
                      type="date"
                      value={leaveForm.start_date}
                      onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })}
                      className="w-full min-w-0 max-w-full block px-3 py-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs font-mono font-semibold text-gray-800 box-border appearance-none"
                      required
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 text-[11px] sm:text-xs">ถึงวันที่</label>
                    <input
                      type="date"
                      value={leaveForm.end_date}
                      onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })}
                      className="w-full min-w-0 max-w-full block px-3 py-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs font-mono font-semibold text-gray-800 box-border appearance-none"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-gray-700 block mb-1">เหตุผลการลา</label>
                  <textarea
                    rows={3}
                    value={leaveForm.reason}
                    onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                    placeholder="ระบุเหตุผลการลากิจ / ลาป่วย..."
                    className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm box-border"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm active:scale-95 cursor-pointer"
                >
                  {submittingRequest ? 'กำลังส่งคำขอ...' : 'ยื่นใบลา'}
                </button>
              </form>
            ) : (
              <div className="overflow-y-auto flex-1 space-y-2.5 pr-1">
                <div className="flex items-center justify-between gap-2 bg-emerald-50/70 p-2.5 rounded-2xl border border-emerald-100">
                  <div className="flex items-center space-x-1.5 text-[#15803d] font-bold text-xs whitespace-nowrap shrink-0">
                    <Calendar size={15} className="shrink-0" />
                    <span>เลือกเดือน:</span>
                  </div>
                  <input
                    type="month"
                    value={selectedLeaveMonth}
                    onChange={(e) => setSelectedLeaveMonth(e.target.value)}
                    className="bg-white border border-emerald-200 rounded-xl px-2.5 py-1 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-600 cursor-pointer"
                  />
                </div>

                {filteredLeaves.length === 0 ? (
                  <div className="text-center py-10 bg-gray-50 rounded-2xl border border-gray-100 text-gray-400">
                    ไม่มีประวัติการยื่นใบลาในเดือนนี้
                  </div>
                ) : (
                  filteredLeaves.map((item) => (
                    <div key={item.id} className="p-3.5 rounded-2xl bg-gray-50 border border-gray-100 space-y-1.5 text-left">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-gray-800 text-xs sm:text-sm">{item.leave_type}</span>
                        {renderStatusPill(item.status)}
                      </div>
                      <p className="text-[11px] font-mono text-emerald-700 font-bold">
                        วันที่: {item.start_date}
                        {item.end_date && item.end_date !== item.start_date ? ` ถึง ${item.end_date}` : ''}
                      </p>
                      {item.reason && (
                        <p className="text-xs text-gray-600">
                          <span className="font-bold text-gray-700">เหตุผล:</span> {item.reason}
                        </p>
                      )}
                      {item.created_at && (
                        <p className="text-[10px] text-gray-400">ส่งคำขอเมื่อ: {formatThaiDateTime(item.created_at)}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL ขอเบิกเงิน & ประวัติการเบิกเงิน */}
      {showAdvanceModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 text-xs sm:text-sm max-h-[90dvh] flex flex-col">
            <div className="flex justify-between items-center border-b pb-3 shrink-0">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <Banknote size={18} />
                </div>
                <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">เบิกเงินล่วงหน้า</h3>
              </div>
              <button
                onClick={onCloseAdvanceModal}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 font-bold rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-gray-100 p-1 rounded-2xl shrink-0">
              <button
                type="button"
                onClick={() => setAdvanceModalTab && setAdvanceModalTab('form')}
                className={`py-2 rounded-xl font-bold text-xs transition cursor-pointer ${
                  advanceModalTab === 'form' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-500'
                }`}
              >
                ขอเบิกเงินใหม่
              </button>
              <button
                type="button"
                onClick={() => setAdvanceModalTab && setAdvanceModalTab('history')}
                className={`py-2 rounded-xl font-bold text-xs transition cursor-pointer ${
                  advanceModalTab === 'history' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-500'
                }`}
              >
                ประวัติเดือนนี้ ({filteredAdvances.length})
              </button>
            </div>

            {advanceModalTab === 'form' ? (
              <form onSubmit={onSubmitAdvance} className="space-y-3.5 overflow-y-auto flex-1 text-left">
                <div>
                  <label className="font-bold text-gray-700 block mb-1">จำนวนเงินที่ขอเบิก (บาท)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    placeholder="เช่น 500"
                    value={advanceForm.amount}
                    onChange={(e) => setAdvanceForm({ ...advanceForm, amount: e.target.value })}
                    className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono font-bold box-border"
                    required
                  />
                </div>

                <div>
                  <label className="font-bold text-gray-700 block mb-1">เหตุผลความจำเป็น</label>
                  <textarea
                    rows={3}
                    value={advanceForm.reason}
                    onChange={(e) => setAdvanceForm({ ...advanceForm, reason: e.target.value })}
                    placeholder="ระบุเหตุผลการขอเบิกเงินล่วงหน้า..."
                    className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm box-border"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm active:scale-95 cursor-pointer"
                >
                  {submittingRequest ? 'กำลังส่งคำขอ...' : 'ส่งคำขอเบิกเงิน'}
                </button>
              </form>
            ) : (
              <div className="overflow-y-auto flex-1 space-y-2.5 pr-1">
                <div className="flex items-center justify-between gap-2 bg-emerald-50/70 p-2.5 rounded-2xl border border-emerald-100">
                  <div className="flex items-center space-x-1.5 text-[#15803d] font-bold text-xs whitespace-nowrap shrink-0">
                    <Calendar size={15} className="shrink-0" />
                    <span>เลือกเดือน:</span>
                  </div>
                  <input
                    type="month"
                    value={selectedAdvanceMonth}
                    onChange={(e) => setSelectedAdvanceMonth(e.target.value)}
                    className="bg-white border border-emerald-200 rounded-xl px-2.5 py-1 text-xs font-bold text-gray-800 focus:outline-none focus:border-emerald-600 cursor-pointer"
                  />
                </div>

                {filteredAdvances.length === 0 ? (
                  <div className="text-center py-10 bg-gray-50 rounded-2xl border border-gray-100 text-gray-400">
                    ไม่มีประวัติการขอเบิกเงินในเดือนนี้
                  </div>
                ) : (
                  filteredAdvances.map((item) => (
                    <div key={item.id} className="p-3.5 rounded-2xl bg-gray-50 border border-gray-100 space-y-1.5 text-left">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-gray-800 font-mono text-sm sm:text-base">
                          {Number(item.amount || 0).toLocaleString()} บาท
                        </span>
                        {renderStatusPill(item.status)}
                      </div>
                      {item.reason && (
                        <p className="text-xs text-gray-600">
                          <span className="font-bold text-gray-700">เหตุผล:</span> {item.reason}
                        </p>
                      )}
                      {item.created_at && (
                        <p className="text-[10px] text-gray-400">วันที่ขอเบิก: {formatThaiDateTime(item.created_at)}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}