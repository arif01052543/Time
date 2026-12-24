import React, { useState, useEffect, useMemo } from 'react';
import {
  Layers,
  Download,
  SlidersHorizontal,
  Save,
  ChevronDown,
  ChevronUp,
  PanelLeftClose,
  PanelLeftOpen,
  Eye,
  EyeOff,
  X,
  Image as ImageIcon
} from 'lucide-react';
import { supabase, setActiveShopId } from '../../../services/supabaseClient';
import {
  SHIFT_COLOR_PALETTE,
  THAI_WEEKDAYS_SHORT,
  getEffectiveCellData,
  getShiftColorStyle,
  exportScheduleToPng
} from './scheduleHelpers';
import { downloadDataUrl } from '../payroll/payrollHelpers';

const THAI_WEEKDAYS = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];

const normalizeOffDayFull = (val) => {
  if (!val || val === 'ไม่มีวันหยุด' || val === 'ตามตารางกะ') return 'ไม่มีวันหยุด';
  const clean = String(val).trim().replace(/^วัน/, '');
  return THAI_WEEKDAYS.includes(clean) ? `วัน${clean}` : 'ไม่มีวันหยุด';
};

const normalizeOffDayShort = (val) => {
  if (!val || val === 'ไม่มีวันหยุด' || val === 'ตามตารางกะ') return 'ไม่มีวันหยุด';
  const clean = String(val).trim().replace(/^วัน/, '');
  return THAI_WEEKDAYS.includes(clean) ? clean : 'ไม่มีวันหยุด';
};

const normalizeTimeHHmm = (val, fallback) => {
  if (typeof val !== 'string' || !val.includes(':')) return fallback;
  return val.trim().slice(0, 5);
};

const getBranchSettings = (branch) => ({
  flexible: branch?.default_flexible_shift === true,
  start: normalizeTimeHHmm(branch?.default_work_start, '16:00'),
  end: normalizeTimeHHmm(branch?.default_work_end, '00:00'),
  offDayFull: normalizeOffDayFull(branch?.default_off_day)
});

