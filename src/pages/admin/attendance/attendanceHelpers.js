export const PAGE_SIZE = 15;

export const getLocalTodayStr = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().split('T')[0];
};

export const formatTime = (isoStr) => {
  if (!isoStr) return '--:--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const formatThaiDate = (dateStr) => {
  if (!dateStr || !dateStr.includes('-')) return '-';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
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

// สร้าง ISO Timestamp จากวันที่ + เวลา HH:mm (รองรับกะข้ามเที่ยงคืน)
export const buildLocalDateTimeIso = (dateStr, timeStr, baseInTimeStr = null) => {
  if (!dateStr || !timeStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);

  if (baseInTimeStr) {
    const [inH, inM] = baseInTimeStr.split(':').map(Number);
    if (hh * 60 + mm < inH * 60 + inM) {
      dt.setDate(dt.getDate() + 1);
    }
  }
  return dt.toISOString();
};

// จัดกลุ่มรายการรายเดือนตามวันที่
export const groupRecordsByDate = (records) =>
  records.reduce((acc, rec) => {
    const key = rec.workDate || 'unknown';
    if (!acc[key]) acc[key] = [];
    acc[key].push(rec);
    return acc;
  }, {});

// กรองและนับจำนวนแท็บสำหรับโหมดรายวัน (นับจากข้อมูลที่กรองคำค้นหาแล้ว)
export const filterDailyEmployees = (employees, searchQuery, filterStatus) => {
  const q = (searchQuery || '').trim().toLowerCase();
  const baseEmployees = q
    ? employees.filter((emp) => (emp.name || '').toLowerCase().includes(q))
    : employees;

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
  const q = (searchQuery || '').trim().toLowerCase();
  const baseRecords = records.filter((rec) => {
    if (selectedEmpFilter !== 'all' && rec.user_id !== selectedEmpFilter) return false;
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