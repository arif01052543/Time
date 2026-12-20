import React from 'react';
import {
  FileText, Banknote, CheckCircle2, XCircle, AlertCircle,
  Clock, Calendar, X
} from 'lucide-react';

export default function EmployeeActionModals({
  alertModal,
  onCloseAlert,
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