export default function ScheduleSummaryTab({
  selectedBranch,
  summaryMonth,
  setSummaryMonth,
  todayStr,
  loading,
  employees,
  shiftTemplates,
  monthSchedules,
  onOpenBulkModal,
  onOpenEmpModeModal,
  onSelectCell,
  onGoToTemplates,
  onBranchUpdated,
  onReload
}) {
  const [exportingImage, setExportingImage] = useState(false);

  // สถานะยุบ/ขยาย คอลัมน์ "พนักงาน / ตั้งค่ากะ" และ "สรุปวัน" (กดควบคุมที่หัวตารางโดยตรง)
  const [collapseEmpCol, setCollapseEmpCol] = useState(false);
  const [showSummaryCol, setShowSummaryCol] = useState(true);

  // สถานะ Popup ตัวอย่างรูปตารางกะก่อนดาวน์โหลด
  const [previewScheduleImage, setPreviewScheduleImage] = useState(null);

  // ค่าที่บันทึกไว้จริงในฐานข้อมูล (ใช้แสดงหัวการ์ดและเป็น fallback ในตารางกะ)
  const [savedSettings, setSavedSettings] = useState(() => getBranchSettings(selectedBranch));

  // ตั้งค่ารูปแบบกะทั้งร้าน (พับเก็บไว้เป็นค่าเริ่มต้น กดปุ่ม "ตั้งค่า" เมื่อต้องการแก้ไข)
  const [showShopModeBox, setShowShopModeBox] = useState(false);
  const [shopDefaultFlexible, setShopDefaultFlexible] = useState(savedSettings.flexible);
  const [shopDefaultStart, setShopDefaultStart] = useState(savedSettings.start);
  const [shopDefaultEnd, setShopDefaultEnd] = useState(savedSettings.end);
  const [shopDefaultOffDay, setShopDefaultOffDay] = useState(savedSettings.offDayFull);
  const [savingShopMode, setSavingShopMode] = useState(false);

  useEffect(() => {
    const next = getBranchSettings(selectedBranch);
    setSavedSettings(next);
    setShopDefaultFlexible(next.flexible);
    setShopDefaultStart(next.start);
    setShopDefaultEnd(next.end);
    setShopDefaultOffDay(next.offDayFull);
  }, [
    selectedBranch?.id,
    selectedBranch?.default_flexible_shift,
    selectedBranch?.default_work_start,
    selectedBranch?.default_work_end,
    selectedBranch?.default_off_day
  ]);

  // กันกรณีค่า summaryMonth ว่างหรือรูปแบบผิด
  const validSummaryMonth =
    typeof summaryMonth === 'string' && /^\d{4}-\d{2}$/.test(summaryMonth)
      ? summaryMonth
      : (todayStr || new Date().toISOString().slice(0, 10)).slice(0, 7);

  const handleApplyShopWideShiftMode = async (e) => {
    e.preventDefault();
    if (!selectedBranch?.id || savingShopMode) return;

    const cleanStart = normalizeTimeHHmm(shopDefaultStart, '16:00');
    const cleanEnd = normalizeTimeHHmm(shopDefaultEnd, '00:00');
    const fullOffDay = normalizeOffDayFull(shopDefaultOffDay);
    const shortOffDay = normalizeOffDayShort(shopDefaultOffDay);

    // แจ้งยืนยันก่อนหากมีตารางกะรายวันในเดือนนี้แล้วจะถูกล้างทิ้ง
    const scheduleCountInMonth = (monthSchedules || []).length;
    if (!shopDefaultFlexible && scheduleCountInMonth > 0) {
      const confirmed = window.confirm(
        `พบตารางกะรายวันในเดือน ${validSummaryMonth} จำนวน ${scheduleCountInMonth} รายการ\nการบันทึกเป็น "กะคงที่ทั้งร้าน (${cleanStart}-${cleanEnd} | หยุด: ${fullOffDay})" จะปรับพนักงานทุกคนเป็นกะคงที่และล้างตารางกะเดือนนี้ทิ้ง ต้องการดำเนินการต่อหรือไม่?`
      );
      if (!confirmed) return;
    }

    setSavingShopMode(true);
    setActiveShopId(selectedBranch.id);
    try {
      const shopPayload = {
        default_flexible_shift: shopDefaultFlexible,
        default_work_start: cleanStart,
        default_work_end: cleanEnd,
        default_off_day: fullOffDay
      };

      const { error: shopErr } = await supabase
        .from('shops')
        .update(shopPayload)
        .eq('id', selectedBranch.id);
      if (shopErr) throw shopErr;

      // อัปเดตค่าจริงฝั่งหน้าเว็บทันทีที่ตาราง shops บันทึกสำเร็จ
      setSavedSettings({
        flexible: shopDefaultFlexible,
        start: cleanStart,
        end: cleanEnd,
        offDayFull: fullOffDay
      });
      setShopDefaultStart(cleanStart);
      setShopDefaultEnd(cleanEnd);
      setShopDefaultOffDay(fullOffDay);

      if (onBranchUpdated) {
        onBranchUpdated({ ...selectedBranch, ...shopPayload });
      }

      // users.off_day เก็บแบบไม่มีคำว่า "วัน" ให้ตรงกับหน้า Settings และข้อความ "หยุดทุกวัน..."
      const empUpdatePayload = shopDefaultFlexible
        ? { is_flexible_shift: true, off_day: 'ตามตารางกะ' }
        : {
            is_flexible_shift: false,
            work_start: cleanStart,
            work_end: cleanEnd,
            off_day: shortOffDay
          };

      const { error: empErr } = await supabase
        .from('users')
        .update(empUpdatePayload)
        .eq('shop_id', selectedBranch.id)
        .eq('role', 'employee');

      if (empErr) {
        alert(
          'บันทึกค่าตั้งต้นของร้านสำเร็จแล้ว แต่อัปเดตกะพนักงานทุกคนไม่สำเร็จ: ' +
            empErr.message
        );
        onReload();
        return;
      }

      if (!shopDefaultFlexible) {
        const [y, m] = validSummaryMonth.split('-').map(Number);
        const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
        const { error: delErr } = await supabase
          .from('employee_schedules')
          .delete()
          .eq('shop_id', selectedBranch.id)
          .gte('work_date', `${validSummaryMonth}-01`)
          .lte('work_date', `${validSummaryMonth}-${lastDay}`);

        if (delErr) {
          alert(
            `บันทึกตั้งค่าร้านและพนักงานสำเร็จแล้ว แต่ล้างตารางกะเดือน ${validSummaryMonth} ไม่สำเร็จ: ${delErr.message}`
          );
          setShowShopModeBox(false);
          onReload();
          return;
        }
      }

      setShowShopModeBox(false);
      alert(
        shopDefaultFlexible
          ? 'ตั้งค่าทั้งร้านเป็น "กะไม่คงที่ (จัดตารางกะ)" เรียบร้อยแล้ว!'
          : `ตั้งค่าทั้งร้านเป็น "กะคงที่ตลอด (${cleanStart}-${cleanEnd} | หยุด: ${fullOffDay})" เรียบร้อยแล้ว!`
      );
      onReload();
    } catch (err) {
      alert('บันทึกไม่สำเร็จ: ' + err.message);
    } finally {
      setSavingShopMode(false);
    }
  };

  const [sumYear, sumMonthNum] = validSummaryMonth.split('-').map(Number);
  const daysInSummaryMonth = new Date(sumYear, sumMonthNum, 0).getDate();
  const monthDaysArray = useMemo(
    () => Array.from({ length: daysInSummaryMonth }, (_, i) => i + 1),
    [daysInSummaryMonth]
  );

  // จัดกลุ่มข้อมูลกะล่วงหน้าเป็น Map (employee_id -> work_date -> row) ลดการวนลูปซ้ำเวลาเรนเดอร์
  const scheduleMapByEmp = useMemo(() => {
    const map = {};
    (monthSchedules || []).forEach((r) => {
      if (!r?.employee_id || !r?.work_date) return;
      if (!map[r.employee_id]) map[r.employee_id] = {};
      map[r.employee_id][r.work_date] = r;
    });
    return map;
  }, [monthSchedules]);

  // เปิด Popup แสดงตัวอย่างรูปตารางกะก่อนโหลด
  const handleOpenSchedulePreview = async () => {
    if (employees.length === 0) {
      alert('ยังไม่มีข้อมูลพนักงานในตาราง');
      return;
    }
    setExportingImage(true);
    try {
      const result = await exportScheduleToPng({
        summaryMonth: validSummaryMonth,
        shopName: selectedBranch?.shop_name,
        employees,
        monthSchedules,
        shiftTemplates,
        returnDataUrl: true,
        defaultWorkStart: savedSettings.start,
        defaultWorkEnd: savedSettings.end
      });
      if (result && result.dataUrl) {
        setPreviewScheduleImage(result);
      }
    } catch (err) {
      alert('ไม่สามารถสร้างรูปภาพตารางกะได้: ' + err.message);
    } finally {
      setExportingImage(false);
    }
  };

  const handleConfirmDownloadImage = async () => {
    if (!previewScheduleImage?.dataUrl) return;
    await downloadDataUrl(
      previewScheduleImage.dataUrl,
      previewScheduleImage.fileName || `ตารางกะ_${validSummaryMonth}.png`
    );
  };

  return (
    <div className="space-y-4 w-full min-w-0 text-left">
      {/* 1. กล่องตั้งค่ารูปแบบกะทั้งร้าน (คงที่ / ไม่คงที่) */}
      <div className="bg-white rounded-3xl border border-purple-100 shadow-sm overflow-hidden w-full box-border">
        <div
          onClick={() => setShowShopModeBox(!showShopModeBox)}
          className="px-4 py-3.5 sm:px-5 bg-purple-50/70 flex items-center justify-between gap-3 cursor-pointer select-none"
        >
          <div className="flex items-center space-x-2.5 min-w-0 text-left">
            <div className="w-8 h-8 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0">
              <SlidersHorizontal size={16} />
            </div>
            <div className="min-w-0 text-left">
              <h3 className="font-extrabold text-gray-800 text-xs sm:text-sm truncate">
                ตั้งค่ารูปแบบกะทั้งร้าน (คงที่ / ไม่คงที่)
              </h3>
              <p className="text-[11px] text-purple-800 font-medium truncate">
                {savedSettings.flexible
                  ? 'สถานะปัจจุบัน: เปิดกะไม่คงที่ (จัดตามตารางกะ)'
                  : `สถานะปัจจุบัน: กะคงที่ (${savedSettings.start}-${savedSettings.end} | หยุด: ${savedSettings.offDayFull})`}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="text-xs font-bold text-purple-700 flex items-center space-x-1 shrink-0"
          >
            <span>{showShopModeBox ? 'ย่อ' : 'ตั้งค่า'}</span>
            {showShopModeBox ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {showShopModeBox && (
          <form onSubmit={handleApplyShopWideShiftMode} className="p-4 sm:p-5 border-t border-purple-100 space-y-3.5 text-left">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 text-left">
                <p className="font-bold text-gray-800 text-xs sm:text-sm">
                  เปิดโหมดกะไม่คงที่ทั้งร้าน ({selectedBranch?.shop_name || 'สาขานี้'})
                </p>
                <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 leading-relaxed">
                  {shopDefaultFlexible
                    ? 'เปิดอยู่: ทั้งร้านใช้ระบบกะไม่คงที่ (จัดตารางกะตามที่เลือก)'
                    : 'ปิดอยู่: ทั้งร้านใช้กะคงที่ตลอด (เข้า-ออกงาน และวันหยุด)'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShopDefaultFlexible(!shopDefaultFlexible)}
                className={`w-14 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
                  shopDefaultFlexible ? 'bg-purple-600' : 'bg-gray-300'
                }`}
              >
                <div
                  className={`w-6 h-6 bg-white rounded-full shadow-md transform transition-transform ${
                    shopDefaultFlexible ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {!shopDefaultFlexible && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t text-xs sm:text-sm">
                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1">เวลาเข้างาน (คงที่ตลอด)</label>
                  <input
                    type="time"
                    value={shopDefaultStart}
                    onChange={(e) => setShopDefaultStart(e.target.value)}
                    className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 font-mono font-bold text-center box-border appearance-none"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1">เวลาออกงาน (คงที่ตลอด)</label>
                  <input
                    type="time"
                    value={shopDefaultEnd}
                    onChange={(e) => setShopDefaultEnd(e.target.value)}
                    className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 font-mono font-bold text-center box-border appearance-none"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1">วันหยุดประจำสัปดาห์ (คงที่)</label>
                  <select
                    value={shopDefaultOffDay}
                    onChange={(e) => setShopDefaultOffDay(e.target.value)}
                    className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 font-bold box-border cursor-pointer"
                  >
                    <option value="ไม่มีวันหยุด">ไม่มีวันหยุด</option>
                    {THAI_WEEKDAYS.map((day) => (
                      <option key={day} value={`วัน${day}`}>วัน{day}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={savingShopMode}
              className="w-full py-3 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 shadow-sm transition cursor-pointer disabled:cursor-not-allowed"
            >
              <Save size={15} />
              <span>{savingShopMode ? 'กำลังบันทึก...' : 'ใช้การตั้งค่านี้กับพนักงานทุกคนในร้าน'}</span>
            </button>
          </form>
        )}
      </div>

      {/* 2. แถบเครื่องมือตารางจัดกะและสรุปกะรายเดือน */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-gray-100 shadow-sm space-y-3 w-full box-border text-left">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="min-w-0 flex-1 text-left">
            <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">
              ตารางจัดกะและสรุปกะรายเดือน
            </h3>
            <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 leading-relaxed">
              จิ้มปุ่ม <strong>ตั้งค่ากะ</strong> ใต้ชื่อพนักงานเพื่อปรับคงที่/ไม่คงที่แยกรายคน
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
            <input
              type="month"
              value={validSummaryMonth}
              onChange={(e) => {
                if (e.target.value) setSummaryMonth(e.target.value);
              }}
              className="w-full sm:w-44 max-w-full font-bold text-xs sm:text-sm text-gray-800 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 focus:outline-none focus:border-emerald-600 box-border appearance-none"
            />

            <button
              type="button"
              onClick={() => onOpenBulkModal()}
              className="flex-1 sm:flex-initial px-3.5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 shadow-sm transition cursor-pointer shrink-0"
            >
              <Layers size={15} />
              <span>จัดกะแบบรวดเดียว</span>
            </button>

            <button
              type="button"
              onClick={handleOpenSchedulePreview}
              disabled={exportingImage || loading}
              className="flex-1 sm:flex-initial px-3.5 py-2.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 shadow-sm transition cursor-pointer shrink-0 disabled:cursor-not-allowed"
            >
              <Eye size={15} />
              <span>{exportingImage ? 'กำลังสร้างรูป...' : 'โหลดรูปตารางกะ'}</span>
            </button>
          </div>
        </div>

        {/* แถบสีบอกประเภทของแต่ละกะ */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-gray-100 text-[11px] sm:text-xs">
          <span className="text-gray-400 font-bold mr-1">สีกะ:</span>
          {shiftTemplates.map((st, idx) => {
            const pal = SHIFT_COLOR_PALETTE[idx % SHIFT_COLOR_PALETTE.length];
            const sTime = normalizeTimeHHmm(st.start_time, '');
            const eTime = normalizeTimeHHmm(st.end_time, '');
            const timeText = sTime && eTime ? ` (${sTime}-${eTime})` : '';
            return (
              <span
                key={st.id}
                className={`inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full font-bold border ${pal.bgClass} ${pal.textClass} ${pal.borderClass}`}
              >
                <span className={`w-2 h-2 rounded-full ${pal.dotClass}`} />
                <span>{st.shift_name}{timeText}</span>
              </span>
            );
          })}
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full font-bold border bg-slate-100 text-slate-700 border-slate-300">
            <span className="w-2 h-2 rounded-full bg-slate-500" />
            <span>กะคงที่ประจำ</span>
          </span>
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full font-bold border bg-red-100 text-red-700 border-red-300">
            <span className="w-2 h-2 rounded-full bg-red-500" />
            <span>วันหยุด</span>
          </span>
        </div>
      </div>

      {shiftTemplates.length === 0 && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs sm:text-sm text-amber-800 flex flex-wrap items-center justify-between gap-2">
          <span>ยังไม่มีแม่แบบกะ (เช่น กะเช้า, กะบ่าย) กดสร้างแม่แบบกะก่อนเพื่อเริ่มจัดตาราง</span>
          <button
            type="button"
            onClick={onGoToTemplates}
            className="px-3.5 py-1.5 bg-amber-600 text-white font-bold rounded-xl shrink-0 cursor-pointer"
          >
            + สร้างแม่แบบกะ
          </button>
        </div>
      )}

      {/* 3. ตารางกะรายเดือน (ควบคุมย่อ/ขยายคอลัมน์พนักงานและสรุปวันที่หัวตารางโดยตรง) */}
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden w-full max-w-full">
        <div className="w-full overflow-x-auto">
          <table className="w-max table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-gray-100 text-gray-700 border-b">
                {/* คอลัมน์พนักงาน / ตั้งค่ากะ (กดย่อ/ขยายที่หัวตารางได้เลย) */}
                <th
                  className={`font-extrabold sticky left-0 bg-gray-100 z-20 border-r shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] transition-all ${
                    collapseEmpCol
                      ? 'w-11 min-w-11 max-w-11 p-1 text-center'
                      : 'w-32 min-w-32 max-w-32 sm:w-44 sm:min-w-44 sm:max-w-44 p-2 sm:p-3 text-left'
                  }`}
                >
                  {collapseEmpCol ? (
                    <div className="flex flex-col items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCollapseEmpCol(false)}
                        title="เปิดคอลัมน์พนักงาน"
                        className="w-7 h-7 rounded-lg bg-white border border-gray-300 flex items-center justify-center text-gray-700 hover:bg-gray-50 cursor-pointer"
                      >
                        <PanelLeftOpen size={14} />
                      </button>
                      {!showSummaryCol && (
                        <button
                          type="button"
                          onClick={() => setShowSummaryCol(true)}
                          title="เปิดคอลัมน์สรุปวัน"
                          className="w-7 h-6 rounded-md bg-emerald-100 text-emerald-800 flex items-center justify-center hover:bg-emerald-200 cursor-pointer"
                        >
                          <Eye size={12} />
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate">พนักงาน</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {!showSummaryCol && (
                          <button
                            type="button"
                            onClick={() => setShowSummaryCol(true)}
                            title="เปิดคอลัมน์สรุปวัน"
                            className="px-1.5 py-0.5 rounded-md bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-[10px] font-bold flex items-center space-x-0.5 cursor-pointer"
                          >
                            <Eye size={11} />
                            <span>สรุป</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCollapseEmpCol(true)}
                          title="ย่อคอลัมน์พนักงาน"
                          className="p-1 rounded-md hover:bg-gray-200 text-gray-600 cursor-pointer"
                        >
                          <PanelLeftClose size={14} />
                        </button>
                      </div>
                    </div>
                  )}
                </th>

                {/* คอลัมน์สรุปวัน (กดซ่อนที่หัวตารางได้เลย) */}
                {showSummaryCol && (
                  <th className="w-20 min-w-20 max-w-20 sm:w-24 sm:min-w-24 sm:max-w-24 p-2 font-extrabold text-center border-r bg-emerald-50/90 text-emerald-800">
                    <div className="flex items-center justify-center space-x-1">
                      <span>สรุปวัน</span>
                      <button
                        type="button"
                        onClick={() => setShowSummaryCol(false)}
                        title="ซ่อนคอลัมน์สรุปวัน"
                        className="p-0.5 rounded hover:bg-emerald-200/70 text-emerald-700 cursor-pointer"
                      >
                        <EyeOff size={12} />
                      </button>
                    </div>
                  </th>
                )}

                {/* คอลัมน์วันที่ 1 - สิ้นเดือน (ขนาดช่องสี่เหลี่ยมเท่ากันเป๊ะทุกวัน w-20) */}
                {monthDaysArray.map((day) => {
                  const dStr = `${validSummaryMonth}-${String(day).padStart(2, '0')}`;
                  const isToday = dStr === todayStr;
                  const dayOfWeek = new Date(sumYear, sumMonthNum - 1, day).getDay();
                  return (
                    <th
                      key={day}
                      className={`w-20 min-w-20 max-w-20 sm:w-24 sm:min-w-24 sm:max-w-24 p-1.5 sm:p-2 font-bold text-center border-r ${
                        day === 15 ? 'border-r-2 border-r-purple-400' : ''
                      } ${isToday ? 'bg-amber-100 text-amber-900' : ''}`}
                    >
                      <div className="text-xs sm:text-sm leading-tight">{day}</div>
                      <div className={`text-[10px] font-normal ${dayOfWeek === 0 ? 'text-red-500' : 'text-gray-400'}`}>
                        {isToday ? 'วันนี้' : THAI_WEEKDAYS_SHORT[dayOfWeek]}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={daysInSummaryMonth + 1 + (showSummaryCol ? 1 : 0)}
                    className="p-8 text-center text-gray-400"
                  >
                    กำลังโหลดตารางกะ...
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td
                    colSpan={daysInSummaryMonth + 1 + (showSummaryCol ? 1 : 0)}
                    className="p-8 text-center text-gray-400"
                  >
                    ยังไม่มีพนักงานในสาขานี้
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const rowByDate = scheduleMapByEmp[emp.id] || {};

                  let offCount = 0;
                  let workCount = 0;

                  monthDaysArray.forEach((day) => {
                    const dStr = `${validSummaryMonth}-${String(day).padStart(2, '0')}`;
                    const cell = getEffectiveCellData(emp, dStr, rowByDate[dStr], savedSettings.start);
                    if (cell.status === 'off') offCount++;
                    else if (cell.status === 'work' || cell.status === 'fixed_work') workCount++;
                  });

                  const empOffDayShort =
                    emp.off_day && emp.off_day !== 'ไม่มีวันหยุด' && emp.off_day !== 'ตามตารางกะ'
                      ? String(emp.off_day).trim().replace(/^วัน/, '')
                      : '';

                  return (
                    <tr key={emp.id} className="border-b hover:bg-gray-50/70">
                      {/* ช่องชื่อพนักงาน (ปรับตามสถานะยุบ/ขยาย) */}
                      <td
                        className={`font-bold text-gray-800 sticky left-0 bg-white z-10 border-r shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] align-middle ${
                          collapseEmpCol
                            ? 'w-11 min-w-11 max-w-11 p-1 text-center'
                            : 'w-32 min-w-32 max-w-32 sm:w-44 sm:min-w-44 sm:max-w-44 p-2 sm:p-3 text-left'
                        }`}
                      >
                        {collapseEmpCol ? (
                          <button
                            type="button"
                            onClick={() => onOpenEmpModeModal(emp)}
                            title={`${emp.name || '-'} (แตะเพื่อตั้งค่ากะ)`}
                            className={`w-8 h-12 mx-auto rounded-xl border text-[10px] font-extrabold flex flex-col items-center justify-center leading-tight cursor-pointer ${
                              emp.is_flexible_shift
                                ? 'bg-purple-50 text-purple-700 border-purple-200'
                                : 'bg-slate-100 text-slate-700 border-slate-300'
                            }`}
                          >
                            <span>{String(emp.name || '-').slice(0, 3)}</span>
                          </button>
                        ) : (
                          <>
                            <div className="text-xs sm:text-sm leading-snug break-words">
                              {emp.name || '-'}
                            </div>

                            <button
                              type="button"
                              onClick={() => onOpenEmpModeModal(emp)}
                              title="คลิกเพื่อตั้งค่ากะคงที่/ไม่คงที่ของคนนี้"
                              className={`mt-1 px-2 py-0.5 rounded-lg border text-[9px] sm:text-[10px] font-bold inline-flex items-center space-x-1 transition cursor-pointer ${
                                emp.is_flexible_shift
                                  ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100'
                                  : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                              }`}
                            >
                              <span>
                                {emp.is_flexible_shift
                                  ? '⚙ กะไม่คงที่'
                                  : `⚙ คงที่ ${normalizeTimeHHmm(emp.work_start, savedSettings.start)}-${normalizeTimeHHmm(emp.work_end, savedSettings.end)}`}
                              </span>
                            </button>

                            {!emp.is_flexible_shift && empOffDayShort && (
                              <span className="text-[9px] text-red-500 font-semibold block mt-0.5">
                                หยุดทุกวัน{empOffDayShort}
                              </span>
                            )}
                          </>
                        )}
                      </td>

                      {/* ช่องสรุปวัน */}
                      {showSummaryCol && (
                        <td className="w-20 min-w-20 max-w-20 sm:w-24 sm:min-w-24 sm:max-w-24 p-1.5 sm:p-2 text-center border-r bg-emerald-50/30 text-[10px] sm:text-[11px] whitespace-nowrap align-middle">
                          <div className="text-emerald-700 font-bold">งาน {workCount} วัน</div>
                          <div className="text-red-600 font-bold mt-0.5">หยุด {offCount} วัน</div>
                        </td>
                      )}

                      {/* ช่องใส่กะสี่เหลี่ยมขนาดใหญ่เท่ากันทุกช่อง */}
                      {monthDaysArray.map((day) => {
                        const dStr = `${validSummaryMonth}-${String(day).padStart(2, '0')}`;
                        const item = rowByDate[dStr];
                        const cell = getEffectiveCellData(emp, dStr, item, savedSettings.start);
                        const shiftColor = cell.status === 'work' ? getShiftColorStyle(item, shiftTemplates) : null;

                        let cellClasses = 'bg-gray-50/70 text-gray-400 hover:bg-gray-100';
                        if (cell.status === 'off') {
                          cellClasses = 'bg-red-100 text-red-700 font-bold';
                        } else if (cell.status === 'work' && shiftColor) {
                          cellClasses = `${shiftColor.bgClass} ${shiftColor.textClass} font-bold`;
                        } else if (cell.status === 'fixed_work') {
                          cellClasses = 'bg-slate-50 text-slate-700 font-semibold hover:bg-slate-100';
                        }

                        return (
                          <td
                            key={day}
                            onClick={() => onSelectCell({ emp, dateStr: dStr, currentItem: item })}
                            title={`${emp.name || '-'} (${dStr}): ${cell.label} ${cell.subLabel || ''}`}
                            className={`w-20 min-w-20 max-w-20 sm:w-24 sm:min-w-24 sm:max-w-24 h-16 sm:h-20 p-1 text-center border-r cursor-pointer transition hover:ring-2 hover:ring-inset hover:ring-gray-700 align-middle ${
                              day === 15 ? 'border-r-2 border-r-purple-400' : ''
                            } ${cellClasses}`}
                          >
                            <div className="w-full h-full flex flex-col items-center justify-center overflow-hidden">
                              <div
                                className={`leading-tight whitespace-normal break-words w-full px-0.5 ${
                                  cell.label === '+'
                                    ? 'text-base font-normal text-gray-400'
                                    : cell.label.length > 12
                                    ? 'text-[9px] sm:text-[10px]'
                                    : 'text-[10px] sm:text-[11px]'
                                }`}
                              >
                                {cell.label}
                              </div>
                              {cell.subLabel && (
                                <div
                                  className={`text-[9px] sm:text-[10px] font-mono mt-0.5 leading-none ${
                                    cell.status === 'off'
                                      ? 'text-red-500 font-sans'
                                      : cell.status === 'work' && shiftColor
                                      ? shiftColor.subTextClass
                                      : 'text-slate-500'
                                  }`}
                                >
                                  {cell.subLabel}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Popup แสดงตัวอย่างรูปตารางกะก่อนดาวน์โหลด (รองรับ iPhone iOS & Android 100%) */}
      {previewScheduleImage && (
        <div
          onClick={() => setPreviewScheduleImage(null)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex justify-center items-center p-3 sm:p-5 z-50 animate-in fade-in duration-200 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-4xl rounded-3xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden text-left my-auto"
          >
            {/* Header Popup */}
            <div className="p-3.5 sm:p-4 px-4 sm:px-5 border-b flex items-center justify-between gap-2 bg-white shrink-0">
              <div className="flex items-center space-x-2.5 min-w-0 text-left">
                <div className="w-8 h-8 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <ImageIcon size={17} />
                </div>
                <div className="min-w-0 text-left">
                  <h3 className="font-bold text-gray-800 text-sm sm:text-base truncate">
                    ตัวอย่างรูปตารางกะประจำเดือน
                  </h3>
                  <p className="text-[11px] text-emerald-700 font-semibold truncate">
                    ร้าน: {selectedBranch?.shop_name || 'สาขาหลัก'} | เดือน {validSummaryMonth}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPreviewScheduleImage(null)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* พื้นที่แสดงรูปตัวอย่าง */}
            <div className="p-3 sm:p-5 bg-slate-100 overflow-y-auto flex-1 flex flex-col items-center justify-center min-h-0">
              <div className="w-full rounded-2xl overflow-hidden shadow-lg border border-gray-200 bg-white">
                <img
                  src={previewScheduleImage.dataUrl}
                  alt="ตัวอย่างตารางกะรายเดือน"
                  className="w-full h-auto max-h-[60dvh] object-contain block mx-auto"
                />
              </div>
              <p className="text-[11px] text-gray-500 mt-2.5 text-center shrink-0">
                ตรวจสอบความถูกต้องของตารางกะทั้งเดือนก่อนกดบันทึกรูปภาพ
              </p>
            </div>

            {/* Footer ปุ่มปิด และ ปุ่มบันทึกรูป */}
            <div className="p-3.5 sm:p-4 bg-white border-t flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewScheduleImage(null)}
                className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl text-xs sm:text-sm transition cursor-pointer"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={handleConfirmDownloadImage}
                className="flex-[2] py-3 px-4 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-md transition active:scale-95 cursor-pointer"
              >
                <Download size={17} />
                <span>บันทึกรูปตารางกะ</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}