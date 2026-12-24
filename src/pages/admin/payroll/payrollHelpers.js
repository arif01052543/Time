// รายการตัวเลือกรอบการจ่ายเงินกลาง (ใช้ร่วมกันทั้งฝั่งแอดมินและพนักงาน)
export const PAYROLL_PERIOD_OPTIONS = [
  { key: 'full', label: 'เต็มเดือน (1 - สิ้นเดือน)', group: 'รายเดือน / ครึ่งเดือน' },
  { key: 'half1', label: 'งวดแรก (วันที่ 1 - 15)', group: 'รายเดือน / ครึ่งเดือน' },
  { key: 'half2', label: 'งวดหลัง (16 - สิ้นเดือน)', group: 'รายเดือน / ครึ่งเดือน' },
  { key: 'week1', label: 'ราย 7 วัน - งวด 1 (วันที่ 1 - 7)', group: 'งวด 7 วันจ่ายครั้ง' },
  { key: 'week2', label: 'ราย 7 วัน - งวด 2 (วันที่ 8 - 14)', group: 'งวด 7 วันจ่ายครั้ง' },
  { key: 'week3', label: 'ราย 7 วัน - งวด 3 (วันที่ 15 - 21)', group: 'งวด 7 วันจ่ายครั้ง' },
  { key: 'week4', label: 'ราย 7 วัน - งวด 4 (วันที่ 22 - สิ้นเดือน)', group: 'งวด 7 วันจ่ายครั้ง' },
  { key: 'custom', label: 'กำหนดช่วงวันที่เอง', group: 'กำหนดเอง' }
];

const DATE_STR_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_STR_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const toUtcDayNum = (dateStr) => {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
};

// ฟังก์ชันคำนวณนาทีมาสาย (รองรับทั้งกะรายวัน กะคงที่ และกะข้ามเที่ยงคืน)
export const calculateLateMinutes = (entryTimeStr, shiftStartStr) => {
  if (!entryTimeStr || typeof shiftStartStr !== 'string') {
    return 0;
  }

  const timeMatch = shiftStartStr.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!timeMatch) return 0;

  const shiftHour = Number(timeMatch[1]);
  const shiftMinute = Number(timeMatch[2]);
  if (shiftHour < 0 || shiftHour > 23 || shiftMinute < 0 || shiftMinute > 59) {
    return 0;
  }

  const entryDate = new Date(entryTimeStr);
  if (isNaN(entryDate.getTime())) return 0;

  const shiftDate = new Date(entryDate);
  shiftDate.setHours(shiftHour, shiftMinute, 0, 0);

  let diffMinutes = Math.floor((entryDate - shiftDate) / (1000 * 60));

  // รองรับกะข้ามเที่ยงคืน (หน้าต่าง ±12 ชม.)
  // เช่น กะ 00:00 แต่เข้า 23:55 -> -5 (ไม่สาย), กะ 23:00 แต่เข้า 00:10 -> +70 (สาย 70 นาที)
  if (diffMinutes > 720) {
    diffMinutes -= 1440;
  } else if (diffMinutes < -720) {
    diffMinutes += 1440;
  }

  return diffMinutes > 0 ? diffMinutes : 0;
};

// คำนวณชั่วโมงทำงานจริงจากเวลาเข้า - เวลาออก (รองรับกะข้ามเที่ยงคืน)
export const calculateEntryHours = (entry) => {
  if (!entry) {
    return { hours: 0, isIncomplete: true };
  }

  const inVal = entry.clock_in || entry.check_in || entry.in_time || entry.created_at;
  const outVal = entry.clock_out || entry.check_out || entry.out_time || entry.end_time;

  if (!inVal || !outVal) {
    return { hours: 0, isIncomplete: true };
  }

  const inDate = new Date(inVal);
  if (isNaN(inDate.getTime())) {
    return { hours: 0, isIncomplete: true };
  }

  let outDate = new Date(outVal);

  if (isNaN(outDate.getTime()) && typeof outVal === 'string') {
    const outMatch = outVal.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!outMatch) {
      return { hours: 0, isIncomplete: true };
    }
    const h = Number(outMatch[1]);
    const m = Number(outMatch[2]);
    const s = outMatch[3] ? Number(outMatch[3]) : 0;
    if (h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s > 59) {
      return { hours: 0, isIncomplete: true };
    }

    outDate = new Date(inDate);
    outDate.setHours(h, m, s, 0);

    const inSecRemoved = new Date(inDate);
    inSecRemoved.setSeconds(0, 0);
    if (outDate < inSecRemoved) {
      outDate.setDate(outDate.getDate() + 1);
    }
  }

  if (isNaN(outDate.getTime())) {
    return { hours: 0, isIncomplete: true };
  }

  const diffMs = outDate - inDate;
  if (diffMs < 0) {
    return { hours: 0, isIncomplete: false, isInvalidRange: true };
  }
  const hours = diffMs / (1000 * 60 * 60);
  return { hours, isIncomplete: false };
};

