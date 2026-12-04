import React, { useState, useEffect } from 'react';
import { CalendarClock, ArrowLeftRight, Clock, CheckCircle2, XCircle, Coffee, Calendar, X } from 'lucide-react';

export default function EmployeeScheduleModal({
  isOpen,
  onClose,
  scheduleModalTab = 'calendar', // 'calendar' | 'swap' | 'history'
  setScheduleModalTab,
  monthSchedules = [],
  todayDateStr,
  userProfile,
  shopInfo,
  myTransfers = [],
  swapForm,
  setSwapForm,
  coworkers = [],
  submittingSwap = false,
  onSubmitSwapRequest
}) {
  const getCurrentMonthStr = () => {
    if (todayDateStr) return todayDateStr.slice(0, 7);
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 7);
  };

  const [selectedHistoryMonth, setSelectedHistoryMonth] = useState(getCurrentMonthStr);

  useEffect(() => {
    if (isOpen) {
      setSelectedHistoryMonth(getCurrentMonthStr());
    }
  }, [isOpen, todayDateStr]);

  if (!isOpen) return null;

  // กรองรายการคำขอโอน/สลับกะตามเดือนที่เลือก
  const filteredTransfers = myTransfers.filter((tr) => {
    if (!selectedHistoryMonth) return true;
    const targetMonth = (tr.source_date || tr.created_at || '').slice(0, 7);
    return targetMonth === selectedHistoryMonth;
  });

  const pendingCount = filteredTransfers.filter((t) => t.status === 'pending').length;

  const renderStatusBadge = (status) => {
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

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-md sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 text-xs sm:text-sm max-h-[90dvh] flex flex-col">
        {/* Header */}
        <div className="flex justify-between items-center gap-2 border-b pb-3 shrink-0">
          <div className="flex items-center space-x-2 min-w-0">
            <div className="w-8 h-8 bg-purple-100 text-purple-700 rounded-xl flex items-center justify-center shrink-0">
              <CalendarClock size={18} />
            </div>
            <h3 className="font-extrabold text-gray-800 text-sm sm:text-base truncate">ตารางกะ & ขอเปลี่ยนกะ</h3>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 font-bold rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* 3 แท็บ: ตารางกะเดือนนี้ / ขอโอน-สลับกะ / สถานะคำขอ */}
        <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-2xl shrink-0">
          <button
            type="button"
            onClick={() => setScheduleModalTab('calendar')}
            className={`py-2 px-1 rounded-xl font-bold text-[11px] sm:text-xs transition cursor-pointer truncate ${
              scheduleModalTab === 'calendar'
                ? 'bg-white text-purple-700 shadow-xs'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            ตารางกะ ({monthSchedules.length})
          </button>

          <button
            type="button"
            onClick={() => setScheduleModalTab('swap')}
            className={`py-2 px-1 rounded-xl font-bold text-[11px] sm:text-xs transition cursor-pointer truncate ${
              scheduleModalTab === 'swap'
                ? 'bg-white text-purple-700 shadow-xs'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            ขอโอน / สลับกะ
          </button>

          <button
            type="button"
            onClick={() => setScheduleModalTab('history')}
            className={`py-2 px-1 rounded-xl font-bold text-[11px] sm:text-xs transition cursor-pointer truncate flex items-center justify-center space-x-1 ${
              scheduleModalTab === 'history'
                ? 'bg-white text-purple-700 shadow-xs'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <span className="truncate">สถานะ ({filteredTransfers.length})</span>
            {pendingCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            )}
          </button>
        </div>

        {/* แท็บที่ 1: ตารางกะเดือนนี้ */}
        {scheduleModalTab === 'calendar' && (
          <div className="overflow-y-auto flex-1 space-y-2.5 pr-1">
            {monthSchedules.length === 0 ? (
              <div className="text-center py-10 bg-gray-50 rounded-2xl border border-gray-100 space-y-1.5 px-4">
                <p className="font-bold text-gray-700">ยังไม่มีตารางกะรายวันในเดือนนี้</p>
                <p className="text-xs text-gray-400">
                  คุณเข้างานตามเวลาปกติ ({userProfile?.work_start || shopInfo?.default_work_start || '16:00'} -{' '}
                  {userProfile?.work_end || shopInfo?.default_work_end || '00:00'} น.)
                </p>
              </div>
            ) : (
              monthSchedules.map((sched) => {
                const isToday = sched.work_date === todayDateStr;
                return (
                  <div
                    key={sched.id || sched.work_date}
                    className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition ${
                      isToday
                        ? 'bg-emerald-50/70 border-emerald-300 shadow-xs'
                        : sched.is_off_day
                        ? 'bg-red-50/50 border-red-100'
                        : 'bg-gray-50/80 border-gray-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-gray-800 font-mono text-xs sm:text-sm">
                          {sched.work_date}
                        </span>
                        {isToday && (
                          <span className="px-2 py-0.5 bg-[#15803d] text-white text-[10px] font-bold rounded-full">
                            วันนี้
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-xs font-bold mt-0.5 flex items-center space-x-1 truncate ${
                          sched.is_off_day ? 'text-red-600' : 'text-[#15803d]'
                        }`}
                      >
                        {sched.is_off_day && <Coffee size={13} className="shrink-0" />}
                        <span className="truncate">{sched.shift_name || (sched.is_off_day ? 'วันหยุด' : 'กะงาน')}</span>
                      </p>
                    </div>

                    <div className="bg-white px-2.5 sm:px-3 py-1.5 rounded-xl border border-gray-200/80 font-mono font-bold text-gray-700 text-[11px] sm:text-xs shrink-0">
                      {sched.is_off_day
                        ? 'หยุดพักผ่อน'
                        : `${sched.start_time || '16:00'} - ${sched.end_time || '00:00'}`}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* แท็บที่ 2: ฟอร์มขอโอน / สลับกะ */}
        {scheduleModalTab === 'swap' && (
          <form onSubmit={onSubmitSwapRequest} className="space-y-3.5 overflow-y-auto flex-1 pr-1 text-left">
            <div>
              <label className="font-bold text-gray-700 block mb-1">รูปแบบคำขอ</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSwapForm({ ...swapForm, transfer_type: 'transfer' })}
                  className={`py-2.5 px-3 rounded-xl border font-bold text-xs transition cursor-pointer ${
                    swapForm.transfer_type === 'transfer'
                      ? 'bg-purple-50 border-purple-500 text-purple-700'
                      : 'bg-gray-50 border-gray-200 text-gray-500'
                  }`}
                >
                  โอนกะให้เพื่อนทำแทน
                </button>
                <button
                  type="button"
                  onClick={() => setSwapForm({ ...swapForm, transfer_type: 'swap' })}
                  className={`py-2.5 px-3 rounded-xl border font-bold text-xs transition cursor-pointer ${
                    swapForm.transfer_type === 'swap'
                      ? 'bg-purple-50 border-purple-500 text-purple-700'
                      : 'bg-gray-50 border-gray-200 text-gray-500'
                  }`}
                >
                  ขอสลับกะกับเพื่อน
                </button>
              </div>
            </div>

            <div>
              <label className="font-bold text-gray-700 block mb-1">วันที่ต้องการเปลี่ยนกะ</label>
              <input
                type="date"
                value={swapForm.source_date}
                onChange={(e) => setSwapForm({ ...swapForm, source_date: e.target.value })}
                className="w-full min-w-0 max-w-full block p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-purple-600 font-mono font-semibold text-xs sm:text-sm box-border appearance-none"
                required
              />
            </div>

            <div>
              <label className="font-bold text-gray-700 block mb-1">เลือกเพื่อนร่วมงาน</label>
              <select
                value={swapForm.target_employee_id}
                onChange={(e) => setSwapForm({ ...swapForm, target_employee_id: e.target.value })}
                className="w-full min-w-0 block p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-purple-600 font-medium text-xs sm:text-sm cursor-pointer box-border"
                required
              >
                <option value="">-- เลือกพนักงาน --</option>
                {coworkers.map((cw) => (
                  <option key={cw.id} value={cw.id}>
                    {cw.name} {cw.position ? `(${cw.position})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-bold text-gray-700 block mb-1">เหตุผล (ไม่บังคับ)</label>
              <textarea
                rows={2}
                value={swapForm.reason}
                onChange={(e) => setSwapForm({ ...swapForm, reason: e.target.value })}
                placeholder="เช่น ติดธุระส่วนตัว ขอให้เพื่อนเข้ากะแทน..."
                className="w-full min-w-0 block p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-purple-600 text-xs sm:text-sm box-border"
              />
            </div>

            <button
              type="submit"
              disabled={submittingSwap}
              className="w-full py-3.5 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm active:scale-95 cursor-pointer flex items-center justify-center space-x-1.5"
            >
              <ArrowLeftRight size={16} className="shrink-0" />
              <span>{submittingSwap ? 'กำลังส่งคำขอ...' : 'ส่งคำขอโอน / สลับกะ'}</span>
            </button>
          </form>
        )}

        {/* แท็บที่ 3: หน้าสถานะคำขอโอน / สลับกะ (แสดงตามเดือนที่เลือก) */}
        {scheduleModalTab === 'history' && (
          <div className="overflow-y-auto flex-1 space-y-2.5 pr-1">
            {/* แถบเลือกเดือน */}
            <div className="flex items-center justify-between gap-2 bg-purple-50/70 p-2.5 rounded-2xl border border-purple-100">
              <div className="flex items-center space-x-1.5 text-purple-700 font-bold text-xs whitespace-nowrap shrink-0">
                <Calendar size={15} className="shrink-0" />
                <span>เลือกเดือน:</span>
              </div>
              <input
                type="month"
                value={selectedHistoryMonth}
                onChange={(e) => setSelectedHistoryMonth(e.target.value)}
                className="bg-white border border-purple-200 rounded-xl px-2.5 py-1 text-xs font-bold text-gray-800 focus:outline-none focus:border-purple-600 cursor-pointer"
              />
            </div>

            {filteredTransfers.length === 0 ? (
              <div className="text-center py-12 bg-gray-50 rounded-2xl border border-gray-100 text-gray-400">
                ไม่มีประวัติคำขอโอน / สลับกะในเดือนนี้
              </div>
            ) : (
              filteredTransfers.map((tr) => {
                const targetEmp = coworkers.find((c) => c.id === tr.target_employee_id);
                const requesterEmp = coworkers.find((c) => c.id === tr.requester_id);
                const isIncoming = tr.target_employee_id === userProfile?.id;

                return (
                  <div
                    key={tr.id}
                    className="p-3.5 rounded-2xl bg-gray-50 border border-gray-100 space-y-1.5 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-gray-800 text-xs sm:text-sm">
                        {tr.transfer_type === 'transfer' ? 'โอนกะ' : 'สลับกะ'} วันที่ {tr.source_date}
                      </span>
                      {renderStatusBadge(tr.status)}
                    </div>

                    <p className="text-[11px] font-bold text-purple-700">
                      {isIncoming
                        ? `จาก: ${requesterEmp?.name || 'เพื่อนร่วมงาน'} (ขอโอน/สลับกับคุณ)`
                        : `ถึง: ${targetEmp?.name || 'เพื่อนร่วมงาน'}`}
                    </p>

                    {tr.reason && (
                      <p className="text-xs text-gray-600">
                        <span className="font-bold text-gray-700">เหตุผล:</span> {tr.reason}
                      </p>
                    )}

                    {tr.created_at && (
                      <p className="text-[10px] text-gray-400">
                        ส่งคำขอเมื่อ:{' '}
                        {new Date(tr.created_at).toLocaleDateString('th-TH', {
                          day: 'numeric',
                          month: 'short',
                          year: '2-digit'
                        })}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}