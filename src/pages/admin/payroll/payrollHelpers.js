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
  
  // สั่งดาวน์โหลดไฟล์รูปภาพจาก Data URL
  export const downloadDataUrl = (dataUrl, fileName) => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.download = fileName;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  
  // สร้างรูปภาพสลิป/ข้อมูลเงินเดือนของพนักงานรายบุคคล คืนค่าเป็น { dataUrl, fileName } เพื่อแสดงตัวอย่างก่อนบันทึก
  export const generateEmployeePayslipDataUrl = ({
    shopName = 'สาขาหลัก',
    emp,
    paidData,
    periodText,
    selectedMonth
  }) => {
    if (!emp) return null;
  
    const scale = 2;
    const width = 460;
    const height = 560;
    const pad = 28;
  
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
  
    // พื้นหลังการ์ด
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);
  
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(14, 14, width - 28, height - 28);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.strokeRect(14, 14, width - 28, height - 28);
  
    // Header สีเขียว
    ctx.fillStyle = '#15803d';
    ctx.fillRect(14, 14, width - 28, 86);
  
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('ใบแจ้งรายละเอียดเงินเดือน', pad + 6, 48);
  
    ctx.fillStyle = '#dcfce7';
    ctx.font = '12px sans-serif';
    ctx.fillText(`ร้าน: ${shopName}  |  รอบ: ${periodText}`, pad + 6, 72);
  
    // ป้ายสถานะมุมขวาบน
    ctx.fillStyle = isPaid ? '#bbf7d0' : '#fef3c7';
    ctx.fillRect(width - 116, 28, 86, 24);
    ctx.fillStyle = isPaid ? '#14532d' : '#92400e';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isPaid ? '✓ โอนจ่ายแล้ว' : 'รอโอนจ่าย', width - 73, 44);
  
    // ข้อมูลพนักงาน
    let y = 130;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = '11px sans-serif';
    ctx.fillText('ชื่อพนักงาน', pad + 6, y);
  
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`${emp.name} (${emp.position || 'พนักงาน'})`, pad + 6, y + 22);
  
    ctx.fillStyle = '#475569';
    ctx.font = '12px sans-serif';
    ctx.fillText(
      `ประเภท: ${isPartTime ? 'พาร์ทไทม์ (รายชั่วโมง)' : 'ประจำ (รายวัน)'}  |  อัตราค่าจ้าง: ฿${emp.salary_rate}/${isPartTime ? 'ชม.' : 'วัน'}`,
      pad + 6,
      y + 42
    );
  
    // เส้นคั่น
    y += 58;
    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(pad + 6, y);
    ctx.lineTo(width - pad - 6, y);
    ctx.stroke();
  
    // กล่องสรุปเวลาทำงาน
    y += 16;
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(pad + 6, y, width - (pad + 6) * 2, 54);
  
    ctx.fillStyle = '#475569';
    ctx.font = '11px sans-serif';
    ctx.fillText(isPartTime ? 'เวลาทำงานรวม' : 'จำนวนวันทำงาน', pad + 20, y + 20);
    ctx.fillText('เวลามาสายสะสม', width / 2 + 12, y + 20);
  
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(
      isPartTime ? `${emp.hoursWorked} ชม. (${emp.daysWorked} วัน)` : `${emp.daysWorked} วัน`,
      pad + 20,
      y + 40
    );
    ctx.fillStyle = emp.lateMinutes > 0 ? '#ea580c' : '#0f172a';
    ctx.fillText(`${emp.lateMinutes} นาที (฿${emp.late_penalty_rate || 0}/นาที)`, width / 2 + 12, y + 40);
  
    // รายการเงินได้ (+)
    y += 78;
    ctx.fillStyle = '#15803d';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('รายการเงินได้ (+)', pad + 6, y);
  
    y += 24;
    ctx.fillStyle = '#334155';
    ctx.font = '12px sans-serif';
    ctx.fillText(
      isPartTime
        ? `ค่าจ้างพื้นฐาน (${emp.hoursWorked} ชม. × ฿${emp.salary_rate})`
        : `ค่าจ้างพื้นฐาน (${emp.daysWorked} วัน × ฿${emp.salary_rate})`,
      pad + 6,
      y
    );
    ctx.textAlign = 'right';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`฿${Number(grossVal).toFixed(2)}`, width - pad - 6, y);
  
    // รายการเงินหัก (-)
    y += 30;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#dc2626';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('รายการเงินหัก (-)', pad + 6, y);
  
    y += 24;
    ctx.fillStyle = '#334155';
    ctx.font = '12px sans-serif';
    ctx.fillText(`หักมาสาย (${emp.lateMinutes} นาที)`, pad + 6, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = lateVal > 0 ? '#dc2626' : '#64748b';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`-฿${Number(lateVal).toFixed(2)}`, width - pad - 6, y);
  
    y += 24;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = '12px sans-serif';
    ctx.fillText('หักเบิกเงินล่วงหน้า (อนุมัติแล้ว)', pad + 6, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = advanceVal > 0 ? '#dc2626' : '#64748b';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`-฿${Number(advanceVal).toFixed(2)}`, width - pad - 6, y);
  
    // กล่องสรุปยอดรับสุทธิ
    y += 28;
    ctx.fillStyle = '#ecfdf5';
    ctx.fillRect(pad + 6, y, width - (pad + 6) * 2, 68);
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad + 6, y, width - (pad + 6) * 2, 68);
  
    ctx.textAlign = 'left';
    ctx.fillStyle = '#065f46';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('ยอดรับสุทธิ', pad + 20, y + 28);
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#047857';
    ctx.fillText(`ประจำเดือน ${selectedMonth}`, pad + 20, y + 48);
  
    ctx.textAlign = 'right';
    ctx.fillStyle = '#15803d';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(
      `฿${Number(netVal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      width - pad - 20,
      y + 42
    );
  
    // วันที่ออกเอกสารด้านล่าง
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px sans-serif';
    ctx.fillText(`ออกเอกสารเมื่อ: ${new Date().toLocaleString('th-TH')}`, width / 2, height - 24);
  
    const safeName = (emp.name || 'Employee').replace(/\s+/g, '_');
    return {
      dataUrl: canvas.toDataURL('image/png'),
      fileName: `Payslip_${safeName}_${selectedMonth}.png`
    };
  };
  
  // วาดตารางเงินเดือนเสมือน Excel ลงบน Canvas และดาวน์โหลดเป็นรูปภาพ PNG ความละเอียดสูง
  export const exportPayrollTableImage = ({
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
  
    downloadDataUrl(canvas.toDataURL('image/png'), fileName);
  };