// แปลงวันที่เป็น YYYY-MM-DD ตามเวลาท้องถิ่น
export const toLocalDateStr = (isoStr) => {
  if (!isoStr) return '';
  if (typeof isoStr === 'string' && DATE_STR_RE.test(isoStr.trim())) {
    return isoStr.trim();
  }
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// แปลงสตริง YYYY-MM-DD หรือ ISO Timestamp เป็นรูปแบบวันที่ไทยสั้นๆ โดยไม่คลาดเคลื่อนจาก Timezone
export const formatThaiDate = (dateStr) => {
  if (!dateStr) return '';
  const raw = String(dateStr).trim();
  if (!raw) return '';

  let dt = null;
  if (raw.includes('T')) {
    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime())) dt = parsed;
  } else {
    const datePart = raw.slice(0, 10);
    if (DATE_STR_RE.test(datePart)) {
      const [y, m, d] = datePart.split('-').map(Number);
      const parsed = new Date(y, m - 1, d);
      if (
        !isNaN(parsed.getTime()) &&
        parsed.getFullYear() === y &&
        parsed.getMonth() === m - 1 &&
        parsed.getDate() === d
      ) {
        dt = parsed;
      }
    }
  }

  if (!dt) return raw;
  return dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

// แปลงรหัสรอบ (period) เป็นชื่อภาษาไทยที่อ่านง่าย
export const getPeriodLabel = (periodKey) => {
  if (!periodKey) return '';
  const found = PAYROLL_PERIOD_OPTIONS.find((p) => p.key === periodKey);
  if (found) return found.label;

  if (String(periodKey).startsWith('custom_')) {
    const [, s, e] = String(periodKey).split('_');
    if (DATE_STR_RE.test(s || '') && DATE_STR_RE.test(e || '')) {
      const start = s <= e ? s : e;
      const end = s <= e ? e : s;
      return `กำหนดเอง (${formatThaiDate(start)} - ${formatThaiDate(end)})`;
    }
    return 'กำหนดช่วงวันที่เอง';
  }

  return String(periodKey);
};

// แปลงเดือน (YYYY-MM) และรหัสรอบ (period) เป็นช่วงวันที่จริง { startStr, endStr }
export const getPeriodDateStrings = (monthStr, periodKey) => {
  if (!periodKey) return null;

  if (String(periodKey).startsWith('custom_')) {
    const [, rawStart, rawEnd] = String(periodKey).split('_');
    if (!DATE_STR_RE.test(rawStart || '') || !DATE_STR_RE.test(rawEnd || '')) {
      return null;
    }
    return rawStart <= rawEnd
      ? { startStr: rawStart, endStr: rawEnd }
      : { startStr: rawEnd, endStr: rawStart };
  }

  if (!monthStr || !MONTH_STR_RE.test(String(monthStr))) return null;
  const [year, monthNum] = String(monthStr).split('-').map(Number);
  const mm = String(monthNum).padStart(2, '0');
  const lastDay = String(new Date(year, monthNum, 0).getDate()).padStart(2, '0');

  if (periodKey === 'full') return { startStr: `${year}-${mm}-01`, endStr: `${year}-${mm}-${lastDay}` };
  if (periodKey === 'half1') return { startStr: `${year}-${mm}-01`, endStr: `${year}-${mm}-15` };
  if (periodKey === 'half2') return { startStr: `${year}-${mm}-16`, endStr: `${year}-${mm}-${lastDay}` };
  if (periodKey === 'week1') return { startStr: `${year}-${mm}-01`, endStr: `${year}-${mm}-07` };
  if (periodKey === 'week2') return { startStr: `${year}-${mm}-08`, endStr: `${year}-${mm}-14` };
  if (periodKey === 'week3') return { startStr: `${year}-${mm}-15`, endStr: `${year}-${mm}-21` };
  if (periodKey === 'week4') return { startStr: `${year}-${mm}-22`, endStr: `${year}-${mm}-${lastDay}` };

  return null;
};

