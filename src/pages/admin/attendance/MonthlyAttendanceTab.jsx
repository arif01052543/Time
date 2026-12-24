import React from 'react';
import {
  CheckCircle2, Camera, AlertTriangle, ChevronDown, ArrowUp, Edit3, Trash2
} from 'lucide-react';
import {
  formatTime,
  formatThaiDate,
  groupRecordsByDate,
  getLocalTodayStr
} from './attendanceHelpers';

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

export default function MonthlyAttendanceTab({
  loading,
  filteredRecords,
  visibleRecords,
  remainingCount,
  counts,
  filterStatus,
  setFilterStatus,
  onLoadMore,
  onPreviewPhoto,
  onOpenEdit,
  onSelectDelete
}) {
  const safeFiltered = Array.isArray(filteredRecords) ? filteredRecords : [];
  const safeVisible = Array.isArray(visibleRecords) ? visibleRecords : [];
  const groupedByDate = groupRecordsByDate(safeVisible);
  const todayStr = getLocalTodayStr();

  const filterTabs = [
    {
      key: 'all',
      label: 'ทั้งหมด',
      count: counts?.all ?? 0,
      activeClass: 'bg-emerald-50 text-[#15803d] border border-emerald-200/60'
    },
    {
      key: 'present',
      label: 'ตรงเวลา',
      count: counts?.present ?? 0,
      activeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-300/60'
    },
    {
      key: 'late',
      label: 'มาสาย',
      count: counts?.late ?? 0,
      activeClass: 'bg-orange-100 text-orange-800 border border-orange-300/60'
    }
  ];

  const renderPhotoAndStatus = (rec, displayName, checkOutDateStr, includeEditDelete = false) => (
    <>
      {rec.checkInPhoto && (
        <button
          type="button"
          onClick={() =>
            onPreviewPhoto({
              url: rec.checkInPhoto,
              title: `รูปเข้างาน • ${displayName}`,
              subtitle: `${formatThaiDate(rec.workDate)} • เวลา ${formatTime(rec.checkInTime)} น.`
            })
          }
          title="ดูรูปเข้างาน"
          className="w-7 h-7 sm:w-8 sm:h-8 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] rounded-lg flex items-center justify-center border border-emerald-200/70 cursor-pointer shrink-0"
        >
          <Camera size={13} />
        </button>
      )}

      {rec.checkOutPhoto && (
        <button
          type="button"
          onClick={() =>
            onPreviewPhoto({
              url: rec.checkOutPhoto,
              title: `รูปออกงาน • ${displayName}`,
              subtitle: `${formatThaiDate(checkOutDateStr || rec.workDate)} • เวลา ${formatTime(rec.checkOutTime)} น.`
            })
          }
          title="ดูรูปออกงาน"
          className="w-7 h-7 sm:w-8 sm:h-8 bg-orange-50 hover:bg-orange-100 text-orange-700 rounded-lg flex items-center justify-center border border-orange-200/70 cursor-pointer shrink-0"
        >
          <Camera size={13} />
        </button>
      )}

      {rec.attendanceStatus === 'late' ? (
        <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-orange-50 text-orange-700 font-bold text-[10px] sm:text-xs rounded-lg border border-orange-200 inline-flex items-center space-x-0.5 whitespace-nowrap">
          <AlertTriangle size={11} />
          <span>สาย {rec.lateMinutes}น.</span>
        </span>
      ) : (
        <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 bg-emerald-50 text-emerald-700 font-bold text-[10px] sm:text-xs rounded-lg border border-emerald-200 inline-flex items-center space-x-0.5 whitespace-nowrap">
          <CheckCircle2 size={11} />
          <span>ปกติ</span>
        </span>
      )}

      {includeEditDelete && (
        <>
          <button
            type="button"
            onClick={() =>
              onOpenEdit({
                entry: rec,
                userId: rec.user_id,
                empName: displayName,
                workDate: rec.workDate,
                defaultStart: rec.shiftStart
              })
            }
            title="แก้ไขเวลา"
            className="w-8 h-8 bg-gray-100 hover:bg-emerald-100 text-gray-600 hover:text-[#15803d] rounded-lg flex items-center justify-center cursor-pointer shrink-0"
          >
            <Edit3 size={13} />
          </button>
          <button
            type="button"
            onClick={() =>
              onSelectDelete({
                id: rec.id,
                empName: displayName,
                workDate: rec.workDate,
                checkInTime: rec.checkInTime
              })
            }
            title="ลบรายการ"
            className="w-8 h-8 bg-gray-100 hover:bg-red-100 text-gray-600 hover:text-red-600 rounded-lg flex items-center justify-center cursor-pointer shrink-0"
          >
            <Trash2 size={13} />
          </button>
        </>
      )}
    </>
  );

  return (
    <>
      {/* Filter Bar 3 หมวด (ตัวเลขคำนวณตามพนักงานที่เลือกและคำค้นหาจริง) */}
      <div className="grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm text-center">
        {filterTabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterStatus(tab.key)}
            className={`py-2.5 px-1.5 sm:px-2 rounded-xl text-[11px] sm:text-sm font-bold transition cursor-pointer whitespace-nowrap min-w-0 ${
              filterStatus === tab.key
                ? tab.activeClass
                : 'text-gray-400 hover:text-gray-600'
            }`}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {/* รายการประวัติย้อนหลังทั้งเดือน */}
      <div className="space-y-4 pt-1">
        {loading ? (
          <div className="text-center py-12 text-xs sm:text-sm text-gray-400">
            กำลังโหลดประวัติการลงเวลา...
          </div>
        ) : safeFiltered.length === 0 ? (
          <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
            ไม่พบประวัติการลงเวลาตามเงื่อนไขที่เลือก
          </div>
        ) : (
          <>
            <div className="flex justify-between items-center gap-2 px-1 text-xs text-gray-500 font-medium">
              <span>
                แสดง {safeVisible.length} จาก {safeFiltered.length} รายการ
              </span>
              <span className="shrink-0">เรียงจากล่าสุด</span>
            </div>

            {Object.entries(groupedByDate).map(([dateKey, dayRecords]) => (
              <div key={dateKey} className="space-y-2">
                {/* หัวข้อวันที่คั่นแต่ละวัน */}
                <div className="flex items-center justify-between gap-2 px-2">
                  <span className="text-xs font-extrabold text-emerald-800 bg-emerald-100/80 px-3 py-1 rounded-full">
                    {dateKey === 'unknown' ? 'ไม่ระบุวันที่' : formatThaiDate(dateKey)}
                  </span>
                  <span className="text-xs text-gray-400 font-medium shrink-0">
                    {dayRecords.length} รายการ
                  </span>
                </div>

                {/* กล่องรวมรายการของวันนั้น */}
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm divide-y divide-gray-100 overflow-hidden">
                  {dayRecords.map((rec) => {
                    const displayName = rec.empName || 'ไม่ระบุชื่อ';
                    const checkOutDateStr = getLocalDateFromIso(rec.checkOutTime);
                    const isOvernightOut = Boolean(
                      checkOutDateStr &&
                        rec.workDate &&
                        rec.workDate !== 'unknown' &&
                        checkOutDateStr > rec.workDate
                    );
                    const isPastRecord = Boolean(
                      rec.workDate && rec.workDate !== 'unknown' && rec.workDate < todayStr
                    );
                    const showHours =
                      !rec.isIncomplete &&
                      rec.checkOutTime &&
                      Number.isFinite(Number(rec.hoursWorked));

                    return (
                      <div
                        key={rec.id}
                        className="p-3.5 sm:px-5 hover:bg-gray-50/70 transition text-left"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3 min-w-0">
                          {/* ฝั่งซ้าย: รูปโปรไฟล์ + ชื่อ + กะ + เวลา */}
                          <div className="flex items-start sm:items-center space-x-3 min-w-0 flex-1">
                            <div className="w-10 h-10 bg-gray-100 text-gray-500 rounded-full flex items-center justify-center font-bold text-xs border overflow-hidden shrink-0">
                              {rec.empAvatar ? (
                                <img
                                  src={rec.empAvatar}
                                  alt={displayName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span>{displayName.charAt(0)}</span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1 text-left">
                              {/* ชื่อ + กะ + ป้ายแอดมินแก้ (+ ปุ่มแก้ไข/ลบบนมือถือ) */}
                              <div className="flex items-start justify-between gap-2 min-w-0">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 flex-1">
                                  <h4 className="font-bold text-gray-800 text-xs sm:text-sm leading-snug break-words">
                                    {displayName}
                                  </h4>
                                  <span className="text-[11px] text-gray-400 whitespace-nowrap">
                                    (กะ {formatHHmm(rec.shiftStart)})
                                  </span>
                                  {rec.edited_by_admin && (
                                    <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded text-[9px] font-bold whitespace-nowrap">
                                      แอดมินแก้
                                    </span>
                                  )}
                                </div>

                                {/* ปุ่มแก้ไข/ลบเฉพาะมือถือ */}
                                <div className="flex items-center space-x-1 shrink-0 sm:hidden">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenEdit({
                                        entry: rec,
                                        userId: rec.user_id,
                                        empName: displayName,
                                        workDate: rec.workDate,
                                        defaultStart: rec.shiftStart
                                      })
                                    }
                                    title="แก้ไขเวลา"
                                    className="w-7 h-7 bg-gray-100 hover:bg-emerald-100 text-gray-600 hover:text-[#15803d] rounded-lg flex items-center justify-center cursor-pointer"
                                  >
                                    <Edit3 size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectDelete({
                                        id: rec.id,
                                        empName: displayName,
                                        workDate: rec.workDate,
                                        checkInTime: rec.checkInTime
                                      })
                                    }
                                    title="ลบรายการ"
                                    className="w-7 h-7 bg-gray-100 hover:bg-red-100 text-gray-600 hover:text-red-600 rounded-lg flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              </div>

                              {/* บรรทัดเวลาเข้า-ออก + ชั่วโมงทำงาน (+ รูป/สถานะบนมือถือ) */}
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 mt-1">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-mono">
                                  <span className="font-bold text-gray-700 whitespace-nowrap">
                                    {formatTime(rec.checkInTime)}
                                  </span>
                                  <span className="text-gray-300">–</span>
                                  {rec.checkOutTime ? (
                                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                      <span className="font-bold text-gray-700">
                                        {formatTime(rec.checkOutTime)}
                                      </span>
                                      {isOvernightOut && (
                                        <span className="font-sans text-[9px] font-bold px-1 py-0.25 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                          +1 วัน
                                        </span>
                                      )}
                                    </span>
                                  ) : (
                                    <span className="text-amber-600 font-sans text-[11px] font-semibold whitespace-nowrap">
                                      {isPastRecord ? 'ลืมลงเวลาออก' : 'ยังไม่ลงเวลาออก'}
                                    </span>
                                  )}
                                  {showHours && (
                                    <span className="text-gray-400 font-sans text-[11px] whitespace-nowrap">
                                      • {rec.hoursWorked} ชม.
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center space-x-1.5 shrink-0 sm:hidden">
                                  {renderPhotoAndStatus(rec, displayName, checkOutDateStr, false)}
                                </div>
                              </div>

                              {rec.admin_note && (
                                <p className="text-[11px] text-blue-600 break-words mt-1">
                                  หมายเหตุ: {rec.admin_note}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* ฝั่งขวาเฉพาะแท็บเล็ตและคอม */}
                          <div className="hidden sm:flex items-center space-x-1.5 shrink-0">
                            {renderPhotoAndStatus(rec, displayName, checkOutDateStr, true)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* ปุ่มโหลดเพิ่มเติม */}
            {remainingCount > 0 && (
              <button
                type="button"
                onClick={onLoadMore}
                className="w-full py-3 bg-white hover:bg-emerald-50 text-[#15803d] font-bold text-xs sm:text-sm rounded-2xl border border-emerald-200 shadow-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
              >
                <ChevronDown size={16} />
                <span>ดูเพิ่มเติม (เหลืออีก {remainingCount} รายการ)</span>
              </button>
            )}

            {/* ปุ่มกลับขึ้นด้านบน */}
            {safeVisible.length > 8 && (
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="w-full py-2 text-gray-400 hover:text-gray-600 font-semibold text-xs flex items-center justify-center space-x-1 cursor-pointer"
              >
                <ArrowUp size={13} />
                <span>กลับขึ้นด้านบน</span>
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}