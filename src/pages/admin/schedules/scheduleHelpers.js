import { supabase } from '../../../services/supabaseClient';

export const SHIFT_COLOR_PALETTE = [
  {
    bgClass: 'bg-emerald-100',
    textClass: 'text-emerald-900',
    subTextClass: 'text-emerald-700',
    borderClass: 'border-emerald-300',
    dotClass: 'bg-emerald-500',
    canvasBg: '#d1fae5',
    canvasText: '#064e3b',
    canvasSub: '#047857'
  },
  {
    bgClass: 'bg-sky-100',
    textClass: 'text-sky-900',
    subTextClass: 'text-sky-700',
    borderClass: 'border-sky-300',
    dotClass: 'bg-sky-500',
    canvasBg: '#e0f2fe',
    canvasText: '#0c4a6e',
    canvasSub: '#0369a1'
  },
  {
    bgClass: 'bg-violet-100',
    textClass: 'text-violet-900',
    subTextClass: 'text-violet-700',
    borderClass: 'border-violet-300',
    dotClass: 'bg-violet-500',
    canvasBg: '#ede9fe',
    canvasText: '#4c1d95',
    canvasSub: '#6d28d9'
  },
  {
    bgClass: 'bg-amber-100',
    textClass: 'text-amber-900',
    subTextClass: 'text-amber-700',
    borderClass: 'border-amber-300',
    dotClass: 'bg-amber-500',
    canvasBg: '#fef3c7',
    canvasText: '#78350f',
    canvasSub: '#b45309'
  },
  {
    bgClass: 'bg-pink-100',
    textClass: 'text-pink-900',
    subTextClass: 'text-pink-700',
    borderClass: 'border-pink-300',
    dotClass: 'bg-pink-500',
    canvasBg: '#fce7f3',
    canvasText: '#831843',
    canvasSub: '#be185d'
  },
  {
    bgClass: 'bg-teal-100',
    textClass: 'text-teal-900',
    subTextClass: 'text-teal-700',
    borderClass: 'border-teal-300',
    dotClass: 'bg-teal-500',
    canvasBg: '#ccfbf1',
    canvasText: '#134e4a',
    canvasSub: '#0f766e'
  },
  {
    bgClass: 'bg-indigo-100',
    textClass: 'text-indigo-900',
    subTextClass: 'text-indigo-700',
    borderClass: 'border-indigo-300',
    dotClass: 'bg-indigo-500',
    canvasBg: '#e0e7ff',
    canvasText: '#312e81',
    canvasSub: '#4338ca'
  },
  {
    bgClass: 'bg-orange-100',
    textClass: 'text-orange-900',
    subTextClass: 'text-orange-700',
    borderClass: 'border-orange-300',
    dotClass: 'bg-orange-500',
    canvasBg: '#ffedd5',
    canvasText: '#7c2d12',
    canvasSub: '#c2410c'
  }
];

export const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
export const THAI_WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

// เช็กวันหยุดประจำสัปดาห์ของพนักงานกะคงที่
export function isFixedWeeklyOffDay(emp, dateStr) {
  if (!emp || emp.is_flexible_shift) return false;
  if (!emp.off_day || emp.off_day === 'ไม่มีวันหยุด' || emp.off_day === 'ตามตารางกะ') return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayIndex = new Date(y, m - 1, d).getDay();
  const thaiDayName = THAI_WEEKDAYS[dayIndex];
  return emp.off_day.includes(thaiDayName);
}