// คืนค่ารายการเดือน (YYYY-MM) ทั้งหมดที่ช่วงวันที่พาดผ่าน (รองรับช่วงกำหนดเองข้ามเดือน)
export const getMonthsInRange = (startStr, endStr, fallbackMonth = '') => {
  const monthSet = new Set();
  if (fallbackMonth && MONTH_STR_RE.test(fallbackMonth)) {
    monthSet.add(fallbackMonth);
  }
  if (DATE_STR_RE.test(startStr || '') && DATE_STR_RE.test(endStr || '')) {
    const s = startStr <= endStr ? startStr : endStr;
    const e = startStr <= endStr ? endStr : startStr;
    let [y, m] = s.slice(0, 7).split('-').map(Number);
    const [ey, em] = e.slice(0, 7).split('-').map(Number);
    let guard = 0;
    while (
      m >= 1 && m <= 12 &&
      em >= 1 && em <= 12 &&
      (y < ey || (y === ey && m <= em)) &&
      guard < 24
    ) {
      monthSet.add(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      guard += 1;
    }
  }
  return Array.from(monthSet).sort();
};

// วิเคราะห์ความทับซ้อนของรายการจ่ายเงินในตาราง payrolls เทียบกับงวดที่กำลังเปิดดู
// คืนค่า status: 'exact' (ตรงรอบ) | 'covered' (จ่ายรอบอื่นครอบคลุมครบแล้ว) | 'partial' (ทับซ้อนบางวัน) | 'none'
export const analyzePayrollCoverage = (
  records = [],
  selectedMonth,
  activePeriodKey,
  activeStartStr,
  activeEndStr
) => {
  const hasTargetRange =
    DATE_STR_RE.test(activeStartStr || '') && DATE_STR_RE.test(activeEndStr || '');
  const targetStart = hasTargetRange
    ? activeStartStr <= activeEndStr
      ? activeStartStr
      : activeEndStr
    : '';
  const targetEnd = hasTargetRange
    ? activeStartStr <= activeEndStr
      ? activeEndStr
      : activeStartStr
    : '';

  const exactRecords = [];
  const overlapRecords = [];
  const otherRecords = [];
  const allAnnotatedRecords = [];
  const intervals = [];

  (records || []).forEach((rec) => {
    const paymentMethod = rec.payment_method === 'cash' ? 'cash' : 'transfer';
    const range = getPeriodDateStrings(rec.month, rec.period);
    const periodLabel = getPeriodLabel(rec.period);
    const isCustom = String(rec.period || '').startsWith('custom_');

    const isExactMatch =
      rec.period === activePeriodKey && (isCustom || rec.month === selectedMonth);

    let relation = 'other';
    let isSameDates = false;

    if (isExactMatch) {
      relation = 'exact';
      isSameDates = true;
    } else if (range && hasTargetRange) {
      const overlaps = range.startStr <= targetEnd && range.endStr >= targetStart;
      if (overlaps) {
        isSameDates = range.startStr === targetStart && range.endStr === targetEnd;
        const coversAll = range.startStr <= targetStart && range.endStr >= targetEnd;
        relation = coversAll ? 'covered' : 'partial';

        const clampStart = range.startStr > targetStart ? range.startStr : targetStart;
        const clampEnd = range.endStr < targetEnd ? range.endStr : targetEnd;
        intervals.push([toUtcDayNum(clampStart), toUtcDayNum(clampEnd)]);
      }
    }

    const annotated = {
      ...rec,
      paymentMethod,
      periodLabel,
      startStr: range?.startStr || '',
      endStr: range?.endStr || '',
      relation,
      isSameDates
    };

    allAnnotatedRecords.push(annotated);
    if (relation === 'exact') exactRecords.push(annotated);
    else if (relation === 'covered' || relation === 'partial') overlapRecords.push(annotated);
    else otherRecords.push(annotated);
  });

  // รวมช่วงวันที่ที่จ่ายไปแล้ว (รองรับกรณีจ่าย งวด 1-15 + งวด 16-สิ้นเดือน แล้วมาเปิดดู เต็มเดือน)
  let coveredDays = 0;
  if (intervals.length > 0) {
    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [intervals[0].slice()];
    for (let i = 1; i < intervals.length; i += 1) {
      const [s, e] = intervals[i];
      const last = merged[merged.length - 1];
      if (s <= last[1] + 1) {
        last[1] = Math.max(last[1], e);
      } else {
        merged.push([s, e]);
      }
    }
    coveredDays = merged.reduce((sum, [s, e]) => sum + (e - s + 1), 0);
  }

  const totalTargetDays = hasTargetRange
    ? toUtcDayNum(targetEnd) - toUtcDayNum(targetStart) + 1
    : 0;
  const isFullyCoveredByOverlap = totalTargetDays > 0 && coveredDays >= totalTargetDays;

  let status = 'none';
  if (exactRecords.length > 0) status = 'exact';
  else if (overlapRecords.length > 0 && isFullyCoveredByOverlap) status = 'covered';
  else if (overlapRecords.length > 0) status = 'partial';

  const sumByMethod = (list) => {
    const transfer = Number(
      list
        .filter((r) => r.paymentMethod !== 'cash')
        .reduce((sum, r) => sum + Number(r.net_amount || 0), 0)
        .toFixed(2)
    );
    const cash = Number(
      list
        .filter((r) => r.paymentMethod === 'cash')
        .reduce((sum, r) => sum + Number(r.net_amount || 0), 0)
        .toFixed(2)
    );
    return { transfer, cash, total: Number((transfer + cash).toFixed(2)) };
  };

  const exactTotals = sumByMethod(exactRecords);
  const overlapTotals = sumByMethod(overlapRecords);

  let overlapMethodSummary = null;
  if (overlapRecords.length > 0) {
    const hasCash = overlapRecords.some((r) => r.paymentMethod === 'cash');
    const hasTransfer = overlapRecords.some((r) => r.paymentMethod !== 'cash');
    if (hasCash && hasTransfer) overlapMethodSummary = 'mixed';
    else if (hasCash) overlapMethodSummary = 'cash';
    else overlapMethodSummary = 'transfer';
  }

  return {
    status,
    exactRecords,
    overlapRecords,
    otherRecords,
    allAnnotatedRecords,
    coveredDays,
    totalTargetDays,
    exactTotal: exactTotals.total,
    exactTransferTotal: exactTotals.transfer,
    exactCashTotal: exactTotals.cash,
    overlapTotal: overlapTotals.total,
    overlapTransferTotal: overlapTotals.transfer,
    overlapCashTotal: overlapTotals.cash,
    overlapMethodSummary
  };
};

// แปลง Data URL หรือ URL รูปภาพเป็น Blob
const sourceToBlob = async (src) => {
  const res = await fetch(src);
  if (!res.ok) throw new Error('ไม่สามารถโหลดไฟล์รูปภาพได้');
  return await res.blob();
};

// สั่งบันทึกรูปภาพ (รองรับ iPhone iOS PWA, Android และคอมพิวเตอร์ 100%)
export const downloadDataUrl = async (dataUrl, fileName = 'TimeTrack_Image.png') => {
  if (!dataUrl) return;

  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isMobile = isIOS || /Android/i.test(navigator.userAgent);

  try {
    const blob = await sourceToBlob(dataUrl);
    const mimeType = blob.type || 'image/png';
    const file = new File([blob], fileName, { type: mimeType });

    // 1. บนมือถือ (iPhone / Android): ใช้ Share Sheet ของเครื่อง -> กด "บันทึกรูปภาพ" เข้า Photos ได้ทันที
    if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: fileName
      });
      return;
    }

    // 2. บนคอมพิวเตอร์ หรือเบราว์เซอร์ที่ดาวน์โหลดตรงได้
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // 3. Fallback สำหรับ iOS รุ่นเก่าที่ไม่รองรับ Web Share API
    if (isIOS) {
      window.open(blobUrl, '_blank');
    }

    setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
  } catch (err) {
    if (err?.name === 'AbortError') return;
    console.error('Download image error:', err);

    if (isIOS) {
      window.open(dataUrl, '_blank');
    } else {
      const link = document.createElement('a');
      link.download = fileName;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  }
};

