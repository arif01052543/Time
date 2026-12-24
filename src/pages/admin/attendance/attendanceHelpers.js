export const PAGE_SIZE = 15;

export const getLocalTodayStr = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const formatTime = (isoStr) => {
  if (!isoStr) return '--:--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const formatThaiDate = (dateStr) => {
  if (typeof dateStr !== 'string') return '-';
  const clean = dateStr.trim();
  if (!clean) return '-';

  let dateObj = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-').map(Number);
    const parsed = new Date(y, m - 1, d);
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getFullYear() === y &&
      parsed.getMonth() === m - 1 &&
      parsed.getDate() === d
    ) {
      dateObj = parsed;
    }
  } else if (clean.includes('T')) {
    const parsed = new Date(clean);
    if (!Number.isNaN(parsed.getTime())) {
      dateObj = parsed;
    }
  }

  if (!dateObj) return '-';
  return dateObj.toLocaleDateString('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: '2-digit'
  });
};

// แปลง ISO String เป็น HH:mm สำหรับ input[type="time"]
export const toInputTime = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// สร้าง ISO Timestamp จากวันที่ + เวลา HH:mm หรือ HH:mm:ss (รองรับกะข้ามเที่ยงคืน)
export const buildLocalDateTimeIso = (dateStr, timeStr, baseInTimeStr = null) => {
  if (typeof dateStr !== 'string' || typeof timeStr !== 'string') return null;
  const datePart = dateStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;

  const [y, m, d] = datePart.split('-').map(Number);
  const timeMatch = timeStr.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!timeMatch) return null;

  const hh = Number(timeMatch[1]);
  const mm = Number(timeMatch[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;

  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }

  if (typeof baseInTimeStr === 'string') {
    const inMatch = baseInTimeStr.trim().match(/^(\d{1,2}):(\d{2})/);
    if (inMatch) {
      const inH = Number(inMatch[1]);
      const inM = Number(inMatch[2]);
      if (inH >= 0 && inH <= 23 && inM >= 0 && inM <= 59 && hh * 60 + mm < inH * 60 + inM) {
        dt.setDate(dt.getDate() + 1);
      }
    }
  }
  return dt.toISOString();
};

// จัดกลุ่มรายการรายเดือนตามวันที่
export const groupRecordsByDate = (records) =>
  (Array.isArray(records) ? records : []).reduce((acc, rec) => {
    if (!rec) return acc;
    const key = rec.workDate || 'unknown';
    if (!acc[key]) acc[key] = [];
    acc[key].push(rec);
    return acc;
  }, {});

// กรองและนับจำนวนแท็บสำหรับโหมดรายวัน (นับจากข้อมูลที่กรองคำค้นหาแล้ว)
export const filterDailyEmployees = (employees, searchQuery, filterStatus) => {
  const safeEmployees = Array.isArray(employees) ? employees : [];
  const q = (searchQuery || '').trim().toLowerCase();
  const baseEmployees = q
    ? safeEmployees.filter((emp) => (emp?.name || '').toLowerCase().includes(q))
    : safeEmployees;

  const counts = {
    all: baseEmployees.length,
    present: baseEmployees.filter((e) => e.attendanceStatus === 'present').length,
    late: baseEmployees.filter((e) => e.attendanceStatus === 'late').length,
    onLeave: baseEmployees.filter((e) => e.attendanceStatus === 'on_leave').length,
    absent: baseEmployees.filter((e) => e.attendanceStatus === 'absent').length
  };

  const filteredEmployees =
    filterStatus === 'all'
      ? baseEmployees
      : baseEmployees.filter((emp) => emp.attendanceStatus === filterStatus);

  return { baseEmployees, filteredEmployees, counts };
};

// กรองและนับจำนวนแท็บสำหรับโหมดรายเดือน (นับจากพนักงานที่เลือก + คำค้นหา ก่อนกรองสถานะ)
export const filterMonthlyRecords = (records, selectedEmpFilter, searchQuery, filterStatus) => {
  const safeRecords = Array.isArray(records) ? records : [];
  const q = (searchQuery || '').trim().toLowerCase();
  const baseRecords = safeRecords.filter((rec) => {
    if (!rec) return false;
    if (selectedEmpFilter && selectedEmpFilter !== 'all' && rec.user_id !== selectedEmpFilter) return false;
    if (q && !(rec.empName || '').toLowerCase().includes(q)) return false;
    return true;
  });

  const counts = {
    all: baseRecords.length,
    present: baseRecords.filter((r) => r.attendanceStatus === 'present').length,
    late: baseRecords.filter((r) => r.attendanceStatus === 'late').length
  };

  const filteredRecords = baseRecords.filter((rec) => {
    if (filterStatus === 'present') return rec.attendanceStatus === 'present';
    if (filterStatus === 'late') return rec.attendanceStatus === 'late';
    return true;
  });

  return { baseRecords, filteredRecords, counts };
};