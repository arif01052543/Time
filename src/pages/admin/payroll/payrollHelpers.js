// ฟังก์ชันคำนวณนาทีมาสาย (รองรับทั้งกะรายวันจากตารางกะ และเวลากะคงที่)
export const calculateLateMinutes = (entryTimeStr, shiftStartStr) => {
  if (!entryTimeStr || !shiftStartStr) return 0;
  const entryDate = new Date(entryTimeStr);
  if (isNaN(entryDate.getTime())) return 0;

  const [shiftHour, shiftMinute] = shiftStartStr.split(':').map(Number);
  const shiftDate = new Date(entryDate);
  shiftDate.setHours(shiftHour, shiftMinute, 0, 0);

  const diffMs = entryDate - shiftDate;
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  return diffMinutes > 0 ? diffMinutes : 0;
};

// คำนวณชั่วโมงทำงานจริงจากเวลาเข้า - เวลาออก (รองรับกะข้ามเที่ยงคืน)
export const calculateEntryHours = (entry) => {
  const inVal = entry.clock_in || entry.check_in || entry.in_time || entry.created_at;
  const outVal = entry.clock_out || entry.check_out || entry.out_time || entry.end_time;

  if (!inVal || !outVal) {
    return { hours: 0, isIncomplete: true };
  }

  const inDate = new Date(inVal);
  let outDate = new Date(outVal);

  if (isNaN(outDate.getTime()) && typeof outVal === 'string' && outVal.includes(':')) {
    const [h, m, s = 0] = outVal.split(':').map(Number);
    outDate = new Date(inDate);
    outDate.setHours(h, m, s, 0);
    if (outDate < inDate) {
      outDate.setDate(outDate.getDate() + 1);
    }
  }

  if (isNaN(inDate.getTime()) || isNaN(outDate.getTime())) {
    return { hours: 0, isIncomplete: true };
  }

  const diffMs = outDate - inDate;
  const hours = diffMs > 0 ? diffMs / (1000 * 60 * 60) : 0;
  return { hours, isIncomplete: false };
};

// แปลงวันที่เป็น YYYY-MM-DD ตามเวลาท้องถิ่น
export const toLocalDateStr = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 10);
};

// แปลงสตริง YYYY-MM-DD เป็นรูปแบบวันที่ไทยสั้นๆ โดยไม่คลาดเคลื่อนจาก Timezone
export const formatThaiDate = (dateStr) => {
  if (!dateStr) return '';
  const parts = String(dateStr).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return String(dateStr);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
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

// สร้างรูปภาพสลิป/ข้อมูลเงินเดือนของพนักงานรายบุคคล คืนค่าเป็น { dataUrl, fileName }
export const generateEmployeePayslipDataUrl = ({
  shopName = 'สาขาหลัก',
  emp,
  paidData,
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
  const grossVal = paidData ? paidData.grossAmount : emp.grossSalary || 0;
  const otVal = paidData ? paidData.otAmount || 0 : emp.otAmount || 0;
  const otCount = emp.otEntries?.length || 0;
  const lateVal = paidData ? paidData.latePenalty : emp.latePenalty || 0;
  const advanceVal = paidData ? paidData.advanceDeduction : emp.advanceDeduction || 0;
  const netVal = paidData ? paidData.finalNet : emp.netSalary || 0;
  const isPaid = Boolean(paidData);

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

  // ป้ายสถานะมุมขวาบน
  const badgeW = 216;
  const badgeH = 50;
  const badgeX = innerRight - badgeW;
  const badgeY = cardMargin + 32;
  ctx.fillStyle = isPaid ? '#bbf7d0' : '#fef3c7';
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);

  const badgeLabel = isPaid ? '✓ โอนจ่ายแล้ว' : 'รอโอนจ่าย';
  ctx.fillStyle = isPaid ? '#14532d' : '#92400e';
  ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'left';
  const badgeTextW = ctx.measureText(badgeLabel).width;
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
    fitText(ctx, `${emp.name} (${emp.position || 'พนักงาน'})`, innerWidth),
    innerLeft,
    y + 46
  );

  ctx.fillStyle = '#475569';
  ctx.font = '23px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    fitText(
      ctx,
      `ประเภท: ${isPartTime ? 'พาร์ทไทม์ (รายชั่วโมง)' : 'ประจำ (รายวัน)'}  |  อัตราค่าจ้าง: ฿${emp.salary_rate}/${isPartTime ? 'ชม.' : 'วัน'}`,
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
    isPartTime ? `${emp.hoursWorked} ชม. (${emp.daysWorked} วัน)` : `${emp.daysWorked} วัน`,
    innerLeft + 32,
    y + 84
  );
  ctx.fillStyle = emp.lateMinutes > 0 ? '#ea580c' : '#0f172a';
  ctx.fillText(`${emp.lateMinutes} นาที (฿${emp.late_penalty_rate || 0}/นาที)`, midX + 24, y + 84);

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
        ? `ค่าจ้างพื้นฐาน (${emp.hoursWorked} ชม. × ฿${emp.salary_rate})`
        : `ค่าจ้างพื้นฐาน (${emp.daysWorked} วัน × ฿${emp.salary_rate})`,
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
  ctx.fillText(`หักมาสาย (${emp.lateMinutes} นาที)`, innerLeft, y);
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

  // กล่องสรุปยอดรับสุทธิ
  y += 54;
  const netBoxH = 140;
  ctx.fillStyle = '#ecfdf5';
  ctx.fillRect(innerLeft, y, innerWidth, netBoxH);
  ctx.strokeStyle = '#15803d';
  ctx.lineWidth = 3;
  ctx.strokeRect(innerLeft, y, innerWidth, netBoxH);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#065f46';
  ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('ยอดรับสุทธิ', innerLeft + 34, y + 58);
  ctx.font = '23px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillStyle = '#047857';
  ctx.fillText(`ประจำเดือน ${selectedMonth}`, innerLeft + 34, y + 98);

  const netFormatted = `฿${Number(netVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  let netFontSize = 46;
  ctx.font = `bold ${netFontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  while (ctx.measureText(netFormatted).width > innerWidth - 310 && netFontSize > 28) {
    netFontSize -= 2;
    ctx.font = `bold ${netFontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
  }
  ctx.fillStyle = '#15803d';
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
    return Math.max(160, h.length * 16 + 36);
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
  ctx.fillText(title, padding + 26, padding + 44);

  ctx.fillStyle = '#dcfce7';
  ctx.font = '20px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(subtitle, padding + 26, padding + 78);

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
    if (idx <= 1) {
      ctx.textAlign = 'left';
      ctx.fillText(h, currentX + 14, tableTop + 37);
    } else {
      drawRightTextSafe(ctx, h, currentX + w - 14, tableTop + 37, w - 24);
    }
    currentX += w;
  });

  rows.forEach((row, rIdx) => {
    const y = tableTop + rowHeight * (rIdx + 1);
    ctx.fillStyle = rIdx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(padding, y, tableWidth, rowHeight);

    let x = padding;
    row.forEach((cell, cIdx) => {
      const w = colWidths[cIdx];
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, rowHeight);

      const cellStr = String(cell ?? '-');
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
        ctx.fillText(cellStr, fx + 14, fy + 42);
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