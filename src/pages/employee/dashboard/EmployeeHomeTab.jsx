import React from 'react';
import {
  Clock, LogOut, MapPin, FileText, Banknote,
  CheckCircle2, ArrowRight, ArrowLeft,
  Store, Coffee, CalendarClock, ArrowLeftRight, Camera, History
} from 'lucide-react';

export default function EmployeeHomeTab({
  userProfile,
  displayShopName,
  shopInfo,
  fullThaiDate,
  timeStr,
  todayEntry,
  todayShiftInfo,
  isOffDay,
  isCheckedIn,
  isCheckedOut,
  isInRange,
  locationStatus,
  loading,
  myLeaves = [],
  myAdvances = [],
  formatTimeOnly,
  onLogout,
  onClockAction,
  onOpenAttendanceHistory,
  onOpenScheduleModal,
  onOpenLeaveModal,
  onOpenAdvanceModal
}) {
  const requireCamera = Boolean(shopInfo?.require_checkin_photo);
  const pendingLeavesCount = myLeaves.filter((l) => l.status === 'pending').length;
  const pendingAdvancesCount = myAdvances.filter((a) => a.status === 'pending').length;

  // แสดงคำขอล่าสุดเฉพาะรายการที่ยังไม่เกิน 7 วัน (นับจากวันส่งหรือวันที่แอดมินอัปเดตสถานะ)
  const isWithin7Days = (item) => {
    if (!item) return false;
    const refDate = new Date(item.updated_at || item.created_at);
    const diffDays = (new Date() - refDate) / (1000 * 60 * 60 * 24);
    return diffDays <= 7;
  };

  const latestLeave = isWithin7Days(myLeaves[0]) ? myLeaves[0] : null;
  const latestAdvance = isWithin7Days(myAdvances[0]) ? myAdvances[0] : null;

  const renderStatusBadge = (status) => {
    if (status === 'approved') {
      return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">อนุมัติแล้ว</span>;
    }
    if (status === 'rejected') {
      return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">ไม่อนุมัติ</span>;
    }
    return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">รออนุมัติ</span>;
  };

  return (
    <div className="w-full overflow-x-hidden">
      {/* TOP GREEN HEADER */}
      <div className="bg-[#15803d] pt-4 pb-10 px-4 sm:px-6 text-center text-white relative rounded-b-3xl sm:rounded-b-4xl shadow-md w-full">
        <div className="max-w-3xl lg:max-w-4xl mx-auto relative">
          <button
            onClick={onLogout}
            title="ออกจากระบบ"
            className="absolute top-0 right-0 w-8 h-8 sm:w-9 sm:h-9 bg-white/20 hover:bg-white/30 text-white rounded-full flex items-center justify-center backdrop-blur-sm transition active:scale-95 cursor-pointer"
          >
            <LogOut size={16} />
          </button>

          <p className="text-xs sm:text-sm font-medium text-emerald-100 tracking-wide px-8 truncate">
            {fullThaiDate}
          </p>

          <h1 className="text-2xl sm:text-4xl font-black font-mono tracking-wider my-0.5">
            {timeStr}
          </h1>

          <div className="inline-flex items-center space-x-1.5 px-3 py-0.5 bg-white/20 backdrop-blur-md rounded-full text-[11px] sm:text-xs font-medium">
            <span
              className={`w-2 h-2 rounded-full ${
                isOffDay
                  ? 'bg-indigo-300 animate-pulse'
                  : isCheckedOut
                  ? 'bg-red-400'
                  : isCheckedIn
                  ? 'bg-emerald-300 animate-pulse'
                  : 'bg-amber-400 animate-pulse'
              }`}
            />
            <span>
              {isOffDay
                ? 'วันนี้วันหยุดของคุณ'
                : isCheckedOut
                ? 'ออกงานเรียบร้อยแล้ว'
                : isCheckedIn
                ? 'เข้างานแล้ว'
                : 'ยังไม่เข้างาน'}
            </span>
          </div>
        </div>
      </div>

      {/* คอนเทนเนอร์หลักตรงกลาง */}
      <div className="max-w-3xl lg:max-w-4xl mx-auto px-4 sm:px-6 pb-8 space-y-3.5 sm:space-y-4">
        {/* 1. PROFILE CARD OVERLAY */}
        <div className="-mt-7 relative z-10 bg-white rounded-3xl p-3.5 sm:p-4 shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 bg-gray-100 rounded-full border border-emerald-200 overflow-hidden shrink-0 flex items-center justify-center font-bold text-gray-400 text-base">
              {userProfile?.avatar_url ? (
                <img src={userProfile.avatar_url} alt={userProfile.name} className="w-full h-full object-cover" />
              ) : (
                <span>{userProfile?.name ? userProfile.name.charAt(0) : 'U'}</span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h3 className="font-extrabold text-gray-800 text-sm sm:text-base leading-tight truncate">
                {userProfile?.name || 'พนักงาน'}
              </h3>
              <p className="text-[11px] sm:text-xs text-gray-400 truncate">
                ตำแหน่ง: {userProfile?.position || 'พนักงานทั่วไป'}
              </p>

              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center space-x-1 bg-emerald-50 text-[#15803d] text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-md border border-emerald-100 max-w-full">
                  <Store size={11} className="shrink-0" />
                  <span className="truncate">{displayShopName}</span>
                </span>

                <span
                  className={`text-[10px] sm:text-xs font-bold px-2 py-0.5 rounded-md border shrink-0 ${
                    isOffDay
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : 'bg-purple-50 text-purple-700 border-purple-200'
                  }`}
                >
                  {todayShiftInfo.shiftLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-gray-50 px-3 py-2 rounded-2xl border border-gray-100 text-[11px] sm:text-xs font-mono flex sm:flex-col items-center sm:items-stretch justify-around sm:justify-center gap-2 sm:gap-1 text-gray-600 shrink-0">
            <div className="flex items-center space-x-1 text-emerald-700 font-bold">
              <ArrowRight size={12} className="text-emerald-600 shrink-0" />
              <span>{todayShiftInfo.startTime} น.</span>
            </div>
            <div className="flex items-center space-x-1 text-orange-600 font-bold sm:border-t sm:border-gray-200 sm:pt-1">
              <ArrowLeft size={12} className="text-orange-500 shrink-0" />
              <span>{todayShiftInfo.endTime} น.</span>
            </div>
          </div>
        </div>

        {/* 2. กล่องแสดงเวลาเข้างาน - ออกงาน */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 text-xs sm:text-sm">
          <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-emerald-100 shadow-sm flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
              <CheckCircle2 size={17} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] sm:text-xs text-gray-400 font-medium block truncate">เวลาเข้างาน</span>
              <span className="font-bold text-gray-800 font-mono text-xs sm:text-sm block truncate">
                {todayEntry ? formatTimeOnly(todayEntry.clock_in || todayEntry.created_at) : '--:-- น.'}
              </span>
            </div>
          </div>

          <div className="bg-white p-3 sm:p-3.5 rounded-2xl border border-orange-100 shadow-sm flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 bg-orange-100 text-orange-600 rounded-xl flex items-center justify-center shrink-0">
              <Clock size={17} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] sm:text-xs text-gray-400 font-medium block truncate">เวลาออกงาน</span>
              <span className="font-bold text-gray-800 font-mono text-xs sm:text-sm block truncate">
                {todayEntry?.clock_out ? formatTimeOnly(todayEntry.clock_out) : '--:-- น.'}
              </span>
            </div>
          </div>
        </div>

        {/* 3. GPS BANNER */}
        <div
          className={`border rounded-2xl px-3.5 py-2.5 text-center transition-all ${
            isOffDay
              ? 'bg-indigo-50/90 border-indigo-200'
              : isInRange
              ? 'bg-emerald-50/90 border-emerald-200'
              : 'bg-red-50/90 border-red-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
            <MapPin size={14} className={`shrink-0 ${isOffDay ? 'text-indigo-600' : isInRange ? 'text-[#15803d]' : 'text-red-600'}`} />
            <span className="font-bold text-gray-800 truncate max-w-[180px] sm:max-w-none">{displayShopName}</span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                isOffDay
                  ? 'bg-indigo-100 text-indigo-800'
                  : isInRange
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-red-100 text-red-800'
              }`}
            >
              {isOffDay ? 'วันหยุดพักผ่อน' : `ไม่เกิน ${shopInfo?.radius_meters || 100} ม.`}
            </span>
          </div>
          <p
            className={`text-[10px] sm:text-xs font-medium mt-1 ${
              isOffDay
                ? 'text-indigo-600 font-bold'
                : isInRange
                ? 'text-emerald-600'
                : 'text-red-500 animate-pulse'
            }`}
          >
            {isOffDay ? 'วันนี้เป็นวันหยุดของคุณ ไม่ต้องลงเวลาเข้างาน' : locationStatus}
          </p>
        </div>

        {/* 4. ปุ่มวงกลมกดลงเวลางาน */}
        <div className="py-2 sm:py-3 flex justify-center">
          <button
            onClick={onClockAction}
            disabled={loading || isCheckedOut || isOffDay}
            className={`w-36 h-36 sm:w-44 sm:h-44 rounded-full shadow-2xl flex flex-col items-center justify-center text-white transition-all transform active:scale-95 border-4 border-white cursor-pointer ${
              isOffDay
                ? 'bg-indigo-600 shadow-indigo-600/30 cursor-not-allowed'
                : isCheckedOut
                ? 'bg-gray-400 cursor-not-allowed'
                : !isInRange
                ? 'bg-red-500 hover:bg-red-600 shadow-red-500/30'
                : isCheckedIn
                ? 'bg-orange-600 hover:bg-orange-700 shadow-orange-600/30'
                : 'bg-[#15803d] hover:bg-emerald-800 shadow-emerald-700/40'
            }`}
          >
            {isOffDay ? (
              <Coffee size={36} strokeWidth={2.2} className="mb-1 shrink-0" />
            ) : requireCamera && isInRange && !isCheckedOut ? (
              <Camera size={36} strokeWidth={2.2} className="mb-1 shrink-0" />
            ) : (
              <Clock size={36} strokeWidth={2.2} className="mb-1 shrink-0" />
            )}

            <span className="text-sm sm:text-base font-black tracking-wide text-center px-2 leading-snug">
              {loading
                ? 'กำลังบันทึก...'
                : isOffDay
                ? 'วันนี้วันหยุด'
                : isCheckedOut
                ? 'ออกงานแล้ว'
                : !isInRange
                ? 'อยู่นอกระยะร้าน'
                : isCheckedIn
                ? 'กดลงเวลาออกงาน'
                : 'กดลงเวลางาน'}
            </span>

            <span className="text-[10px] sm:text-xs text-emerald-100 font-light mt-0.5 px-2 text-center">
              {isOffDay
                ? 'พักผ่อนให้เต็มที่ครับ'
                : !isInRange
                ? 'ระยะทางเกินกำหนด'
                : requireCamera && !isCheckedOut
                ? 'ถ่ายรูปเซลฟี่ & GPS'
                : 'สแกนพิกัด GPS สำเร็จ'}
            </span>
          </button>
        </div>

        {/* 5. ปุ่มดูประวัติการลงเวลาย้อนหลัง & ตารางกะงาน (เรียงคู่กันบนจอคอมพิวเตอร์) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenAttendanceHistory}
            className="w-full py-3 px-4 bg-white hover:bg-emerald-50/70 text-[#15803d] rounded-2xl border border-emerald-200/80 shadow-xs flex items-center justify-center space-x-2 text-xs sm:text-sm font-bold transition active:scale-[0.99] cursor-pointer"
          >
            <History size={16} className="shrink-0" />
            <span>ดูประวัติการลงเวลาย้อนหลัง</span>
          </button>

          <button
            onClick={onOpenScheduleModal}
            className="w-full bg-white p-3.5 sm:p-4 rounded-2xl shadow-sm border border-purple-200/80 flex items-center justify-between gap-2 text-gray-800 hover:bg-purple-50/50 transition font-bold text-xs sm:text-sm active:scale-[0.99] cursor-pointer"
          >
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-9 h-9 bg-purple-100 text-purple-700 rounded-xl flex items-center justify-center shrink-0">
                <CalendarClock size={18} />
              </div>
              <div className="text-left min-w-0">
                <span className="block font-extrabold text-gray-800 truncate">ตารางกะงาน & ขอโอน/สลับกะ</span>
                <span className="block text-[10px] sm:text-xs text-gray-400 font-normal truncate">
                  เช็กกะรายเดือน และส่งคำขอสลับหรือโอนกะกับเพื่อนร่วมงาน
                </span>
              </div>
            </div>
            <ArrowLeftRight size={16} className="text-purple-600 shrink-0" />
          </button>
        </div>

        {/* ปุ่มยื่นใบลา & ขอเบิกเงิน */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
          <button
            onClick={() => onOpenLeaveModal()}
            className="bg-white p-3.5 sm:p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-col items-center justify-center space-y-1 text-gray-700 hover:bg-emerald-50/50 transition font-bold text-xs sm:text-sm active:scale-95 cursor-pointer relative"
          >
            <div className="flex items-center space-x-1.5">
              <FileText size={18} className="text-[#15803d] shrink-0" />
              <span>ยื่นใบลา</span>
            </div>
            {pendingLeavesCount > 0 && (
              <span className="text-[10px] text-amber-600 font-medium">
                รออนุมัติ {pendingLeavesCount} รายการ
              </span>
            )}
          </button>

          <button
            onClick={() => onOpenAdvanceModal()}
            className="bg-white p-3.5 sm:p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-col items-center justify-center space-y-1 text-gray-700 hover:bg-emerald-50/50 transition font-bold text-xs sm:text-sm active:scale-95 cursor-pointer relative"
          >
            <div className="flex items-center space-x-1.5">
              <Banknote size={18} className="text-[#15803d] shrink-0" />
              <span>ขอเบิกเงิน</span>
            </div>
            {pendingAdvancesCount > 0 && (
              <span className="text-[10px] text-amber-600 font-medium">
                รออนุมัติ {pendingAdvancesCount} รายการ
              </span>
            )}
          </button>
        </div>

        {/* การ์ดแสดงสถานะคำขอล่าสุดของพนักงาน (แสดงเฉพาะรายการภายใน 7 วัน) */}
        {(latestLeave || latestAdvance) && (
          <div className="bg-white rounded-3xl p-4 shadow-sm border border-gray-100 space-y-2.5 pb-3">
            <h4 className="font-extrabold text-gray-800 text-xs sm:text-sm">สถานะคำขอล่าสุดของคุณ</h4>

            {latestLeave && (
              <div
                onClick={() => onOpenLeaveModal((latestLeave.start_date || latestLeave.created_at || '').slice(0, 7))}
                className="p-3 rounded-2xl bg-gray-50 hover:bg-emerald-50/50 border border-gray-100 flex items-center justify-between gap-2 cursor-pointer transition"
              >
                <div className="min-w-0">
                  <p className="font-bold text-gray-800 text-xs truncate">
                    ใบลา: {latestLeave.leave_type} ({latestLeave.start_date}
                    {latestLeave.end_date && latestLeave.end_date !== latestLeave.start_date ? ` ถึง ${latestLeave.end_date}` : ''})
                  </p>
                  {latestLeave.reason && (
                    <p className="text-[11px] text-gray-500 truncate">
                      <span className="font-semibold text-gray-600">เหตุผล:</span> {latestLeave.reason}
                    </p>
                  )}
                </div>
                <div className="shrink-0">{renderStatusBadge(latestLeave.status)}</div>
              </div>
            )}

            {latestAdvance && (
              <div
                onClick={() => onOpenAdvanceModal((latestAdvance.created_at || '').slice(0, 7))}
                className="p-3 rounded-2xl bg-gray-50 hover:bg-emerald-50/50 border border-gray-100 flex items-center justify-between gap-2 cursor-pointer transition"
              >
                <div className="min-w-0">
                  <p className="font-bold text-gray-800 text-xs truncate">
                    เบิกเงินล่วงหน้า: {Number(latestAdvance.amount || 0).toLocaleString()} บาท
                  </p>
                  {latestAdvance.reason && (
                    <p className="text-[11px] text-gray-500 truncate">
                      <span className="font-semibold text-gray-600">เหตุผล:</span> {latestAdvance.reason}
                    </p>
                  )}
                </div>
                <div className="shrink-0">{renderStatusBadge(latestAdvance.status)}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}