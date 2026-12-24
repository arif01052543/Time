import React, { useState, useEffect, useRef } from 'react';
import { X, Layers, ArrowLeftRight, Check, Calendar } from 'lucide-react';
import { supabase, setActiveShopId } from '../../../services/supabaseClient';
import {
  SHIFT_COLOR_PALETTE,
  THAI_WEEKDAYS_SHORT,
  getEffectiveCellData,
  getShiftColorStyle,
  executeShiftTransferOrSwap
} from './scheduleHelpers';

const WEEKDAYS_MON_FIRST = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];

// users.off_day เก็บแบบไม่มีคำว่า "วัน" นำหน้า (เช่น "อังคาร" หรือ "ไม่มีวันหยุด")
const normalizeOffDayShort = (val) => {
  if (!val || val === 'ไม่มีวันหยุด' || val === 'ตามตารางกะ') return 'ไม่มีวันหยุด';
  const clean = String(val).trim().replace(/^วัน/, '');
  return WEEKDAYS_MON_FIRST.includes(clean) ? clean : 'ไม่มีวันหยุด';
};

const normalizeTimeHHmm = (val, fallback) => {
  if (typeof val !== 'string' || !val.includes(':')) return fallback;
  return val.trim().slice(0, 5);
};

export default function ScheduleModals({
  selectedBranch,
  summaryMonth,
  setSummaryMonth,
  todayStr,
  employees,
  shiftTemplates,
  monthSchedules = [],
  editingEmpMode,
  setEditingEmpMode,
  editingCell,
  setEditingCell,
  showBulkModal,
  setShowBulkModal,
  bulkInitialEmpId,
  showAdminSwapModal,
  setShowAdminSwapModal,
  onReload
}) {
  // ค่าตั้งต้นจากหน้า Settings ของสาขานี้
  const branchDefaultStart = normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00');
  const branchDefaultEnd = normalizeTimeHHmm(selectedBranch?.default_work_end, '00:00');
  const branchDefaultOffDayShort = normalizeOffDayShort(selectedBranch?.default_off_day);

  // 1. State สำหรับตั้งค่ากะคงที่/ไม่คงที่ รายคน
  const [empModeForm, setEmpModeForm] = useState({
    is_flexible_shift: false,
    work_start: branchDefaultStart,
    work_end: branchDefaultEnd,
    off_day: branchDefaultOffDayShort
  });
  const [savingEmpMode, setSavingEmpMode] = useState(false);
  const prevEditingEmpIdRef = useRef(null);

  useEffect(() => {
    if (!editingEmpMode) {
      prevEditingEmpIdRef.current = null;
      return;
    }
    if (prevEditingEmpIdRef.current === editingEmpMode.id) return;
    prevEditingEmpIdRef.current = editingEmpMode.id;

    const hasSavedOffDay =
      editingEmpMode.off_day && editingEmpMode.off_day !== 'ตามตารางกะ';

    setEmpModeForm({
      is_flexible_shift: Boolean(editingEmpMode.is_flexible_shift),
      work_start: normalizeTimeHHmm(editingEmpMode.work_start, branchDefaultStart),
      work_end: normalizeTimeHHmm(editingEmpMode.work_end, branchDefaultEnd),
      off_day: hasSavedOffDay
        ? normalizeOffDayShort(editingEmpMode.off_day)
        : branchDefaultOffDayShort
    });
  }, [editingEmpMode, branchDefaultStart, branchDefaultEnd, branchDefaultOffDayShort]);

  const handleSaveEmpMode = async (e) => {
    e.preventDefault();
    if (!editingEmpMode || !selectedBranch?.id) return;

    const cleanStart = normalizeTimeHHmm(empModeForm.work_start, branchDefaultStart);
    const cleanEnd = normalizeTimeHHmm(empModeForm.work_end, branchDefaultEnd);
    const shortOffDay = normalizeOffDayShort(empModeForm.off_day);

    // กันกรณีเผลอล้างตารางกะโดยไม่ตั้งใจ (ล้างเฉพาะตอนสลับจากกะไม่คงที่ -> กะคงที่)
    const switchingToFixed =
      Boolean(editingEmpMode.is_flexible_shift) && !empModeForm.is_flexible_shift;
    if (switchingToFixed) {
      const empHasMonthSchedules = monthSchedules.some(
        (s) => s.employee_id === editingEmpMode.id
      );
      if (empHasMonthSchedules) {
        const confirmed = window.confirm(
          `ต้องการเปลี่ยน "${editingEmpMode.name}" เป็นกะคงที่ (${cleanStart}-${cleanEnd} | หยุด: ${shortOffDay}) และล้างตารางกะรายวันของเดือน ${summaryMonth} หรือไม่?`
        );
        if (!confirmed) return;
      }
    }

    setSavingEmpMode(true);
    setActiveShopId(selectedBranch.id);
    try {
      const payload = empModeForm.is_flexible_shift
        ? { is_flexible_shift: true, off_day: 'ตามตารางกะ' }
        : {
            is_flexible_shift: false,
            work_start: cleanStart,
            work_end: cleanEnd,
            off_day: shortOffDay
          };

      const { error } = await supabase
        .from('users')
        .update(payload)
        .eq('id', editingEmpMode.id)
        .eq('shop_id', selectedBranch.id);
      if (error) throw error;

      if (switchingToFixed) {
        const [y, m] = summaryMonth.split('-').map(Number);
        const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
        const { error: delErr } = await supabase
          .from('employee_schedules')
          .delete()
          .eq('shop_id', selectedBranch.id)
          .eq('employee_id', editingEmpMode.id)
          .gte('work_date', `${summaryMonth}-01`)
          .lte('work_date', `${summaryMonth}-${lastDay}`);
        if (delErr) throw delErr;
      }

      setEditingEmpMode(null);
      onReload();
    } catch (err) {
      alert('บันทึกโหมดกะพนักงานไม่สำเร็จ: ' + err.message);
    } finally {
      setSavingEmpMode(false);
    }
  };

  // 2. เลือกกะรายวันในตาราง
  const handleSelectCellShift = async (emp, dateStr, selectedValue) => {
    if (!selectedBranch?.id) return;
    setActiveShopId(selectedBranch.id);

    try {
      if (selectedValue === 'DEFAULT') {
        const { error } = await supabase
          .from('employee_schedules')
          .delete()
          .eq('shop_id', selectedBranch.id)
          .eq('employee_id', emp.id)
          .eq('work_date', dateStr);
        if (error) throw error;
      } else if (selectedValue === 'OFF') {
        const { error } = await supabase
          .from('employee_schedules')
          .upsert({
            shop_id: selectedBranch.id,
            employee_id: emp.id,
            work_date: dateStr,
            shift_id: null,
            shift_name: 'วันหยุด',
            start_time: null,
            end_time: null,
            is_off_day: true,
            updated_at: new Date().toISOString()
          }, { onConflict: 'employee_id,work_date' });
        if (error) throw error;
      } else {
        const template = shiftTemplates.find((s) => s.id === selectedValue);
        if (!template) return;

        const { error } = await supabase
          .from('employee_schedules')
          .upsert({
            shop_id: selectedBranch.id,
            employee_id: emp.id,
            work_date: dateStr,
            shift_id: template.id,
            shift_name: template.shift_name,
            start_time: normalizeTimeHHmm(template.start_time, null),
            end_time: normalizeTimeHHmm(template.end_time, null),
            is_off_day: false,
            updated_at: new Date().toISOString()
          }, { onConflict: 'employee_id,work_date' });
        if (error) throw error;
      }

      setEditingCell(null);
      onReload();
    } catch (err) {
      alert('บันทึกกะไม่สำเร็จ: ' + err.message);
    }
  };

  // 3. State สำหรับจัดกะแบบรวดเดียว (เลือกเดือนล่วงหน้าได้อิสระ)
  const [bulkMonth, setBulkMonth] = useState(summaryMonth);
  const [bulkMonthSchedules, setBulkMonthSchedules] = useState(monthSchedules);
  const [loadingBulkMonth, setLoadingBulkMonth] = useState(false);

  const [bulkForm, setBulkForm] = useState({
    employee_id: '',
    shift_value: '',
    selected_dates: []
  });
  const [savingBulk, setSavingBulk] = useState(false);
  const prevShowBulkRef = useRef(false);

  const activeBulkMonth = bulkMonth || summaryMonth;
  const [sumYear, sumMonthNum] = activeBulkMonth.split('-').map(Number);
  const daysInMonth = new Date(sumYear, sumMonthNum, 0).getDate();
  const firstDayOfWeek = new Date(sumYear, sumMonthNum - 1, 1).getDay();
  const allMonthDates = Array.from(
    { length: daysInMonth },
    (_, i) => `${activeBulkMonth}-${String(i + 1).padStart(2, '0')}`
  );

  const thaiMonths = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  const monthLabel = `${thaiMonths[sumMonthNum - 1]} ${sumYear}`;

  // รีเซ็ตฟอร์มเฉพาะจังหวะที่เปิด Modal ใหม่ (กันการอัปเดต avatar เบื้องหลังล้างวันที่เลือกไว้)
  useEffect(() => {
    const justOpened = showBulkModal && !prevShowBulkRef.current;
    prevShowBulkRef.current = showBulkModal;

    if (justOpened) {
      const defaultEmp =
        employees.find((e) => e.id === bulkInitialEmpId) ||
        employees.find((e) => e.is_flexible_shift) ||
        employees[0];

      setBulkMonth(summaryMonth);
      setBulkMonthSchedules(monthSchedules);
      setBulkForm({
        employee_id: defaultEmp?.id || '',
        shift_value: shiftTemplates[0]?.id || 'OFF',
        selected_dates: []
      });
    }
  }, [showBulkModal, bulkInitialEmpId, employees, shiftTemplates, summaryMonth, monthSchedules]);

  // โหลดตารางกะของเดือนที่เลือกเมื่อแอดมินเปลี่ยนเดือนล่วงหน้าใน Modal
  useEffect(() => {
    if (!showBulkModal || !selectedBranch?.id || !activeBulkMonth) return;

    if (activeBulkMonth === summaryMonth) {
      setBulkMonthSchedules(monthSchedules);
      return;
    }

    let isMounted = true;
    const fetchTargetMonthSchedules = async () => {
      setLoadingBulkMonth(true);
      setActiveShopId(selectedBranch.id);
      try {
        const [y, m] = activeBulkMonth.split('-').map(Number);
        const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
        const { data, error } = await supabase
          .from('employee_schedules')
          .select('*')
          .eq('shop_id', selectedBranch.id)
          .gte('work_date', `${activeBulkMonth}-01`)
          .lte('work_date', `${activeBulkMonth}-${lastDay}`);

        if (!error && isMounted) {
          setBulkMonthSchedules(data || []);
        }
      } catch (err) {
        console.error('Error fetching target month schedules:', err);
      } finally {
        if (isMounted) setLoadingBulkMonth(false);
      }
    };

    fetchTargetMonthSchedules();
    return () => {
      isMounted = false;
    };
  }, [showBulkModal, activeBulkMonth, selectedBranch?.id, summaryMonth, monthSchedules]);

  const handleBulkMonthChange = (newMonth) => {
    if (!newMonth) return;
    setBulkMonth(newMonth);
    setBulkForm((prev) => ({ ...prev, selected_dates: [] }));
  };

  const toggleBulkDate = (dateStr) => {
    setBulkForm((prev) => {
      const exists = prev.selected_dates.includes(dateStr);
      const nextDates = exists
        ? prev.selected_dates.filter((d) => d !== dateStr)
        : [...prev.selected_dates, dateStr].sort();
      return { ...prev, selected_dates: nextDates };
    });
  };

  // ข้อมูลกะเดิมของพนักงานที่เลือกอยู่ เพื่อแสดงบนปุ่มวันที่
  const selectedBulkEmp = employees.find((e) => e.id === bulkForm.employee_id);
  const existingScheduleByDate = {};
  if (bulkForm.employee_id) {
    bulkMonthSchedules
      .filter((s) => s.employee_id === bulkForm.employee_id)
      .forEach((s) => {
        existingScheduleByDate[s.work_date] = s;
      });
  }

  // ข้อมูลกะที่กำลังเลือกอยู่ใน dropdown เพื่อแสดงเรียลไทม์ตอนจิ้มวัน
  const getActivePreviewInfo = () => {
    if (bulkForm.shift_value === 'OFF') {
      return {
        label: 'หยุด',
        bgClass: 'bg-red-100',
        textClass: 'text-red-700',
        borderClass: 'border-red-400',
        ringClass: 'ring-red-400'
      };
    }
    if (bulkForm.shift_value === 'DEFAULT') {
      return {
        label: 'ล้างกะ',
        bgClass: 'bg-gray-200',
        textClass: 'text-gray-700',
        borderClass: 'border-gray-400',
        ringClass: 'ring-gray-400'
      };
    }
    const idx = shiftTemplates.findIndex((s) => s.id === bulkForm.shift_value);
    const st = shiftTemplates[idx];
    if (st) {
      const pal = SHIFT_COLOR_PALETTE[idx % SHIFT_COLOR_PALETTE.length];
      return {
        label: st.shift_name,
        bgClass: pal.bgClass,
        textClass: pal.textClass,
        borderClass: pal.borderClass,
        ringClass: 'ring-purple-500'
      };
    }
    return {
      label: 'เลือกแล้ว',
      bgClass: 'bg-purple-100',
      textClass: 'text-purple-800',
      borderClass: 'border-purple-400',
      ringClass: 'ring-purple-500'
    };
  };

  const activePreview = getActivePreviewInfo();

  const handleSaveBulkSchedule = async (e) => {
    e.preventDefault();
    if (!selectedBranch?.id) return;
    if (!bulkForm.employee_id || !bulkForm.shift_value) {
      alert('กรุณาเลือกพนักงานและกะที่ต้องการ');
      return;
    }
    if (bulkForm.selected_dates.length === 0) {
      alert('กรุณาจิ้มเลือกวันที่ในปฏิทินอย่างน้อย 1 วัน');
      return;
    }

    const targetEmp = employees.find((emp) => emp.id === bulkForm.employee_id);
    const needSwitchToFlexible =
      targetEmp && !targetEmp.is_flexible_shift && bulkForm.shift_value !== 'DEFAULT';

    if (needSwitchToFlexible) {
      const ok = window.confirm(
        `พนักงาน "${targetEmp.name}" ถูกตั้งไว้เป็น "กะคงที่" อยู่\nต้องการสลับโหมดคนนี้เป็น "กะไม่คงที่" และลงตารางกะนี้เลยหรือไม่?`
      );
      if (!ok) return;
    }

    const dates = bulkForm.selected_dates;
    setSavingBulk(true);
    setActiveShopId(selectedBranch.id);
    try {
      if (needSwitchToFlexible) {
        const { error: modeErr } = await supabase
          .from('users')
          .update({ is_flexible_shift: true, off_day: 'ตามตารางกะ' })
          .eq('id', targetEmp.id)
          .eq('shop_id', selectedBranch.id);
        if (modeErr) throw modeErr;
      }

      if (bulkForm.shift_value === 'DEFAULT') {
        const { error } = await supabase
          .from('employee_schedules')
          .delete()
          .eq('shop_id', selectedBranch.id)
          .eq('employee_id', bulkForm.employee_id)
          .in('work_date', dates);
        if (error) throw error;
      } else {
        const isOff = bulkForm.shift_value === 'OFF';
        const template = shiftTemplates.find((s) => s.id === bulkForm.shift_value);
        if (!isOff && !template) throw new Error('ไม่พบแม่แบบกะที่เลือก');

        const payloads = dates.map((d) => ({
          shop_id: selectedBranch.id,
          employee_id: bulkForm.employee_id,
          work_date: d,
          shift_id: isOff ? null : template.id,
          shift_name: isOff ? 'วันหยุด' : template.shift_name,
          start_time: isOff ? null : normalizeTimeHHmm(template.start_time, null),
          end_time: isOff ? null : normalizeTimeHHmm(template.end_time, null),
          is_off_day: isOff,
          updated_at: new Date().toISOString()
        }));

        const { error } = await supabase
          .from('employee_schedules')
          .upsert(payloads, { onConflict: 'employee_id,work_date' });
        if (error) throw error;
      }

      alert(`บันทึกตารางกะเดือน ${monthLabel} จำนวน ${dates.length} วันเรียบร้อยแล้ว!`);
      setShowBulkModal(false);
      if (setSummaryMonth && activeBulkMonth !== summaryMonth) {
        setSummaryMonth(activeBulkMonth);
      } else {
        onReload();
      }
    } catch (err) {
      alert('จัดกะรวดเดียวไม่สำเร็จ: ' + err.message);
    } finally {
      setSavingBulk(false);
    }
  };

  // 4. State สำหรับโอนกะ / สลับกะแทนพนักงาน
  const [swapForm, setSwapForm] = useState({
    transfer_type: 'transfer',
    requester_id: '',
    target_employee_id: '',
    source_date: todayStr,
    reason: 'เจ้าของร้านจัดการสลับ/โอนกะให้'
  });
  const [processingSwap, setProcessingSwap] = useState(false);
  const prevShowSwapRef = useRef(false);

  // รีเซ็ตฟอร์มเฉพาะจังหวะที่เปิด Modal ใหม่
  useEffect(() => {
    const justOpened = showAdminSwapModal && !prevShowSwapRef.current;
    prevShowSwapRef.current = showAdminSwapModal;

    if (justOpened) {
      setSwapForm({
        transfer_type: 'transfer',
        requester_id: employees[0]?.id || '',
        target_employee_id: employees[1]?.id || '',
        source_date: todayStr,
        reason: 'เจ้าของร้านจัดการสลับ/โอนกะให้'
      });
    }
  }, [showAdminSwapModal, employees, todayStr]);

  const handleAdminDirectSwap = async (e) => {
    e.preventDefault();
    if (!selectedBranch?.id) return;
    if (!swapForm.requester_id || !swapForm.target_employee_id) {
      alert('กรุณาเลือกพนักงานให้ครบทั้ง 2 คน');
      return;
    }
    if (swapForm.requester_id === swapForm.target_employee_id) {
      alert('ไม่สามารถเลือกพนักงานคนเดียวกันได้');
      return;
    }

    const targetDate = swapForm.source_date || todayStr;
    setProcessingSwap(true);
    setActiveShopId(selectedBranch.id);
    try {
      await executeShiftTransferOrSwap({
        shopId: selectedBranch.id,
        employees,
        transferType: swapForm.transfer_type,
        requesterId: swapForm.requester_id,
        targetId: swapForm.target_employee_id,
        workDate: targetDate,
        noteText: swapForm.reason,
        defaultWorkStart: branchDefaultStart,
        defaultWorkEnd: branchDefaultEnd
      });

      const { error: logErr } = await supabase.from('shift_transfers').insert([{
        shop_id: selectedBranch.id,
        requester_id: swapForm.requester_id,
        target_employee_id: swapForm.target_employee_id,
        transfer_type: swapForm.transfer_type,
        source_date: targetDate,
        target_date: targetDate,
        status: 'approved',
        created_by_role: 'admin',
        reason: swapForm.reason
      }]);

      if (logErr) {
        alert('โอน/สลับกะในตารางสำเร็จ แต่บันทึกประวัติคำขอไม่สำเร็จ: ' + logErr.message);
      } else {
        alert('ดำเนินการโอน/สลับกะเรียบร้อยแล้ว!');
      }

      setShowAdminSwapModal(false);
      const targetMonth = targetDate.slice(0, 7);
      if (setSummaryMonth && targetMonth !== summaryMonth) {
        setSummaryMonth(targetMonth);
      } else {
        onReload();
      }
    } catch (err) {
      alert('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setProcessingSwap(false);
    }
  };

  return (
    <>
      {/* Modal 1: ตั้งค่ากะคงที่ / ไม่คงที่ รายคน */}
      {editingEmpMode && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto text-left">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="font-extrabold text-gray-800 text-base">{editingEmpMode.name}</h3>
                <p className="text-xs text-gray-500">ตั้งค่ากะคงที่ / กะไม่คงที่</p>
              </div>
              <button
                onClick={() => setEditingEmpMode(null)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEmpMode} className="space-y-4 text-xs sm:text-sm">
              <div className="p-3.5 rounded-2xl border border-purple-200 bg-purple-50/60 flex items-center justify-between gap-3">
                <div>
                  <p className="font-extrabold text-gray-800 text-sm">เปิดโหมดกะไม่คงที่</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    {empModeForm.is_flexible_shift
                      ? 'เปิดอยู่: จัดกะเช้า-บ่ายรายวันในตาราง'
                      : 'ปิดอยู่: เข้า-ออกงานเวลาคงที่และหยุดตามวันประจำสัปดาห์'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEmpModeForm({ ...empModeForm, is_flexible_shift: !empModeForm.is_flexible_shift })}
                  className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
                    empModeForm.is_flexible_shift ? 'bg-purple-600' : 'bg-gray-300'
                  }`}
                >
                  <div
                    className={`w-5 h-5 bg-white rounded-full shadow-md transform transition-transform ${
                      empModeForm.is_flexible_shift ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {!empModeForm.is_flexible_shift && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="font-bold text-gray-700 block mb-1">เวลาเข้างาน (คงที่)</label>
                      <input
                        type="time"
                        value={empModeForm.work_start}
                        onChange={(e) => setEmpModeForm({ ...empModeForm, work_start: e.target.value })}
                        className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 font-mono font-bold text-center box-border appearance-none"
                        required
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="font-bold text-gray-700 block mb-1">เวลาออกงาน (คงที่)</label>
                      <input
                        type="time"
                        value={empModeForm.work_end}
                        onChange={(e) => setEmpModeForm({ ...empModeForm, work_end: e.target.value })}
                        className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 font-mono font-bold text-center box-border appearance-none"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">วันหยุดประจำสัปดาห์ (คงที่)</label>
                    <select
                      value={empModeForm.off_day}
                      onChange={(e) => setEmpModeForm({ ...empModeForm, off_day: e.target.value })}
                      className="w-full max-w-full p-2.5 border rounded-xl bg-gray-50 font-bold box-border cursor-pointer"
                    >
                      <option value="ไม่มีวันหยุด">ไม่มีวันหยุด</option>
                      {WEEKDAYS_MON_FIRST.map((day) => (
                        <option key={day} value={day}>{day}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={savingEmpMode}
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
              >
                {savingEmpMode ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่ากะ'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: ป๊อปอัปจิ้มเลือกกะตรงช่องตาราง */}
      {editingCell && (
        <div
          onClick={() => setEditingCell(null)}
          className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-[28px] sm:rounded-3xl p-5 max-w-sm w-full space-y-3 shadow-2xl border border-gray-100 max-h-[85vh] overflow-y-auto text-left"
          >
            <div className="flex items-center justify-between border-b pb-2.5">
              <div>
                <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">{editingCell.emp.name}</h3>
                <p className="text-xs text-emerald-700 font-bold">วันที่ {editingCell.dateStr}</p>
              </div>
              <button
                onClick={() => setEditingCell(null)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2 text-xs sm:text-sm">
              {shiftTemplates.map((st, idx) => {
                const pal = SHIFT_COLOR_PALETTE[idx % SHIFT_COLOR_PALETTE.length];
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleSelectCellShift(editingCell.emp, editingCell.dateStr, st.id)}
                    className={`w-full p-3 rounded-xl border font-bold flex items-center justify-between transition hover:brightness-95 cursor-pointer ${pal.bgClass} ${pal.textClass} ${pal.borderClass}`}
                  >
                    <span className="flex items-center space-x-2">
                      <span className={`w-2.5 h-2.5 rounded-full ${pal.dotClass}`} />
                      <span>{st.shift_name}</span>
                    </span>
                    <span className="font-mono text-xs">
                      {normalizeTimeHHmm(st.start_time, '')} - {normalizeTimeHHmm(st.end_time, '')}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => handleSelectCellShift(editingCell.emp, editingCell.dateStr, 'OFF')}
                className="w-full p-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold text-left transition cursor-pointer"
              >
                ⛔ วันหยุดประจำวัน
              </button>

              <button
                type="button"
                onClick={() => handleSelectCellShift(editingCell.emp, editingCell.dateStr, 'DEFAULT')}
                className="w-full p-2.5 rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-600 font-semibold text-center transition cursor-pointer"
              >
                {editingCell.emp.is_flexible_shift ? 'ล้างค่าช่องนี้ (ไม่ระบุกะ)' : 'กลับไปใช้กะคงที่ตลอด'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: จัดกะรวดเดียว (เลือกเดือนล่วงหน้าได้ + จิ้มเปลี่ยนหลายวันได้เรียลไทม์) */}
      {showBulkModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto text-left">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="font-extrabold text-gray-800 text-base flex items-center space-x-2">
                  <Layers size={18} className="text-purple-600" />
                  <span>จัดกะแบบรวดเดียว</span>
                </h3>
                <p className="text-[11px] text-purple-700 font-bold mt-0.5">เดือน {monthLabel}</p>
              </div>
              <button
                onClick={() => setShowBulkModal(false)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveBulkSchedule} className="space-y-3.5 text-xs sm:text-sm">
              {/* เลือกเดือนที่ต้องการจัดกะ (จัดล่วงหน้าได้) */}
              <div className="bg-purple-50/70 p-3 rounded-2xl border border-purple-100 flex items-center justify-between gap-2">
                <div className="flex items-center space-x-2 text-purple-800 font-bold text-xs">
                  <Calendar size={16} className="text-purple-600 shrink-0" />
                  <span>เลือกเดือนที่จัดกะ:</span>
                </div>
                <input
                  type="month"
                  value={activeBulkMonth}
                  onChange={(e) => handleBulkMonthChange(e.target.value)}
                  className="bg-white border border-purple-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:outline-none focus:border-purple-600 cursor-pointer"
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">1. เลือกพนักงาน *</label>
                <select
                  value={bulkForm.employee_id}
                  onChange={(e) =>
                    setBulkForm({ ...bulkForm, employee_id: e.target.value, selected_dates: [] })
                  }
                  className="w-full max-w-full p-3 border rounded-xl bg-gray-50 font-bold text-gray-800 box-border"
                  required
                >
                  <option value="">-- เลือกพนักงาน --</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} [{emp.is_flexible_shift ? 'กะไม่คงที่' : 'กะคงที่'}]
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">2. เลือกกะที่ต้องการกำหนด *</label>
                <select
                  value={bulkForm.shift_value}
                  onChange={(e) => setBulkForm({ ...bulkForm, shift_value: e.target.value })}
                  className="w-full max-w-full p-3 border rounded-xl bg-gray-50 font-bold text-gray-800 box-border"
                  required
                >
                  <option value="">-- เลือกกะ --</option>
                  {shiftTemplates.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.shift_name} ({normalizeTimeHHmm(st.start_time, '')}-{normalizeTimeHHmm(st.end_time, '')})
                    </option>
                  ))}
                  <option value="OFF">⛔ วันหยุด</option>
                  <option value="DEFAULT">ล้างกะพิเศษ (กลับไปใช้ค่าตั้งต้น)</option>
                </select>
              </div>

              {/* ปฏิทินจิ้มเลือกวันที่ */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-gray-700">
                    3. จิ้มเลือกวันที่ต้องการ ({bulkForm.selected_dates.length} วัน)
                  </label>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setBulkForm((prev) => ({ ...prev, selected_dates: allMonthDates }))}
                      className="px-2 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold cursor-pointer"
                    >
                      เลือกทั้งเดือน
                    </button>
                    {bulkForm.selected_dates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setBulkForm((prev) => ({ ...prev, selected_dates: [] }))}
                        className="px-2 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold cursor-pointer"
                      >
                        ล้าง
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-3 rounded-2xl border border-gray-200 bg-gray-50/70 relative">
                  {loadingBulkMonth && (
                    <div className="text-center text-[11px] text-purple-600 font-bold pb-2">
                      กำลังโหลดข้อมูลตารางกะเดือน {monthLabel}...
                    </div>
                  )}

                  {/* หัววันในสัปดาห์ */}
                  <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-gray-400 mb-1.5">
                    {THAI_WEEKDAYS_SHORT.map((dName, i) => (
                      <div key={dName} className={i === 0 ? 'text-red-500' : ''}>
                        {dName}
                      </div>
                    ))}
                  </div>

                  {/* ช่องวันที่ 1 ถึง สิ้นเดือน */}
                  <div className="grid grid-cols-7 gap-1.5">
                    {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
                      <div key={`empty-${idx}`} />
                    ))}

                    {allMonthDates.map((dateStr, idx) => {
                      const dayNum = idx + 1;
                      const isSelected = bulkForm.selected_dates.includes(dateStr);
                      const isToday = dateStr === todayStr;

                      // ดึงข้อมูลกะเดิมของพนักงานคนนี้ในวันนั้น
                      const existingRow = existingScheduleByDate[dateStr];
                      const existingCell = selectedBulkEmp
                        ? getEffectiveCellData(selectedBulkEmp, dateStr, existingRow, branchDefaultStart)
                        : { status: 'empty', label: '+' };
                      const existingColor =
                        existingCell.status === 'work'
                          ? getShiftColorStyle(existingRow, shiftTemplates)
                          : null;

                      let btnStyle = 'bg-white text-gray-700 border-gray-200 hover:border-purple-400';
                      let badgeText = '';

                      if (isSelected) {
                        btnStyle = `${activePreview.bgClass} ${activePreview.textClass} ${activePreview.borderClass} ring-2 ${activePreview.ringClass} shadow-sm`;
                        badgeText = activePreview.label;
                      } else if (existingCell.status === 'off') {
                        btnStyle = 'bg-red-50 text-red-700 border-red-200 hover:brightness-95';
                        badgeText = 'หยุด';
                      } else if (existingCell.status === 'work' && existingColor) {
                        btnStyle = `${existingColor.bgClass} ${existingColor.textClass} ${existingColor.borderClass} hover:brightness-95`;
                        badgeText = existingCell.label;
                      } else if (existingCell.status === 'fixed_work') {
                        btnStyle = 'bg-slate-100 text-slate-700 border-slate-300 hover:brightness-95';
                        badgeText = 'คงที่';
                      } else if (isToday) {
                        btnStyle = 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100';
                      }

                      return (
                        <button
                          key={dateStr}
                          type="button"
                          onClick={() => toggleBulkDate(dateStr)}
                          title={badgeText ? `${dateStr}: ${badgeText}` : dateStr}
                          className={`h-11 px-0.5 rounded-xl font-bold text-xs border flex flex-col items-center justify-center transition cursor-pointer overflow-hidden ${btnStyle}`}
                        >
                          <span className="leading-none">{dayNum}</span>
                          {badgeText && (
                            <span className="text-[8px] leading-tight truncate max-w-full mt-0.5 font-bold">
                              {badgeText}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingBulk || bulkForm.selected_dates.length === 0}
                className={`w-full py-3.5 font-bold rounded-2xl shadow-md transition flex items-center justify-center space-x-1.5 ${
                  bulkForm.selected_dates.length === 0
                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                    : 'bg-[#15803d] hover:bg-emerald-800 text-white cursor-pointer'
                }`}
              >
                <Check size={16} />
                <span>
                  {savingBulk
                    ? 'กำลังบันทึก...'
                    : bulkForm.selected_dates.length > 0
                    ? `ยืนยันลงตารางกะ (${bulkForm.selected_dates.length} วัน)`
                    : 'กรุณาจิ้มเลือกวันที่ด้านบน'}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal 4: โอนกะ / สลับกะแทนพนักงาน */}
      {showAdminSwapModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto text-left">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-gray-800 text-base flex items-center space-x-2">
                <ArrowLeftRight size={18} className="text-[#15803d]" />
                <span>โอนกะ / สลับกะแทนพนักงาน</span>
              </h3>
              <button
                onClick={() => setShowAdminSwapModal(false)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleAdminDirectSwap} className="space-y-3.5 text-xs sm:text-sm">
              <div>
                <label className="font-bold text-gray-700 block mb-1">รูปแบบการจัดการ</label>
                <select
                  value={swapForm.transfer_type}
                  onChange={(e) => setSwapForm({ ...swapForm, transfer_type: e.target.value })}
                  className="w-full max-w-full p-3 border rounded-xl bg-gray-50 font-bold text-gray-800 box-border"
                >
                  <option value="transfer">โอนกะให้เข้างานแทน (คนแรกหยุด คนที่สองเข้าแทน)</option>
                  <option value="swap">สลับกะกัน (แลกกะระหว่าง 2 คนในวันนั้น)</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">วันที่ต้องการสลับ / โอน</label>
                <input
                  type="date"
                  value={swapForm.source_date}
                  onChange={(e) => setSwapForm({ ...swapForm, source_date: e.target.value })}
                  className="w-full max-w-full p-3 border rounded-xl bg-gray-50 font-bold box-border appearance-none"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">
                  {swapForm.transfer_type === 'transfer' ? 'พนักงานผู้โอนกะ (คนเดิม)' : 'พนักงานคนที่ 1'}
                </label>
                <select
                  value={swapForm.requester_id}
                  onChange={(e) => setSwapForm({ ...swapForm, requester_id: e.target.value })}
                  className="w-full max-w-full p-3 border rounded-xl bg-gray-50 font-semibold box-border"
                  required
                >
                  <option value="">-- เลือกพนักงาน --</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.name} ({emp.position})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">
                  {swapForm.transfer_type === 'transfer' ? 'พนักงานผู้รับโอน (คนเข้าแทน)' : 'พนักงานคนที่ 2'}
                </label>
                <select
                  value={swapForm.target_employee_id}
                  onChange={(e) => setSwapForm({ ...swapForm, target_employee_id: e.target.value })}
                  className="w-full max-w-full p-3 border rounded-xl bg-gray-50 font-semibold box-border"
                  required
                >
                  <option value="">-- เลือกพนักงาน --</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.name} ({emp.position})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">หมายเหตุ</label>
                <input
                  type="text"
                  value={swapForm.reason}
                  onChange={(e) => setSwapForm({ ...swapForm, reason: e.target.value })}
                  className="w-full max-w-full p-3 border rounded-xl bg-gray-50 box-border"
                />
              </div>

              <button
                type="submit"
                disabled={processingSwap}
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
              >
                {processingSwap ? 'กำลังดำเนินการ...' : 'ยืนยันสลับ / โอนกะทันที'}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}