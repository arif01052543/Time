import React from 'react';
import {
  CheckCircle2, Clock, UserX, Camera, Edit3, Trash2, Plus
} from 'lucide-react';
import { formatTime, formatThaiDate, getLocalTodayStr } from './attendanceHelpers';

const formatHHmm = (val) => {
  if (typeof val !== 'string' || !val.includes(':')) return '--:--';
  return val.trim().slice(0, 5);
};

const getLocalDateFromIso = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export default function DailyAttendanceTab({
  loading,
  filteredEmployees,
  counts,
  filterStatus,
  setFilterStatus,
  selectedDate,
  isTodaySelected,
  onPreviewPhoto,
  onOpenEdit,
  onOpenCreate,
  onSelectDelete
}) {
  const todayStr = getLocalTodayStr();
  const isPastDate = Boolean(selectedDate && selectedDate < todayStr);
  const isFutureDate = Boolean(selectedDate && selectedDate > todayStr);
  const isToday = isTodaySelected ?? selectedDate === todayStr;

  const absentTabLabel = isPastDate ? 'ขาดงาน' : isFutureDate ? 'รอถึงวัน' : 'ยังไม่เข้า';
  const absentBadgeLabel = isPastDate
    ? 'ขาดงาน'
    : isFutureDate
      ? 'ยังไม่ถึงวัน'
      : isToday
        ? 'ยังไม่ลงเวลา'
        : 'ขาดงาน';

  const filterTabs = [
    {
      key: 'all',
      label: 'ทั้งหมด',
      count: counts?.all ?? 0,
      activeClass: 'bg-emerald-50 text-[#15803d] border border-emerald-200/60'
    },
    {
      key: 'present',
      label: 'ปกติ',
      count: counts?.present ?? 0,
      activeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-300/60'
    },
    {
      key: 'late',
      label: 'สาย',
      count: counts?.late ?? 0,
      activeClass: 'bg-orange-100 text-orange-800 border border-orange-300/60'
    },
    {
      key: 'on_leave',
      label: 'ลา/หยุด',
      count: counts?.onLeave ?? 0,
      activeClass: 'bg-purple-100 text-purple-800 border border-purple-300/60'
    },
    {
      key: 'absent',
      label: absentTabLabel,
      count: counts?.absent ?? 0,
      activeClass: 'bg-gray-200 text-gray-700 border border-gray-300/60'
    }
  ];

  return (
    <>
      {/* Filter Bar 5 หมวด (ซ้อนชื่อ/ตัวเลขบนมือถือเพื่อกันตกขอบ) */}
      <div className="grid grid-cols-5 gap-1 sm:gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm text-center">
        {filterTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterStatus(tab.key)}
            className={`py-2 sm:py-2.5 px-0.5 sm:px-1 rounded-xl text-[10px] sm:text-xs lg:text-sm font-bold leading-tight transition cursor-pointer min-w-0 ${
              filterStatus === tab.key
                ? tab.activeClass
                : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            <span className="block sm:inline truncate">{tab.label}</span>{' '}
            <span className="font-mono text-[10px] sm:text-xs">({tab.count})</span>
          </button>
        ))}
      </div>

      {/* รายชื่อพนักงานและการลงเวลา (1 คอลัมน์บนมือถือ / 2 คอลัมน์บนแท็บเล็ตและจอคอม) */}
      <div className="pt-1">
        {loading ? (
          <div className="text-center py-12 text-xs sm:text-sm text-gray-400">
            กำลังโหลดข้อมูลการลงเวลา...
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
            ไม่พบข้อมูลตามเงื่อนไขที่เลือก
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
            {filteredEmployees.map((emp) => {
              const displayName = emp.name || 'ไม่ระบุชื่อ';
              const checkOutDateStr = getLocalDateFromIso(emp.checkOutTime);
              const isOvernightOut = Boolean(
                checkOutDateStr && selectedDate && checkOutDateStr > selectedDate
              );
              const isMissingCheckOut = Boolean(emp.checkInTime && !emp.checkOutTime);

              return (
                <div
                  key={emp.id}
                  className="bg-white rounded-3xl p-3.5 sm:p-5 shadow-sm border border-gray-100 flex flex-col justify-between gap-3 relative overflow-hidden text-left min-w-0"
                >
                  {/* ส่วนหัวการ์ด: แยกชื่อออกจากป้ายสถานะ ไม่ให้ชื่อถูกบีบ */}
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex items-start space-x-3 min-w-0 flex-1">
                      <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gray-100 text-gray-400 rounded-full flex items-center justify-center font-bold text-sm sm:text-lg border overflow-hidden shrink-0">
                        {emp.avatar_url ? (
                          <img
                            src={emp.avatar_url}
                            alt={displayName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>{displayName.charAt(0)}</span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 text-left">
                        <h3 className="font-bold text-gray-800 text-sm sm:text-base leading-snug break-words">
                          {displayName}
                        </h3>
                        <p className="text-[11px] sm:text-xs text-gray-400 leading-snug mt-0.5 break-words">
                          {emp.position || 'พนักงาน'} •{' '}
                          {emp.isOffToday
                            ? emp.shiftName
                            : `${emp.shiftName} (${formatHHmm(emp.effectiveStart)}–${formatHHmm(emp.effectiveEnd)} น.)`}
                        </p>

                        {/* ป้ายสถานะ + ป้ายมาทำวันหยุด + ป้ายแก้ไขโดยแอดมิน */}
                        {(emp.attendanceStatus !== 'on_leave' ||
                          emp.entry?.edited_by_admin ||
                          (emp.isOffToday && emp.entry)) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {emp.attendanceStatus === 'present' && (
                              <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 font-bold text-[10px] sm:text-xs rounded-lg border border-emerald-200/70 inline-flex items-center space-x-1 whitespace-nowrap">
                                <CheckCircle2 size={12} />
                                <span>ตรงเวลา</span>
                              </span>
                            )}
                            {emp.attendanceStatus === 'late' && (
                              <span className="px-2 py-0.5 bg-orange-50 text-orange-700 font-bold text-[10px] sm:text-xs rounded-lg border border-orange-200/70 inline-flex items-center space-x-1 whitespace-nowrap">
                                <Clock size={12} />
                                <span>สาย {emp.lateMinutes} นาที</span>
                              </span>
                            )}
                            {emp.attendanceStatus === 'absent' && (
                              <span className="px-2 py-0.5 bg-gray-100 text-gray-500 font-bold text-[10px] sm:text-xs rounded-lg border border-gray-200 inline-flex items-center space-x-1 whitespace-nowrap">
                                <UserX size={12} />
                                <span>{absentBadgeLabel}</span>
                              </span>
                            )}
                            {emp.isOffToday && emp.entry && (
                              <span className="px-2 py-0.5 bg-purple-50 text-purple-700 border border-purple-200 rounded-lg text-[10px] font-bold whitespace-nowrap">
                                มาทำวันหยุด
                              </span>
                            )}
                            {emp.entry?.edited_by_admin && (
                              <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-[10px] font-bold whitespace-nowrap">
                                แก้ไขโดยแอดมิน
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* ปุ่มจัดการโดยเจ้าของร้าน */}
                    <div className="flex items-center space-x-1.5 shrink-0">
                      {emp.entry ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenEdit({
                                entry: emp.entry,
                                userId: emp.id,
                                empName: displayName,
                                workDate: selectedDate,
                                defaultStart: emp.effectiveStart
                              })
                            }
                            title="แก้ไขเวลาเข้า-ออกงาน"
                            className="w-8 h-8 bg-gray-100 hover:bg-emerald-100 text-gray-600 hover:text-[#15803d] rounded-xl flex items-center justify-center transition cursor-pointer"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectDelete({
                                id: emp.entry.id,
                                empName: displayName,
                                workDate: selectedDate,
                                checkInTime: emp.checkInTime
                              })
                            }
                            title="ลบรายการลงเวลา"
                            className="w-8 h-8 bg-gray-100 hover:bg-red-100 text-gray-600 hover:text-red-600 rounded-xl flex items-center justify-center transition cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      ) : (
                        emp.attendanceStatus === 'absent' && (
                          <button
                            type="button"
                            onClick={() => onOpenCreate(emp)}
                            title="ลงเวลาให้พนักงานคนนี้"
                            className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold text-[10px] sm:text-xs rounded-xl border border-emerald-200 flex items-center space-x-1 transition cursor-pointer whitespace-nowrap"
                          >
                            <Plus size={12} />
                            <span>ลงเวลา</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* เนื้อหาเวลาเข้า-ออก หรือสถานะลา/วันหยุด */}
                  {emp.attendanceStatus === 'on_leave' ? (
                    <div className="bg-purple-50/70 p-3 rounded-2xl border border-purple-100 text-xs sm:text-sm text-purple-800 flex items-center justify-between gap-2">
                      <span className="font-semibold text-purple-700 shrink-0">
                        สถานะ: {emp.isOffToday ? 'วันหยุด' : 'อนุมัติวันลาแล้ว'}
                      </span>
                      <span className="font-bold text-right break-words">
                        {emp.leaveReason || '-'}
                      </span>
                    </div>
                  ) : (
                    <div className="bg-gray-50 p-3 rounded-2xl border border-gray-100 space-y-2 text-xs sm:text-sm">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col justify-between space-y-1.5 min-w-0">
                          <div>
                            <span className="text-[10px] sm:text-xs text-gray-400 font-medium block">
                              เวลาเข้างาน
                            </span>
                            <span
                              className={`font-bold font-mono ${
                                emp.checkInTime ? 'text-gray-800' : 'text-gray-300'
                              }`}
                            >
                              {emp.checkInTime ? `${formatTime(emp.checkInTime)} น.` : '--:--'}
                            </span>
                          </div>

                          {emp.checkInPhoto && (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewPhoto({
                                  url: emp.checkInPhoto,
                                  title: `รูปเข้างาน • ${displayName}`,
                                  subtitle: `${formatThaiDate(selectedDate)} • เวลา ${formatTime(emp.checkInTime)} น.`
                                })
                              }
                              className="inline-flex items-center space-x-1.5 px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-[#15803d] font-bold rounded-lg text-[10px] sm:text-xs w-fit transition cursor-pointer"
                            >
                              <Camera size={12} />
                              <span>ดูรูปเข้างาน</span>
                            </button>
                          )}
                        </div>

                        <div className="flex flex-col justify-between space-y-1.5 border-l border-gray-200 pl-3 sm:pl-4 min-w-0">
                          <div>
                            <span className="text-[10px] sm:text-xs text-gray-400 font-medium block">
                              เวลาออกงาน
                            </span>
                            {emp.checkOutTime ? (
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-bold font-mono text-gray-800">
                                  {formatTime(emp.checkOutTime)} น.
                                </span>
                                {isOvernightOut && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    +1 วัน
                                  </span>
                                )}
                              </div>
                            ) : isMissingCheckOut ? (
                              <span className="text-[11px] sm:text-xs font-semibold text-amber-600">
                                {isPastDate ? 'ลืมลงเวลาออก' : 'ยังไม่ลงเวลาออก'}
                              </span>
                            ) : (
                              <span className="font-bold font-mono text-gray-300">--:--</span>
                            )}
                          </div>

                          {emp.checkOutPhoto && (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewPhoto({
                                  url: emp.checkOutPhoto,
                                  title: `รูปออกงาน • ${displayName}`,
                                  subtitle: `${formatThaiDate(checkOutDateStr || selectedDate)} • เวลา ${formatTime(emp.checkOutTime)} น.`
                                })
                              }
                              className="inline-flex items-center space-x-1.5 px-2.5 py-1 bg-orange-100 hover:bg-orange-200 text-orange-700 font-bold rounded-lg text-[10px] sm:text-xs w-fit transition cursor-pointer"
                            >
                              <Camera size={12} />
                              <span>ดูรูปออกงาน</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {emp.entry?.admin_note && (
                        <div className="pt-1.5 border-t border-gray-200/70 text-[11px] text-blue-700 font-medium break-words">
                          หมายเหตุแอดมิน: {emp.entry.admin_note}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}