// ช่วยตัดข้อความถ้ายาวเกินความกว้างที่กำหนดบน Canvas
const fitText = (ctx, text, maxWidth) => {
  const str = String(text ?? '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let trimmed = str;
  while (trimmed.length > 0 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
};

// วาดข้อความชิดขวาแบบปลอดภัย 100% บน iOS Safari (ไม่ใช้ textAlign = 'right' และไม่ใช้ ctx.scale)
const drawRightTextSafe = (ctx, text, rightX, y, maxWidth) => {
  const safeStr = fitText(ctx, text, maxWidth);
  const textWidth = ctx.measureText(safeStr).width;
  ctx.textAlign = 'left';
  ctx.fillText(safeStr, Math.max(0, rightX - textWidth), y);
};

// วาดข้อความกึ่งกลางช่องแบบปลอดภัย 100% บน iOS Safari
const drawCenteredTextSafe = (ctx, text, cellX, cellWidth, y, maxWidth) => {
  const safeStr = fitText(ctx, text, maxWidth);
  const textWidth = ctx.measureText(safeStr).width;
  ctx.textAlign = 'left';
  ctx.fillText(safeStr, cellX + (cellWidth - textWidth) / 2, y);
};

// กำหนดสีช่องสถานะการจ่ายในตารางสรุป
const getStatusStyle = (val) => {
  if (val === 'โอนแล้ว') return { bg: '#dcfce7', color: '#15803d' };
  if (val === 'จ่ายเงินสด') return { bg: '#dbeafe', color: '#1d4ed8' };
  if (val === 'จ่ายครอบคลุมแล้ว' || val === 'จ่ายรอบอื่นแล้ว') {
    return { bg: '#e0e7ff', color: '#3730a3' };
  }
  if (val === 'จ่ายบางส่วน') return { bg: '#ffedd5', color: '#9a3412' };
  if (val === 'ยังไม่จ่าย' || val === 'รอโอน') return { bg: '#fef3c7', color: '#b45309' };
  return null;
};

// สร้างรูปภาพสลิป/ข้อมูลเงินเดือนของพนักงานรายบุคคล คืนค่าเป็น { dataUrl, fileName }
export const generateEmployeePayslipDataUrl = ({
  shopName = 'สาขาหลัก',
  emp,
  paidData,
  overlapInfo = null,
  periodText,
  selectedMonth
}) => {
  if (!emp) return null;

  // วาดที่ขนาดพิกเซลจริง 1:1 (ไม่ใช้ ctx.scale เพื่อป้องกันบั๊กพิกัดของ iOS Safari)
  const width = 1080;
  const height = 1140;
  const cardMargin = 36;
  const innerLeft = cardMargin + 48;
  const innerRight = width - cardMargin - 48;
  const innerWidth = innerRight - innerLeft;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const isPartTime = emp.employment_type === 'part_time';
  const salaryRate = emp.salary_rate || 0;
  const hoursWorked = emp.hoursWorked || 0;
  const daysWorked = emp.daysWorked || 0;
  const lateMinutes = emp.lateMinutes || 0;
  const lateRate = emp.late_penalty_rate || 0;

  const grossVal = paidData ? (paidData.grossAmount ?? 0) : (emp.grossSalary || 0);
  const otVal = paidData ? (paidData.otAmount ?? 0) : (emp.otAmount || 0);
  const otCount = emp.otEntries?.length || 0;
  const lateVal = paidData ? (paidData.latePenalty ?? 0) : (emp.latePenalty || 0);
  const advanceVal = paidData ? (paidData.advanceDeduction ?? 0) : (emp.advanceDeduction || 0);
  const netVal = paidData ? (paidData.finalNet ?? 0) : (emp.netSalary || 0);
  const isPaid = Boolean(paidData);
  const isCash = isPaid && paidData.paymentMethod === 'cash';
  const isCoveredByOther = !isPaid && overlapInfo?.status === 'covered';
  const isPartialOverlap = !isPaid && overlapInfo?.status === 'partial';

  // พื้นหลังนอกการ์ด
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  // กรอบการ์ดหลัก
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cardMargin, cardMargin, width - cardMargin * 2, height - cardMargin * 2);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3;
  ctx.strokeRect(cardMargin, cardMargin, width - cardMargin * 2, height - cardMargin * 2);

  // Header สีเขียว
  const headerHeight = 172;
  ctx.fillStyle = '#15803d';
  ctx.fillRect(cardMargin, cardMargin, width - cardMargin * 2, headerHeight);

  // ป้ายสถานะมุมขวาบน (ปรับความกว้างตามข้อความอัตโนมัติ)
  const badgeLabel = isPaid
    ? isCash
      ? '✓ จ่ายเงินสดแล้ว'
      : '✓ โอนจ่ายแล้ว'
    : isCoveredByOther
    ? 'จ่ายรอบอื่นแล้ว'
    : isPartialOverlap
    ? 'จ่ายบางส่วนแล้ว'
    : 'ยังไม่จ่าย';
  ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, sans-serif';
  const badgeTextW = ctx.measureText(badgeLabel).width;
  const badgeW = Math.max(200, Math.ceil(badgeTextW + 44));
  const badgeH = 50;
  const badgeX = innerRight - badgeW;
  const badgeY = cardMargin + 32;
  ctx.fillStyle = isPaid
    ? isCash
      ? '#dbeafe'
      : '#bbf7d0'
    : isCoveredByOther
    ? '#e0e7ff'
    : isPartialOverlap
    ? '#ffedd5'
    : '#fef3c7';
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);

  ctx.fillStyle = isPaid
    ? isCash
      ? '#1e40af'
      : '#14532d'
    : isCoveredByOther
    ? '#3730a3'
    : isPartialOverlap
    ? '#9a3412'
    : '#92400e';
  ctx.textAlign = 'left';
  ctx.fillText(badgeLabel, badgeX + (badgeW - badgeTextW) / 2, badgeY + 34);

  // ชื่อเอกสาร & ร้าน
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    fitText(ctx, 'ใบแจ้งรายละเอียดเงินเดือน', innerWidth - badgeW - 28),
    innerLeft,
    cardMargin + 70
  );

  ctx.fillStyle = '#dcfce7';
  ctx.font = '24px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    fitText(ctx, `ร้าน: ${shopName}  |  รอบ: ${periodText}`, innerWidth),
    innerLeft,
    cardMargin + 122
  );

  // ข้อมูลพนักงาน
  let y = cardMargin + headerHeight + 56;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = '23px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('ชื่อพนักงาน', innerLeft, y);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    fitText(ctx, `${emp.name || 'ไม่ระบุชื่อ'} (${emp.position || 'พนักงาน'})`, innerWidth),
    innerLeft,
    y + 46
  );

  ctx.fillStyle = '#475569';
  ctx.font = '23px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    fitText(
      ctx,
      `ประเภท: ${isPartTime ? 'พาร์ทไทม์ (รายชั่วโมง)' : 'ประจำ (รายวัน)'}  |  อัตราค่าจ้าง: ฿${salaryRate}/${isPartTime ? 'ชม.' : 'วัน'}`,
      innerWidth
    ),
    innerLeft,
    y + 88
  );

  // เส้นคั่น
  y += 120;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerLeft, y);
  ctx.lineTo(innerRight, y);
  ctx.stroke();

  // กล่องสรุปเวลาทำงาน
  y += 32;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(innerLeft, y, innerWidth, 114);

  const midX = innerLeft + innerWidth / 2;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = '22px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(isPartTime ? 'เวลาทำงานรวม' : 'จำนวนวันทำงาน', innerLeft + 32, y + 42);
  ctx.fillText('เวลามาสายสะสม', midX + 24, y + 42);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    isPartTime ? `${hoursWorked} ชม. (${daysWorked} วัน)` : `${daysWorked} วัน`,
    innerLeft + 32,
    y + 84
  );
  ctx.fillStyle = lateMinutes > 0 ? '#ea580c' : '#0f172a';
  ctx.fillText(`${lateMinutes} นาที (฿${lateRate}/นาที)`, midX + 24, y + 84);

  // รายการเงินได้ (+)
  y += 164;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#15803d';
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('รายการเงินได้ (+)', innerLeft, y);

  y += 50;
  const grossFormatted = `฿${Number(grossVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  const grossW = ctx.measureText(grossFormatted).width;

  ctx.fillStyle = '#334155';
  ctx.font = '25px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    fitText(
      ctx,
      isPartTime
        ? `ค่าจ้างพื้นฐาน (${hoursWorked} ชม. × ฿${salaryRate})`
        : `ค่าจ้างพื้นฐาน (${daysWorked} วัน × ฿${salaryRate})`,
      innerWidth - grossW - 32
    ),
    innerLeft,
    y
  );
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  drawRightTextSafe(ctx, grossFormatted, innerRight, y, 300);

  // ค่าล่วงเวลา (OT)
  y += 48;
  const otFormatted = `${otVal > 0 ? '+' : ''}฿${Number(otVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  const otW = ctx.measureText(otFormatted).width;

  ctx.fillStyle = '#334155';
  ctx.font = '25px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    fitText(
      ctx,
      otCount > 0 ? `ค่าล่วงเวลา (OT) (${otCount} รายการ)` : 'ค่าล่วงเวลา (OT)',
      innerWidth - otW - 32
    ),
    innerLeft,
    y
  );
  ctx.fillStyle = otVal > 0 ? '#15803d' : '#64748b';
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  drawRightTextSafe(ctx, otFormatted, innerRight, y, 300);

  // รายการเงินหัก (-)
  y += 62;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#dc2626';
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('รายการเงินหัก (-)', innerLeft, y);

  y += 50;
  const lateFormatted = `-฿${Number(lateVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  ctx.fillStyle = '#334155';
  ctx.font = '25px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`หักมาสาย (${lateMinutes} นาที)`, innerLeft, y);
  ctx.fillStyle = lateVal > 0 ? '#dc2626' : '#64748b';
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  drawRightTextSafe(ctx, lateFormatted, innerRight, y, 300);

  y += 50;
  const advFormatted = `-฿${Number(advanceVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  ctx.fillStyle = '#334155';
  ctx.font = '25px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('หักเบิกเงินล่วงหน้า (อนุมัติแล้ว)', innerLeft, y);
  ctx.fillStyle = advanceVal > 0 ? '#dc2626' : '#64748b';
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  drawRightTextSafe(ctx, advFormatted, innerRight, y, 300);

  // กล่องสรุปยอดรับสุทธิ (แยกสีตามวิธีจ่าย / สถานะทับซ้อน)
  y += 54;
  const netBoxH = 140;
  const boxColors = isCash
    ? { bg: '#eff6ff', stroke: '#2563eb', title: '#1e40af', sub: '#1d4ed8', val: '#1d4ed8' }
    : isCoveredByOther
    ? { bg: '#eef2ff', stroke: '#4f46e5', title: '#312e81', sub: '#4338ca', val: '#4338ca' }
    : isPartialOverlap
    ? { bg: '#fff7ed', stroke: '#ea580c', title: '#9a3412', sub: '#c2410c', val: '#c2410c' }
    : { bg: '#ecfdf5', stroke: '#15803d', title: '#065f46', sub: '#047857', val: '#15803d' };

  ctx.fillStyle = boxColors.bg;
  ctx.fillRect(innerLeft, y, innerWidth, netBoxH);
  ctx.strokeStyle = boxColors.stroke;
  ctx.lineWidth = 3;
  ctx.strokeRect(innerLeft, y, innerWidth, netBoxH);

  // วัดขนาดตัวเลขยอดสุทธิก่อน เพื่อกันข้อความด้านซ้ายชนกัน
  const netFormatted = `฿${Number(netVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  let netFontSize = 46;
  ctx.font = `bold ${netFontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  while (ctx.measureText(netFormatted).width > innerWidth - 380 && netFontSize > 28) {
    netFontSize -= 2;
    ctx.font = `bold ${netFontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  }
  const netTextW = ctx.measureText(netFormatted).width;
  const leftMaxW = Math.max(200, innerWidth - netTextW - 96);

  const overlapLabels = (overlapInfo?.overlapRecords || [])
    .map((r) => r.periodLabel)
    .filter(Boolean)
    .join(', ');

  ctx.textAlign = 'left';
  ctx.fillStyle = boxColors.title;
  ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    fitText(
      ctx,
      isPaid
        ? isCash
          ? 'ยอดรับสุทธิ (เงินสด)'
          : 'ยอดรับสุทธิ (โอนแล้ว)'
        : isCoveredByOther
        ? 'ยอดช่วงนี้ (จ่ายรอบอื่นแล้ว)'
        : isPartialOverlap
        ? 'ยอดช่วงนี้ (จ่ายบางส่วนแล้ว)'
        : 'ยอดรับสุทธิ',
      leftMaxW
    ),
    innerLeft + 34,
    y + 58
  );

  ctx.font = '22px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillStyle = boxColors.sub;
  const netSubText = isPaid
    ? isCash
      ? `ประจำเดือน ${selectedMonth}  •  วิธีจ่าย: เงินสด`
      : `ประจำเดือน ${selectedMonth}  •  วิธีจ่าย: โอนเงิน`
    : (isCoveredByOther || isPartialOverlap) && overlapLabels
    ? `รวม/ทับซ้อนกับรอบ: ${overlapLabels}`
    : `ประจำเดือน ${selectedMonth}`;
  ctx.fillText(fitText(ctx, netSubText, leftMaxW), innerLeft + 34, y + 98);

  ctx.font = `bold ${netFontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillStyle = boxColors.val;
  drawRightTextSafe(ctx, netFormatted, innerRight - 34, y + 86, innerWidth - 290);

  // วันที่ออกเอกสารด้านล่าง
  const footerStr = `ออกเอกสารเมื่อ: ${new Date().toLocaleString('th-TH')}`;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '21px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'left';
  const footerW = ctx.measureText(footerStr).width;
  ctx.fillText(footerStr, (width - footerW) / 2, height - cardMargin - 24);

  const safeName = (emp.name || 'Employee').replace(/\s+/g, '_');
  return {
    dataUrl: canvas.toDataURL('image/png'),
    fileName: `Payslip_${safeName}_${selectedMonth}.png`
  };
};

// วาดตารางเงินเดือนเสมือน Excel ลงบน Canvas และดาวน์โหลดเป็นรูปภาพ PNG ความละเอียดสูง
export const exportPayrollTableImage = async ({
  title,
  subtitle,
  headers,
  rows,
  footerRow,
  fileName = 'Payroll_Report.png'
}) => {
  const padding = 48;
  const headerAreaHeight = 126;
  const rowHeight = 60;
  const footerHeight = footerRow ? 68 : 0;

  const colWidths = headers.map((h, colIdx) => {
    if (colIdx === 0) return 78;
    if (colIdx === 1) return 270;
    return Math.max(160, String(h || '').length * 16 + 36);
  });

  const tableWidth = colWidths.reduce((a, b) => a + b, 0);
  const canvasWidth = tableWidth + padding * 2;
  const tableHeight = rowHeight * (rows.length + 1) + footerHeight;
  const canvasHeight = headerAreaHeight + tableHeight + padding * 2 + 36;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  ctx.fillStyle = '#15803d';
  ctx.fillRect(padding, padding, tableWidth, 102);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 27px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, title, tableWidth - 52), padding + 26, padding + 44);

  ctx.fillStyle = '#dcfce7';
  ctx.font = '20px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(fitText(ctx, subtitle, tableWidth - 52), padding + 26, padding + 78);

  const tableTop = padding + headerAreaHeight;

  let currentX = padding;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(padding, tableTop, tableWidth, rowHeight);

  headers.forEach((h, idx) => {
    const w = colWidths[idx];
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(currentX, tableTop, w, rowHeight);

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, sans-serif';
    if (h === 'สถานะ') {
      drawCenteredTextSafe(ctx, h, currentX, w, tableTop + 37, w - 24);
    } else if (idx <= 1) {
      ctx.textAlign = 'left';
      ctx.fillText(fitText(ctx, h, w - 24), currentX + 14, tableTop + 37);
    } else {
      drawRightTextSafe(ctx, h, currentX + w - 14, tableTop + 37, w - 24);
    }
    currentX += w;
  });

  rows.forEach((row, rIdx) => {
    const y = tableTop + rowHeight * (rIdx + 1);
    let x = padding;
    row.forEach((cell, cIdx) => {
      const w = colWidths[cIdx];
      const cellStr = String(cell ?? '-');
      const statusStyle = getStatusStyle(cellStr);

      ctx.fillStyle = statusStyle ? statusStyle.bg : rIdx % 2 === 0 ? '#ffffff' : '#f8fafc';
      ctx.fillRect(x, y, w, rowHeight);

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, rowHeight);

      if (statusStyle) {
        ctx.fillStyle = statusStyle.color;
        ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, sans-serif';
        drawCenteredTextSafe(ctx, cellStr, x, w, y + 37, w - 24);
      } else {
        ctx.fillStyle =
          cIdx === row.length - 1
            ? '#15803d'
            : cellStr.startsWith('-') && cellStr.length > 1
            ? '#dc2626'
            : cellStr.startsWith('+') && cellStr.length > 1
            ? '#15803d'
            : '#334155';
        ctx.font =
          cIdx === 1 || cIdx === row.length - 1
            ? 'bold 18px -apple-system, BlinkMacSystemFont, sans-serif'
            : '18px -apple-system, BlinkMacSystemFont, sans-serif';
        if (cIdx <= 1) {
          ctx.textAlign = 'left';
          ctx.fillText(fitText(ctx, cellStr, w - 24), x + 14, y + 37);
        } else {
          drawRightTextSafe(ctx, cellStr, x + w - 14, y + 37, w - 24);
        }
      }
      x += w;
    });
  });

  if (footerRow) {
    const fy = tableTop + rowHeight * (rows.length + 1);
    ctx.fillStyle = '#ecfdf5';
    ctx.fillRect(padding, fy, tableWidth, footerHeight);

    let fx = padding;
    footerRow.forEach((cell, cIdx) => {
      const w = colWidths[cIdx];
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 2;
      ctx.strokeRect(fx, fy, w, footerHeight);

      ctx.fillStyle = '#065f46';
      ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, sans-serif';
      const cellStr = String(cell ?? '');
      if (cIdx <= 1) {
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, cellStr, w - 24), fx + 14, fy + 42);
      } else {
        drawRightTextSafe(ctx, cellStr, fx + w - 14, fy + 42, w - 24);
      }
      fx += w;
    });
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '17px -apple-system, BlinkMacSystemFont, sans-serif';
  const printedAt = `สร้างรายงานเมื่อ: ${new Date().toLocaleString('th-TH')}`;
  drawRightTextSafe(ctx, printedAt, padding + tableWidth, canvasHeight - 14, tableWidth);

  await downloadDataUrl(canvas.toDataURL('image/png'), fileName);
};