// ฟังก์ชันกลางคำนวณสถานะกะแต่ละช่อง (ผสานโหมด คงที่/ไม่คงที่ + ตารางกะ)
export function getEffectiveCellData(emp, dateStr, customItem) {
  if (customItem) {
    if (customItem.is_off_day) {
      return {
        status: 'off',
        label: 'หยุด',
        subLabel: '',
        isCustom: true,
        rawItem: customItem
      };
    }
    return {
      status: 'work',
      label: customItem.shift_name || 'กะงาน',
      subLabel: customItem.start_time || '',
      isCustom: true,
      rawItem: customItem
    };
  }

  if (emp.is_flexible_shift) {
    return {
      status: 'unassigned',
      label: '+',
      subLabel: '',
      isCustom: false,
      rawItem: null
    };
  }

  if (isFixedWeeklyOffDay(emp, dateStr)) {
    return {
      status: 'off',
      label: 'หยุด',
      subLabel: 'ประจำ',
      isCustom: false,
      rawItem: null
    };
  }

  return {
    status: 'fixed_work',
    label: 'คงที่',
    subLabel: emp.work_start || '16:00',
    isCustom: false,
    rawItem: null
  };
}

// คืนค่าสีประจำแต่ละกะ
export function getShiftColorStyle(item, shiftTemplates = []) {
  if (!item || item.is_off_day) return SHIFT_COLOR_PALETTE[0];

  if (item.shift_id) {
    const idx = shiftTemplates.findIndex((t) => t.id === item.shift_id);
    if (idx !== -1) return SHIFT_COLOR_PALETTE[idx % SHIFT_COLOR_PALETTE.length];
  }

  if (item.shift_name) {
    const idxByName = shiftTemplates.findIndex((t) =>
      item.shift_name.toLowerCase().startsWith(t.shift_name.toLowerCase())
    );
    if (idxByName !== -1) return SHIFT_COLOR_PALETTE[idxByName % SHIFT_COLOR_PALETTE.length];

    let hash = 0;
    for (let i = 0; i < item.shift_name.length; i++) {
      hash = item.shift_name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return SHIFT_COLOR_PALETTE[Math.abs(hash) % SHIFT_COLOR_PALETTE.length];
  }

  return SHIFT_COLOR_PALETTE[0];
}

// ดึงกะจริงของพนักงานในวันที่ต้องการโอน/สลับ
export function getEffectiveShiftForSwap(emp, dayMap, workDate) {
  const custom = dayMap[emp.id];
  if (custom) {
    return {
      isOffDay: custom.is_off_day,
      shiftId: custom.shift_id || (custom.is_off_day ? 'OFF' : 'CUSTOM'),
      shiftName: custom.shift_name,
      startTime: custom.start_time,
      endTime: custom.end_time
    };
  }

  if (isFixedWeeklyOffDay(emp, workDate)) {
    return {
      isOffDay: true,
      shiftId: 'OFF',
      shiftName: `วันหยุดประจำ (${emp.off_day})`,
      startTime: null,
      endTime: null
    };
  }

  return {
    isOffDay: false,
    shiftId: 'DEFAULT',
    shiftName: emp.is_flexible_shift ? 'กะงาน' : 'กะคงที่',
    startTime: emp.work_start || '16:00',
    endTime: emp.work_end || '00:00'
  };
}

// บันทึกการโอนกะหรือสลับกะลงฐานข้อมูล
export async function executeShiftTransferOrSwap({
  shopId,
  employees,
  transferType,
  requesterId,
  targetId,
  workDate,
  noteText
}) {
  const reqEmp = employees.find((e) => e.id === requesterId);
  const targetEmp = employees.find((e) => e.id === targetId);
  if (!reqEmp || !targetEmp) throw new Error('ไม่พบข้อมูลพนักงาน');

  const { data: dayRows } = await supabase
    .from('employee_schedules')
    .select('*')
    .eq('shop_id', shopId)
    .eq('work_date', workDate)
    .in('employee_id', [requesterId, targetId]);

  const dayMap = {};
  (dayRows || []).forEach((r) => { dayMap[r.employee_id] = r; });

  const reqEffective = getEffectiveShiftForSwap(reqEmp, dayMap, workDate);
  const targetEffective = getEffectiveShiftForSwap(targetEmp, dayMap, workDate);

  if (transferType === 'transfer') {
    await supabase.from('employee_schedules').upsert([
      {
        shop_id: shopId,
        employee_id: targetId,
        work_date: workDate,
        shift_id: reqEffective.shiftId !== 'DEFAULT' && reqEffective.shiftId !== 'OFF' ? reqEffective.shiftId : null,
        shift_name: `${reqEffective.shiftName} (รับโอนจาก ${reqEmp.name})`,
        start_time: reqEffective.startTime,
        end_time: reqEffective.endTime,
        is_off_day: false,
        note: noteText || `รับโอนกะจาก ${reqEmp.name}`
      },
      {
        shop_id: shopId,
        employee_id: requesterId,
        work_date: workDate,
        shift_id: null,
        shift_name: `โอนกะให้ ${targetEmp.name}`,
        start_time: null,
        end_time: null,
        is_off_day: true,
        note: noteText || `โอนกะให้ ${targetEmp.name} เข้าแทน`
      }
    ], { onConflict: 'employee_id,work_date' });
  } else {
    await supabase.from('employee_schedules').upsert([
      {
        shop_id: shopId,
        employee_id: requesterId,
        work_date: workDate,
        shift_id: targetEffective.shiftId !== 'DEFAULT' && targetEffective.shiftId !== 'OFF' ? targetEffective.shiftId : null,
        shift_name: targetEffective.isOffDay ? `วันหยุด (สลับกับ ${targetEmp.name})` : `${targetEffective.shiftName} (สลับกับ ${targetEmp.name})`,
        start_time: targetEffective.startTime,
        end_time: targetEffective.endTime,
        is_off_day: targetEffective.isOffDay,
        note: noteText || `สลับกะกับ ${targetEmp.name}`
      },
      {
        shop_id: shopId,
        employee_id: targetId,
        work_date: workDate,
        shift_id: reqEffective.shiftId !== 'DEFAULT' && reqEffective.shiftId !== 'OFF' ? reqEffective.shiftId : null,
        shift_name: reqEffective.isOffDay ? `วันหยุด (สลับกับ ${reqEmp.name})` : `${reqEffective.shiftName} (สลับกับ ${reqEmp.name})`,
        start_time: reqEffective.startTime,
        end_time: reqEffective.endTime,
        is_off_day: reqEffective.isOffDay,
        note: noteText || `สลับกะกับ ${reqEmp.name}`
      }
    ], { onConflict: 'employee_id,work_date' });
  }
}

// ฟังก์ชันช่วยแบ่งข้อความยาวเป็นสูงสุด 2 บรรทัดสำหรับวาดลงช่องตาราง Canvas
function wrapTextLines(ctx, text, maxWidth, maxLines = 2) {
  if (!text) return [''];
  if (ctx.measureText(text).width <= maxWidth) return [text];

  const lines = [];
  let currentLine = '';

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const testLine = currentLine + ch;
    if (ctx.measureText(testLine).width > maxWidth && currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = ch;
      if (lines.length === maxLines - 1) {
        let rest = text.slice(i);
        while (rest.length > 1 && ctx.measureText(rest + '..').width > maxWidth) {
          rest = rest.slice(0, -1);
        }
        lines.push(rest.length < text.slice(i).length ? `${rest}..` : rest);
        return lines;
      }
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines.slice(0, maxLines);
}

// สร้างและดาวน์โหลดรูปตารางกะรายเดือน (PNG) หรือส่งกลับเป็น dataUrl เพื่อแสดงตัวอย่างก่อนโหลด
export function exportScheduleToPng({
  summaryMonth,
  shopName,
  employees,
  monthSchedules,
  shiftTemplates,
  returnDataUrl = false
}) {
  const [y, m] = summaryMonth.split('-').map(Number);
  const totalDays = new Date(y, m, 0).getDate();
  const daysArr = Array.from({ length: totalDays }, (_, i) => i + 1);

  const thaiMonths = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  const monthTitle = `${thaiMonths[m - 1]} ${y}`;

  const scale = 2;
  const pad = 28;
  const headerHeight = 95;
  const empColW = 185;
  const sumColW = 96;
  const dayColW = 68;
  const tableHeaderH = 46;
  const rowH = 58;

  const tableW = empColW + sumColW + totalDays * dayColW;
  const canvasW = tableW + pad * 2;
  const canvasH = headerHeight + tableHeaderH + employees.length * rowH + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW * scale;
  canvas.height = canvasH * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasW, canvasH);

  ctx.fillStyle = '#15803d';
  ctx.fillRect(pad, pad, tableW, 68);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `ตารางกะทำงานประจำเดือน ${monthTitle} ร้าน : ${shopName || 'สาขาหลัก'}`,
    pad + 20,
    pad + 26
  );

  let legendX = pad + 20;
  const legendY = pad + 50;
  ctx.font = 'bold 11px sans-serif';
  shiftTemplates.forEach((st, idx) => {
    const pal = SHIFT_COLOR_PALETTE[idx % SHIFT_COLOR_PALETTE.length];
    ctx.fillStyle = pal.canvasBg;
    ctx.fillRect(legendX, legendY - 7, 14, 14);
    ctx.fillStyle = '#ecfdf5';
    const label = `${st.shift_name} (${st.start_time}-${st.end_time})`;
    ctx.fillText(label, legendX + 19, legendY);
    legendX += ctx.measureText(label).width + 36;
  });

  ctx.fillStyle = '#fee2e2';
  ctx.fillRect(legendX, legendY - 7, 14, 14);
  ctx.fillStyle = '#ecfdf5';
  ctx.fillText('วันหยุด', legendX + 19, legendY);

  const tableTop = pad + headerHeight;

  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(pad, tableTop, tableW, tableHeaderH);
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 1;
  ctx.strokeRect(pad, tableTop, tableW, tableHeaderH);

  ctx.fillStyle = '#1f2937';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('พนักงาน', pad + 14, tableTop + tableHeaderH / 2);

  ctx.fillStyle = '#ecfdf5';
  ctx.fillRect(pad + empColW, tableTop, sumColW, tableHeaderH);
  ctx.strokeRect(pad + empColW, tableTop, sumColW, tableHeaderH);
  ctx.fillStyle = '#065f46';
  ctx.textAlign = 'center';
  ctx.fillText('สรุปวัน', pad + empColW + sumColW / 2, tableTop + tableHeaderH / 2);

  daysArr.forEach((day, idx) => {
    const x = pad + empColW + sumColW + idx * dayColW;
    const dayIdx = new Date(y, m - 1, day).getDay();
    ctx.fillStyle = '#f3f4f6';
    ctx.fillRect(x, tableTop, dayColW, tableHeaderH);
    ctx.strokeStyle = '#d1d5db';
    ctx.strokeRect(x, tableTop, dayColW, tableHeaderH);

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(String(day), x + dayColW / 2, tableTop + 16);
    ctx.fillStyle = '#6b7280';
    ctx.font = '10px sans-serif';
    ctx.fillText(THAI_WEEKDAYS_SHORT[dayIdx], x + dayColW / 2, tableTop + 33);

    if (day === 15) {
      ctx.fillStyle = '#a855f7';
      ctx.fillRect(x + dayColW - 2, tableTop, 3, tableHeaderH);
    }
  });

  employees.forEach((emp, rowIdx) => {
    const yPos = tableTop + tableHeaderH + rowIdx * rowH;
    const empRows = monthSchedules.filter((s) => s.employee_id === emp.id);
    const byDate = {};
    empRows.forEach((r) => { byDate[r.work_date] = r; });

    let workCount = 0;
    let offCount = 0;
    daysArr.forEach((day) => {
      const dStr = `${summaryMonth}-${String(day).padStart(2, '0')}`;
      const cell = getEffectiveCellData(emp, dStr, byDate[dStr]);
      if (cell.status === 'off') offCount++;
      else if (cell.status === 'work' || cell.status === 'fixed_work') workCount++;
    });

    ctx.fillStyle = rowIdx % 2 === 0 ? '#ffffff' : '#fafafa';
    ctx.fillRect(pad, yPos, empColW, rowH);
    ctx.strokeStyle = '#e5e7eb';
    ctx.strokeRect(pad, yPos, empColW, rowH);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(emp.name, pad + 12, yPos + 21);

    ctx.fillStyle = emp.is_flexible_shift ? '#7e22ce' : '#4b5563';
    ctx.font = '10px sans-serif';
    const subInfo = emp.is_flexible_shift
      ? 'กะไม่คงที่'
      : `คงที่ ${emp.work_start || '16:00'}-${emp.work_end || '00:00'}`;
    ctx.fillText(subInfo, pad + 12, yPos + 39);

    ctx.fillStyle = '#f0fdf4';
    ctx.fillRect(pad + empColW, yPos, sumColW, rowH);
    ctx.strokeStyle = '#e5e7eb';
    ctx.strokeRect(pad + empColW, yPos, sumColW, rowH);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#047857';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`งาน ${workCount} วัน`, pad + empColW + sumColW / 2, yPos + 21);
    ctx.fillStyle = '#dc2626';
    ctx.fillText(`หยุด ${offCount} วัน`, pad + empColW + sumColW / 2, yPos + 39);

    daysArr.forEach((day, dIdx) => {
      const x = pad + empColW + sumColW + dIdx * dayColW;
      const dStr = `${summaryMonth}-${String(day).padStart(2, '0')}`;
      const cell = getEffectiveCellData(emp, dStr, byDate[dStr]);

      let cellBg = '#ffffff';
      let mainText = cell.label;
      let subText = cell.subLabel;
      let mainColor = '#9ca3af';
      let subColor = '#6b7280';

      if (cell.status === 'off') {
        cellBg = '#fee2e2';
        mainColor = '#b91c1c';
        subColor = '#dc2626';
      } else if (cell.status === 'work') {
        const pal = getShiftColorStyle(cell.rawItem, shiftTemplates);
        cellBg = pal.canvasBg;
        mainColor = pal.canvasText;
        subColor = pal.canvasSub;
      } else if (cell.status === 'fixed_work') {
        cellBg = '#f8fafc';
        mainColor = '#334155';
        subColor = '#64748b';
      }

      ctx.fillStyle = cellBg;
      ctx.fillRect(x, yPos, dayColW, rowH);
      ctx.strokeStyle = '#e5e7eb';
      ctx.strokeRect(x, yPos, dayColW, rowH);

      ctx.fillStyle = mainColor;
      ctx.font = 'bold 10px sans-serif';
      const lines = wrapTextLines(ctx, mainText, dayColW - 8, 2);

      if (lines.length === 1) {
        ctx.fillText(lines[0], x + dayColW / 2, subText ? yPos + 21 : yPos + rowH / 2);
        if (subText) {
          ctx.fillStyle = subColor;
          ctx.font = '9px monospace';
          ctx.fillText(subText, x + dayColW / 2, yPos + 39);
        }
      } else {
        ctx.fillText(lines[0], x + dayColW / 2, subText ? yPos + 15 : yPos + 22);
        ctx.fillText(lines[1], x + dayColW / 2, subText ? yPos + 28 : yPos + 36);
        if (subText) {
          ctx.fillStyle = subColor;
          ctx.font = '9px monospace';
          ctx.fillText(subText, x + dayColW / 2, yPos + 44);
        }
      }

      if (day === 15) {
        ctx.fillStyle = '#a855f7';
        ctx.fillRect(x + dayColW - 2, yPos, 3, rowH);
      }
    });
  });

  const dataUrl = canvas.toDataURL('image/png');
  const fileName = `ตารางกะ_${shopName || 'ร้าน'}_${summaryMonth}.png`;

  if (returnDataUrl) {
    return { dataUrl, fileName };
  }

  const link = document.createElement('a');
  link.download = fileName;
  link.href = dataUrl;
  link.click();
}