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

    // Fallback สุดท้ายกรณีติด CORS หรือข้อจำกัดเบราว์เซอร์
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

// สร้างรูปภาพสลิป/ข้อมูลเงินเดือนของพนักงานรายบุคคล คืนค่าเป็น { dataUrl, fileName }
export const generateEmployeePayslipDataUrl = ({
  shopName = 'สาขาหลัก',
  emp,
  paidData,
  periodText,
  selectedMonth
}) => {
  if (!emp) return null;

  const scale = 2;
  const width = 620;
  const height = 620;
  const cardMargin = 20;
  const innerLeft = cardMargin + 26;
  const innerRight = width - cardMargin - 26;
  const innerWidth = innerRight - innerLeft;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const isPartTime = emp.employment_type === 'part_time';
  const grossVal = paidData ? paidData.grossAmount : emp.grossSalary || 0;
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
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cardMargin, cardMargin, width - cardMargin * 2, height - cardMargin * 2);

  // Header สีเขียว
  const headerHeight = 96;
  ctx.fillStyle = '#15803d';
  ctx.fillRect(cardMargin, cardMargin, width - cardMargin * 2, headerHeight);

  // ป้ายสถานะมุมขวาบน (อยู่ในกรอบ innerRight พอดี)
  const badgeW = 114;
  const badgeH = 28;
  const badgeX = innerRight - badgeW;
  const badgeY = cardMargin + 18;
  ctx.fillStyle = isPaid ? '#bbf7d0' : '#fef3c7';
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = isPaid ? '#14532d' : '#92400e';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isPaid ? '✓ โอนจ่ายแล้ว' : 'รอโอนจ่าย', badgeX + badgeW / 2, badgeY + 19);

  // ชื่อเอกสาร & ร้าน (เว้นระยะไม่ให้ชนป้ายสถานะ)
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 21px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    fitText(ctx, 'ใบแจ้งรายละเอียดเงินเดือน', innerWidth - badgeW - 16),
    innerLeft,
    cardMargin + 39
  );

  ctx.fillStyle = '#dcfce7';
  ctx.font = '13px sans-serif';
  ctx.fillText(
    fitText(ctx, `ร้าน: ${shopName}  |  รอบ: ${periodText}`, innerWidth),
    innerLeft,
    cardMargin + 68
  );

  // ข้อมูลพนักงาน
  let y = cardMargin + headerHeight + 32;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = '13px sans-serif';
  ctx.fillText('ชื่อพนักงาน', innerLeft, y);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText(
    fitText(ctx, `${emp.name} (${emp.position || 'พนักงาน'})`, innerWidth),
    innerLeft,
    y + 26
  );

  ctx.fillStyle = '#475569';
  ctx.font = '13px sans-serif';
  ctx.fillText(
    fitText(
      ctx,
      `ประเภท: ${isPartTime ? 'พาร์ทไทม์ (รายชั่วโมง)' : 'ประจำ (รายวัน)'}  |  อัตราค่าจ้าง: ฿${emp.salary_rate}/${isPartTime ? 'ชม.' : 'วัน'}`,
      innerWidth
    ),
    innerLeft,
    y + 50
  );

  // เส้นคั่น
  y += 68;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerLeft, y);
  ctx.lineTo(innerRight, y);
  ctx.stroke();

  // กล่องสรุปเวลาทำงาน
  y += 18;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(innerLeft, y, innerWidth, 64);

  const midX = innerLeft + innerWidth / 2;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = '12px sans-serif';
  ctx.fillText(isPartTime ? 'เวลาทำงานรวม' : 'จำนวนวันทำงาน', innerLeft + 18, y + 23);
  ctx.fillText('เวลามาสายสะสม', midX + 14, y + 23);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(
    isPartTime ? `${emp.hoursWorked} ชม. (${emp.daysWorked} วัน)` : `${emp.daysWorked} วัน`,
    innerLeft + 18,
    y + 47
  );
  ctx.fillStyle = emp.lateMinutes > 0 ? '#ea580c' : '#0f172a';
  ctx.fillText(`${emp.lateMinutes} นาที (฿${emp.late_penalty_rate || 0}/นาที)`, midX + 14, y + 47);

  // รายการเงินได้ (+)
  y += 92;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#15803d';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('รายการเงินได้ (+)', innerLeft, y);

  y += 28;
  ctx.fillStyle = '#334155';
  ctx.font = '14px sans-serif';
  ctx.fillText(
    fitText(
      ctx,
      isPartTime
        ? `ค่าจ้างพื้นฐาน (${emp.hoursWorked} ชม. × ฿${emp.salary_rate})`
        : `ค่าจ้างพื้นฐาน (${emp.daysWorked} วัน × ฿${emp.salary_rate})`,
      innerWidth - 150
    ),
    innerLeft,
    y
  );
  ctx.textAlign = 'right';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(
    `฿${Number(grossVal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    innerRight,
    y
  );

  // รายการเงินหัก (-)
  y += 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#dc2626';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('รายการเงินหัก (-)', innerLeft, y);

  y += 28;
  ctx.fillStyle = '#334155';
  ctx.font = '14px sans-serif';
  ctx.fillText(`หักมาสาย (${emp.lateMinutes} นาที)`, innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = lateVal > 0 ? '#dc2626' : '#64748b';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(
    `-฿${Number(lateVal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    innerRight,
    y
  );

  y += 28;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = '14px sans-serif';
  ctx.fillText('หักเบิกเงินล่วงหน้า (อนุมัติแล้ว)', innerLeft, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = advanceVal > 0 ? '#dc2626' : '#64748b';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(
    `-฿${Number(advanceVal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    innerRight,
    y
  );

  // กล่องสรุปยอดรับสุทธิ
  y += 30;
  const netBoxH = 78;
  ctx.fillStyle = '#ecfdf5';
  ctx.fillRect(innerLeft, y, innerWidth, netBoxH);
  ctx.strokeStyle = '#15803d';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(innerLeft, y, innerWidth, netBoxH);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#065f46';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('ยอดรับสุทธิ', innerLeft + 20, y + 32);
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#047857';
  ctx.fillText(`ประจำเดือน ${selectedMonth}`, innerLeft + 20, y + 54);

  // ปรับขนาดตัวเลขยอดสุทธิอัตโนมัติถ้ายอดหลักแสน/ล้าน เพื่อไม่ให้ล้นกรอบขวาเด็ดขาด
  const netFormatted = `฿${Number(netVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
  let netFontSize = 26;
  ctx.font = `bold ${netFontSize}px sans-serif`;
  while (ctx.measureText(netFormatted).width > innerWidth - 170 && netFontSize > 16) {
    netFontSize -= 1;
    ctx.font = `bold ${netFontSize}px sans-serif`;
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#15803d';
  ctx.fillText(netFormatted, innerRight - 20, y + 48);

  // วันที่ออกเอกสารด้านล่าง
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '12px sans-serif';
  ctx.fillText(`ออกเอกสารเมื่อ: ${new Date().toLocaleString('th-TH')}`, width / 2, height - cardMargin - 14);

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
  const scale = 2;
  const padding = 32;
  const headerAreaHeight = 84;
  const rowHeight = 40;
  const footerHeight = footerRow ? 46 : 0;

  const colWidths = headers.map((h, colIdx) => {
    if (colIdx === 0) return 52;
    if (colIdx === 1) return 180;
    return Math.max(105, h.length * 11 + 24);
  });

  const tableWidth = colWidths.reduce((a, b) => a + b, 0);
  const canvasWidth = tableWidth + padding * 2;
  const tableHeight = rowHeight * (rows.length + 1) + footerHeight;
  const canvasHeight = headerAreaHeight + tableHeight + padding * 2 + 24;

  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth * scale;
  canvas.height = canvasHeight * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  ctx.fillStyle = '#15803d';
  ctx.fillRect(padding, padding, tableWidth, 68);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(title, padding + 18, padding + 29);

  ctx.fillStyle = '#dcfce7';
  ctx.font = '13px sans-serif';
  ctx.fillText(subtitle, padding + 18, padding + 51);

  const tableTop = padding + headerAreaHeight;

  let currentX = padding;
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(padding, tableTop, tableWidth, rowHeight);

  headers.forEach((h, idx) => {
    const w = colWidths[idx];
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.strokeRect(currentX, tableTop, w, rowHeight);

    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = idx <= 1 ? 'left' : 'right';
    const textX = idx <= 1 ? currentX + 10 : currentX + w - 10;
    ctx.fillText(h, textX, tableTop + 25);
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
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, rowHeight);

      const cellStr = String(cell ?? '-');
      ctx.fillStyle =
        cIdx === row.length - 1
          ? '#15803d'
          : cellStr.startsWith('-') && cellStr.length > 1
          ? '#dc2626'
          : '#334155';
      ctx.font = cIdx === 1 || cIdx === row.length - 1 ? 'bold 12px sans-serif' : '12px sans-serif';
      ctx.textAlign = cIdx <= 1 ? 'left' : 'right';
      const textX = cIdx <= 1 ? x + 10 : x + w - 10;
      ctx.fillText(cellStr, textX, y + 25);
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
      ctx.lineWidth = 1.2;
      ctx.strokeRect(fx, fy, w, footerHeight);

      ctx.fillStyle = '#065f46';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = cIdx <= 1 ? 'left' : 'right';
      const textX = cIdx <= 1 ? fx + 10 : fx + w - 10;
      ctx.fillText(String(cell ?? ''), textX, fy + 28);
      fx += w;
    });
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'right';
  const printedAt = new Date().toLocaleString('th-TH');
  ctx.fillText(`สร้างรายงานเมื่อ: ${printedAt}`, padding + tableWidth, canvasHeight - 10);

  await downloadDataUrl(canvas.toDataURL('image/png'), fileName);
};