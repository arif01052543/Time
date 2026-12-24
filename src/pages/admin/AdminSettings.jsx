import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId, getSessionToken } from '../../services/supabaseClient';
import {
  ArrowLeft, Store, Clock, MapPin, Search,
  Locate, Save, CheckCircle2, RotateCcw,
  Home, Users, Calculator, Settings,
  ShieldCheck, Lock, User, Key, AlertCircle, Camera,
  Trash2, ShieldAlert, Calendar
} from 'lucide-react';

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

export default function AdminSettings({ currentUser, selectedBranch, onBack, onTabChange, onBranchUpdated }) {
  const getLocalMonthStr = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 7);
  };

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [popupModal, setPopupModal] = useState({
    show: false,
    title: '',
    message: ''
  });

  // State ข้อมูลตั้งค่าสาขา
  const [shopName, setShopName] = useState('ร้านตัวอย่าง สาขา1');
  const [workStart, setWorkStart] = useState('16:00');
  const [workEnd, setWorkEnd] = useState('00:00');
  const [offDay, setOffDay] = useState('ไม่มีวันหยุด');
  const [latitude, setLatitude] = useState(6.8202259);
  const [longitude, setLongitude] = useState(101.2804537);
  const [radiusMeters, setRadiusMeters] = useState(100);
  const [requireCheckinPhoto, setRequireCheckinPhoto] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // State บัญชีผู้ดูแลระบบ
  const [adminUsername, setAdminUsername] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [accountError, setAccountError] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);

  // State โซนล้างข้อมูลร้านค้า (Danger Zone - พับเก็บไว้เป็นค่าเริ่มต้น)
  const [showDangerZone, setShowDangerZone] = useState(false);
  const [resetScope, setResetScope] = useState('monthly'); // 'monthly' | 'all'
  const [resetMonth, setResetMonth] = useState(getLocalMonthStr);
  const [resetTargets, setResetTargets] = useState({
    time_entries: true,
    employee_schedules: false,
    leaves: false,
    advances: false,
    shift_transfers: false,
    payrolls: false
  });
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [isResettingData, setIsResettingData] = useState(false);

  useEffect(() => {
    if (selectedBranch?.id) {
      setActiveShopId(selectedBranch.id);
    }
    fetchShopSettings();
  }, [selectedBranch?.id]);

  useEffect(() => {
    if (currentUser) {
      setAdminUsername(currentUser.name || currentUser.id_card_last4 || '');
    }
  }, [currentUser?.id, currentUser?.name, currentUser?.id_card_last4]);

  const fetchShopSettings = async () => {
    setLoading(true);
    try {
      if (!selectedBranch?.id) return;
      const { data, error } = await supabase
        .from('shops')
        .select('*')
        .eq('id', selectedBranch.id)
        .single();

      if (error && error.code !== 'PGRST116') throw error;

      if (data) {
        setShopName(data.shop_name || selectedBranch.shop_name || 'ร้านตัวอย่าง สาขา1');
        setWorkStart(normalizeTimeHHmm(data.default_work_start, '16:00'));
        setWorkEnd(normalizeTimeHHmm(data.default_work_end, '00:00'));
        setOffDay(normalizeOffDayFull(data.default_off_day));
        setLatitude(data.latitude || 6.8202259);
        setLongitude(data.longitude || 101.2804537);
        setRadiusMeters(data.radius_meters || 100);
        setRequireCheckinPhoto(Boolean(data.require_checkin_photo));
      }
    } catch (err) {
      console.error('Error fetching shop settings:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      alert('อุปกรณ์ของคุณไม่รองรับการดึงพิกัด GPS');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(Number(pos.coords.latitude.toFixed(7)));
        setLongitude(Number(pos.coords.longitude.toFixed(7)));
      },
      () => {
        alert('ไม่สามารถดึงพิกัด GPS ได้ โปรดเปิดสิทธิ์ Location บนอุปกรณ์ของคุณ');
      },
      { enableHighAccuracy: true }
    );
  };

  const handleResetLocation = () => {
    setLatitude('');
    setLongitude('');
  };

  const handleSearchLocation = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;

    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}`
      );
      const data = await res.json();
      if (data && data.length > 0) {
        setLatitude(Number(parseFloat(data[0].lat).toFixed(7)));
        setLongitude(Number(parseFloat(data[0].lon).toFixed(7)));
      } else {
        alert('ไม่พบสถานที่ที่ค้นหา โปรดระบุชื่อให้ชัดเจนขึ้น');
      }
    } catch {
      alert('เกิดข้อผิดพลาดในการค้นหาพิกัด');
    }
  };

  // บันทึกการตั้งค่าสาขาลง Supabase + ซิงก์เวลากะคงที่ให้พนักงาน
  const handleSaveSettings = async () => {
    const shopId = selectedBranch?.id;
    if (!shopId) {
      alert('ไม่พบรหัสสาขา ไม่สามารถบันทึกการตั้งค่าได้');
      return;
    }

    setSaving(true);
    try {
      const cleanStart = normalizeTimeHHmm(workStart, '16:00');
      const cleanEnd = normalizeTimeHHmm(workEnd, '00:00');
      const fullOffDay = normalizeOffDayFull(offDay);
      const shortOffDay = normalizeOffDayShort(offDay);

      const payload = {
        shop_name: shopName,
        default_work_start: cleanStart,
        default_work_end: cleanEnd,
        default_off_day: fullOffDay,
        latitude: parseFloat(latitude) || 0,
        longitude: parseFloat(longitude) || 0,
        radius_meters: parseFloat(radiusMeters) || 100,
        require_checkin_photo: requireCheckinPhoto
      };

      setActiveShopId(shopId);
      const { error } = await supabase
        .from('shops')
        .update(payload)
        .eq('id', shopId);
      if (error) throw error;

      // ซิงก์เวลาทำงานมาตรฐานให้พนักงานโหมด "กะคงที่" ในร้านด้วย (users.off_day เก็บแบบไม่มีคำว่า "วัน")
      const { error: syncError } = await supabase
        .from('users')
        .update({
          work_start: cleanStart,
          work_end: cleanEnd,
          off_day: shortOffDay
        })
        .eq('shop_id', shopId)
        .eq('role', 'employee')
        .eq('is_flexible_shift', false);
      if (syncError) throw syncError;

      setWorkStart(cleanStart);
      setWorkEnd(cleanEnd);
      setOffDay(fullOffDay);

      if (onBranchUpdated) {
        onBranchUpdated({ ...selectedBranch, ...payload });
      }

      setPopupModal({
        show: true,
        title: 'บันทึกสำเร็จ!',
        message: 'บันทึกข้อมูลการตั้งค่าร้าน เวลาทำงาน พิกัด GPS และระบบกล้องเช็คอินเรียบร้อยแล้ว'
      });
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการบันทึกการตั้งค่า: ' + err.message);
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAccountCredentials = async (e) => {
    e.preventDefault();
    setAccountError('');

    const token = getSessionToken('admin');
    if (!token) {
      setAccountError('เซสชันหมดอายุ กรุณาออกจากระบบและเข้าสู่ระบบใหม่อีกครั้ง');
      return;
    }

    const cleanUsername = adminUsername.trim();
    const cleanCurrentPin = currentPin.trim();
    const cleanNewPin = newPin.trim();

    if (!cleanUsername) {
      setAccountError('กรุณากรอกชื่อผู้ใช้งาน');
      return;
    }

    if (cleanNewPin) {
      if (!cleanCurrentPin) {
        setAccountError('กรุณากรอกรหัสผ่านปัจจุบันเพื่อยืนยันการเปลี่ยนรหัสผ่าน');
        return;
      }

      const hasLetter = /[a-zA-Z]/.test(cleanNewPin);
      const hasNumber = /[0-9]/.test(cleanNewPin);
      if (cleanNewPin.length < 6 || !hasLetter || !hasNumber) {
        setAccountError('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร และต้องมีทั้งตัวอักษรภาษาอังกฤษปนกับตัวเลข (เช่น shop123)');
        return;
      }

      if (cleanNewPin !== confirmPin.trim()) {
        setAccountError('รหัสผ่านใหม่และการยืนยันรหัสผ่านไม่ตรงกัน');
        return;
      }
    }

    setSavingAccount(true);
    try {
      const { error } = await supabase.rpc('update_admin_account', {
        p_session_token: token,
        p_new_username: cleanUsername,
        p_current_pin: cleanNewPin ? cleanCurrentPin : null,
        p_new_pin: cleanNewPin || null
      });

      if (error) throw error;

      // อัปเดตเฉพาะชื่อผู้ใช้ที่จำไว้ในเครื่อง (ไม่เก็บรหัสผ่านจริง)
      try {
        const savedRaw = localStorage.getItem('timetrack_admin_remember_creds');
        if (savedRaw) {
          localStorage.setItem(
            'timetrack_admin_remember_creds',
            JSON.stringify({ username: cleanUsername })
          );
        }
      } catch {}

      setAdminUsername(cleanUsername);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');

      setPopupModal({
        show: true,
        title: 'บันทึกสำเร็จ!',
        message: cleanNewPin
          ? 'อัปเดตชื่อผู้ใช้งานและรหัสผ่านใหม่เรียบร้อยแล้ว (อุปกรณ์อื่นจะต้องเข้าสู่ระบบใหม่)'
          : 'อัปเดตชื่อผู้ใช้งานเรียบร้อยแล้ว'
      });
    } catch (err) {
      setAccountError(err?.message || 'เกิดข้อผิดพลาดในการอัปเดตบัญชี');
    } finally {
      setSavingAccount(false);
    }
  };

  const toggleResetTarget = (key) => {
    setResetTargets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hasNewPin = Boolean(newPin.trim());
  const selectedTargetCount = Object.values(resetTargets).filter(Boolean).length;
  const canExecuteReset =
    selectedBranch?.id &&
    selectedTargetCount > 0 &&
    resetConfirmText.trim().toUpperCase() === 'RESET' &&
    !isResettingData;

  // ล้างข้อมูลการทำงานของร้านค้า (ล็อก shop_id และนับจำนวนรายการที่ลบจริง)
  const handleResetShopData = async (e) => {
    e.preventDefault();
    const shopId = selectedBranch?.id;
    if (!shopId || !canExecuteReset) return;

    setIsResettingData(true);
    setActiveShopId(shopId);

    try {
      const [y, m] = (resetMonth || getLocalMonthStr()).split('-').map(Number);
      const startOfMonthIso = new Date(y, m - 1, 1, 0, 0, 0, 0).toISOString();
      const endOfMonthIso = new Date(y, m, 0, 23, 59, 59, 999).toISOString();

      const lastDayNum = new Date(y, m, 0).getDate();
      const startDateStr = `${resetMonth}-01`;
      const endDateStr = `${resetMonth}-${String(lastDayNum).padStart(2, '0')}`;

      const clearedLabels = [];
      let totalDeletedRows = 0;

      // 1. ประวัติลงเวลา (time_entries)
      if (resetTargets.time_entries) {
        let q = supabase.from('time_entries').delete({ count: 'exact' }).eq('shop_id', shopId);
        if (resetScope === 'monthly') {
          q = q.gte('created_at', startOfMonthIso).lte('created_at', endOfMonthIso);
        }
        const { error, count } = await q;
        if (error) throw error;
        totalDeletedRows += count || 0;
        clearedLabels.push(`ประวัติลงเวลา (${count || 0} รายการ)`);
      }

      // 2. ตารางกะงาน (employee_schedules)
      if (resetTargets.employee_schedules) {
        let q = supabase.from('employee_schedules').delete({ count: 'exact' }).eq('shop_id', shopId);
        if (resetScope === 'monthly') {
          q = q.gte('work_date', startDateStr).lte('work_date', endDateStr);
        }
        const { error, count } = await q;
        if (error) throw error;
        totalDeletedRows += count || 0;
        clearedLabels.push(`ตารางกะงาน (${count || 0} รายการ)`);
      }

      // 3. ประวัติการลางาน (leaves)
      if (resetTargets.leaves) {
        let q = supabase.from('leaves').delete({ count: 'exact' }).eq('shop_id', shopId);
        if (resetScope === 'monthly') {
          q = q.gte('start_date', startDateStr).lte('start_date', endDateStr);
        }
        const { error, count } = await q;
        if (error) throw error;
        totalDeletedRows += count || 0;
        clearedLabels.push(`ประวัติการลางาน (${count || 0} รายการ)`);
      }

      // 4. ประวัติการเบิกเงิน (advances)
      if (resetTargets.advances) {
        let q = supabase.from('advances').delete({ count: 'exact' }).eq('shop_id', shopId);
        if (resetScope === 'monthly') {
          q = q.gte('created_at', startOfMonthIso).lte('created_at', endOfMonthIso);
        }
        const { error, count } = await q;
        if (error) throw error;
        totalDeletedRows += count || 0;
        clearedLabels.push(`ประวัติเบิกเงิน (${count || 0} รายการ)`);
      }

      // 5. ประวัติโอน/สลับกะ (shift_transfers)
      if (resetTargets.shift_transfers) {
        let q = supabase.from('shift_transfers').delete({ count: 'exact' }).eq('shop_id', shopId);
        if (resetScope === 'monthly') {
          q = q.gte('source_date', startDateStr).lte('source_date', endDateStr);
        }
        const { error, count } = await q;
        if (error) throw error;
        totalDeletedRows += count || 0;
        clearedLabels.push(`ประวัติโอน/สลับกะ (${count || 0} รายการ)`);
      }

      // 6. ประวัติสลิปเงินเดือน (payrolls)
      if (resetTargets.payrolls) {
        let q = supabase.from('payrolls').delete({ count: 'exact' }).eq('shop_id', shopId);
        if (resetScope === 'monthly') {
          q = q.eq('month', resetMonth);
        }
        const { error, count } = await q;
        if (error) throw error;
        totalDeletedRows += count || 0;
        clearedLabels.push(`ประวัติจ่ายเงินเดือน (${count || 0} รายการ)`);
      }

      setResetConfirmText('');
      if (totalDeletedRows > 0) {
        setShowDangerZone(false);
        setPopupModal({
          show: true,
          title: `ล้างข้อมูลสำเร็จ (${totalDeletedRows} รายการ)`,
          message: `ดำเนินการล้างข้อมูล: ${clearedLabels.join(', ')} ของร้าน "${shopName}" เรียบร้อยแล้ว`
        });
      } else {
        setPopupModal({
          show: true,
          title: 'ไม่พบข้อมูลที่ถูกลบ (0 รายการ)',
          message:
            resetScope === 'monthly'
              ? `ไม่พบข้อมูลของร้าน "${shopName}" ในเดือน ${resetMonth} (หากต้องการลบทั้งหมดให้เลือก "ล้างทั้งหมดของร้านนี้")`
              : `ไม่พบข้อมูลในหมวดที่เลือกของร้าน "${shopName}" หรือสิทธิ์การลบ (RLS) ในฐานข้อมูลยังไม่ได้เปิด`
        });
      }
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการล้างข้อมูล: ' + err.message);
    } finally {
      setIsResettingData(false);
    }
  };

  const mapEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${Number(longitude) - 0.003}%2C${Number(latitude) - 0.003}%2C${Number(longitude) + 0.003}%2C${Number(latitude) + 0.003}&layer=mapnik&marker=${latitude}%2C${longitude}`;

  const resetOptionsList = [
    { key: 'time_entries', label: 'ประวัติการลงเวลาเข้า–ออกงาน' },
    { key: 'employee_schedules', label: 'ตารางกะงานรายวัน' },
    { key: 'leaves', label: 'รายการคำขอและประวัติการลางาน' },
    { key: 'advances', label: 'รายการเบิกเงินล่วงหน้า' },
    { key: 'shift_transfers', label: 'ประวัติการโอน / สลับกะงาน' },
    { key: 'payrolls', label: 'ประวัติบิลจ่ายเงินเดือน' }
  ];

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">

      {/* POPUP แจ้งเตือนบันทึกสำเร็จกลางหน้าจอ */}
      {popupModal.show && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl p-6 max-w-xs sm:max-w-sm w-full text-center space-y-4 shadow-2xl border border-emerald-100 animate-in zoom-in-95 duration-150">
            <div className="w-16 h-16 bg-emerald-100 text-[#15803d] rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 size={36} strokeWidth={2.5} />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg sm:text-xl font-extrabold text-gray-800">
                {popupModal.title}
              </h3>
              <p className="text-xs sm:text-sm text-gray-500 leading-relaxed">
                {popupModal.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPopupModal({ show: false, title: '', message: '' })}
              className="w-full py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl text-xs sm:text-sm shadow-md transition active:scale-95 cursor-pointer"
            >
              ตกลง
            </button>
          </div>
        </div>
      )}

      {/* ส่วนเนื้อหาหลัก */}
      <div className="flex-1 pb-24 w-full">

        {/* Header เต็มจอ 100% */}
        <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full">
          <div className="w-full max-w-7xl mx-auto flex items-center space-x-3 text-left">
            <button
              type="button"
              onClick={onBack}
              className="w-10 h-10 bg-white/15 hover:bg-white/25 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="min-w-0 flex-1 text-left">
              <h1 className="font-extrabold text-base sm:text-lg lg:text-xl leading-tight text-white text-left">
                ตั้งค่าระบบ
              </h1>
              <p className="text-xs text-emerald-100 font-light truncate text-left mt-0.5">
                จัดการข้อมูลร้าน เวลา กล้องเช็คอิน และพิกัด GPS
              </p>
            </div>
          </div>
        </div>

        {/* คอนเทนเนอร์หลักเต็มพื้นที่ Responsive (1 คอลัมน์บนมือถือ / 2 คอลัมน์คู่กันบนจอคอม) */}
        <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start text-left">

          {/* ==================== คอลัมน์ซ้าย: ข้อมูลสาขา + เวลาทำงาน ==================== */}
          <div className="space-y-4 sm:space-y-6 w-full min-w-0">

            {/* CARD 1: ข้อมูลสาขา & การตั้งค่ากล้องเช็คอิน */}
            <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-gray-100 space-y-4 overflow-hidden box-border">
              <div className="flex items-center space-x-2.5 text-gray-800 font-extrabold text-sm sm:text-base border-b border-gray-50 pb-2.5">
                <div className="w-8 h-8 sm:w-9 sm:h-9 bg-emerald-100/70 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <Store size={18} />
                </div>
                <span>ข้อมูลร้าน & ระบบเช็คอิน</span>
              </div>

              <div className="w-full min-w-0">
                <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1.5">ชื่อร้าน</label>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="เช่น ร้านตัวอย่าง สาขา1"
                  className="w-full min-w-0 max-w-full box-border block p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-medium"
                />
              </div>

              {/* สวิตช์เปิด-ปิด กล้องถ่ายรูปเช็คอิน */}
              <div className="p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-3">
                <div className="flex items-start space-x-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-xl bg-[#15803d] text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Camera size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-extrabold text-gray-800 text-xs sm:text-sm">
                      เปิดกล้องถ่ายรูปตอนเข้าออกงาน
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                      {requireCheckinPhoto
                        ? 'เปิดอยู่: พนักงานต้องถ่ายรูปเซลฟี่หน้างานก่อนลงเวลาเข้า-ออกงาน'
                        : 'ปิดอยู่: พนักงานกดลงเวลาตามพิกัด GPS ได้เลยโดยไม่ต้องถ่ายรูป'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setRequireCheckinPhoto(!requireCheckinPhoto)}
                  className={`w-14 h-8 rounded-full p-1 transition-colors shrink-0 cursor-pointer ${
                    requireCheckinPhoto ? 'bg-[#15803d]' : 'bg-gray-300'
                  }`}
                >
                  <div
                    className={`w-6 h-6 bg-white rounded-full shadow-md transform transition-transform ${
                      requireCheckinPhoto ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* CARD 2: เวลาทำงานและวันหยุดตั้งต้นของร้าน */}
            <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-gray-100 space-y-3.5 overflow-hidden box-border">
              <div className="flex items-center space-x-2.5 text-gray-800 font-extrabold text-sm sm:text-base border-b border-gray-50 pb-2.5">
                <div className="w-8 h-8 sm:w-9 sm:h-9 bg-purple-100/70 text-purple-600 rounded-xl flex items-center justify-center shrink-0">
                  <Clock size={18} />
                </div>
                <span className="truncate">เวลาทำงานและวันหยุดตั้งต้นของร้าน</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 w-full min-w-0">
                <div className="w-full min-w-0 max-w-full">
                  <label className="text-xs font-bold text-gray-700 block mb-1 text-center">เวลาเข้างานมาตรฐาน</label>
                  <input
                    type="time"
                    value={workStart}
                    onChange={(e) => setWorkStart(e.target.value)}
                    className="w-full max-w-full min-w-0 box-border block p-2.5 sm:p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono font-bold text-gray-800 text-center appearance-none [-webkit-appearance:none] [&::-webkit-date-and-time-value]:text-center [&::-webkit-date-and-time-value]:m-0"
                  />
                </div>

                <div className="w-full min-w-0 max-w-full">
                  <label className="text-xs font-bold text-gray-700 block mb-1 text-center">เวลาออกงานมาตรฐาน</label>
                  <input
                    type="time"
                    value={workEnd}
                    onChange={(e) => setWorkEnd(e.target.value)}
                    className="w-full max-w-full min-w-0 box-border block p-2.5 sm:p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono font-bold text-gray-800 text-center appearance-none [-webkit-appearance:none] [&::-webkit-date-and-time-value]:text-center [&::-webkit-date-and-time-value]:m-0"
                  />
                </div>
              </div>

              <div className="w-full min-w-0">
                <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1.5">วันหยุดประจำร้าน (ค่าตั้งต้น)</label>
                <select
                  value={offDay}
                  onChange={(e) => setOffDay(e.target.value)}
                  className="w-full max-w-full min-w-0 box-border block p-2.5 sm:p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-medium text-gray-800 cursor-pointer"
                >
                  <option value="ไม่มีวันหยุด">ไม่มีวันหยุด</option>
                  {THAI_WEEKDAYS.map((day) => (
                    <option key={day} value={`วัน${day}`}>วัน{day}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* ==================== คอลัมน์ขวา: พิกัด GPS + บัญชีผู้ใช้งาน + Danger Zone ==================== */}
          <div className="space-y-4 sm:space-y-6 w-full min-w-0">

            {/* CARD 3: พิกัดลงเวลา (GPS) */}
            <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-gray-100 space-y-3.5 overflow-hidden box-border">
              <div className="flex flex-wrap justify-between items-center gap-2 border-b border-gray-50 pb-2.5">
                <div className="flex items-center space-x-2.5 text-gray-800 font-extrabold text-sm sm:text-base">
                  <div className="w-8 h-8 sm:w-9 sm:h-9 bg-emerald-100/70 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                    <MapPin size={18} />
                  </div>
                  <span>พิกัดลงเวลา (GPS)</span>
                </div>

                <div className="flex items-center space-x-1.5">
                  <button
                    type="button"
                    onClick={handleResetLocation}
                    className="py-1.5 px-2.5 sm:py-2 sm:px-3 bg-gray-100 hover:bg-gray-200 text-gray-600 font-bold rounded-xl text-xs flex items-center space-x-1 transition cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span>ล้างพิกัด</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleGetCurrentLocation}
                    className="py-1.5 px-2.5 sm:py-2 sm:px-3 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold rounded-xl text-xs flex items-center space-x-1 transition border border-emerald-200/60 cursor-pointer"
                  >
                    <Locate size={14} />
                    <span>ดึงพิกัดปัจจุบัน</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleSearchLocation} className="flex space-x-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="พิมพ์ชื่อสถานที่, ถนน หรืออำเภอ..."
                  className="w-full min-w-0 max-w-full box-border block p-2.5 sm:p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 sm:py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center space-x-1 shrink-0 transition shadow-sm cursor-pointer"
                >
                  <Search size={15} />
                  <span>ค้นหา</span>
                </button>
              </form>

              <div className="relative rounded-2xl overflow-hidden border border-gray-200 h-52 sm:h-64 bg-gray-100">
                <iframe
                  title="Shop GPS Map"
                  width="100%"
                  height="100%"
                  frameBorder="0"
                  scrolling="no"
                  src={mapEmbedUrl}
                />
                <div className="absolute top-2 left-2 bg-white/90 backdrop-blur-sm px-2.5 py-1 rounded-lg text-[10px] sm:text-xs font-medium text-gray-600 shadow-sm border border-gray-100 pointer-events-none">
                  ⓘ คลิกบนแผนที่หรือลากหมุดเพื่อตั้งจุดร้าน
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="min-w-0 max-w-full">
                  <label className="text-xs font-bold text-gray-600 block mb-1">ละติจูด</label>
                  <input
                    type="number"
                    step="any"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    placeholder="6.8202259"
                    className="w-full min-w-0 max-w-full box-border block p-2.5 sm:p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono text-xs sm:text-sm"
                  />
                </div>

                <div className="min-w-0 max-w-full">
                  <label className="text-xs font-bold text-gray-600 block mb-1">ลองจิจูด</label>
                  <input
                    type="number"
                    step="any"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    placeholder="101.2804537"
                    className="w-full min-w-0 max-w-full box-border block p-2.5 sm:p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-mono text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div className="w-full min-w-0">
                <div className="flex justify-between items-center mb-1">
                  <label className="text-xs sm:text-sm font-bold text-gray-700">ระยะทางที่อนุญาตให้ลงเวลาได้ (เมตร)</label>
                  <span className="text-[10px] sm:text-xs font-bold text-emerald-600">แนะนำ: 50 - 150 เมตร</span>
                </div>
                <input
                  type="number"
                  value={radiusMeters}
                  onChange={(e) => setRadiusMeters(e.target.value)}
                  placeholder="100"
                  className="w-full min-w-0 max-w-full box-border block p-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono font-bold"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={saving}
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-lg transition text-xs sm:text-sm flex items-center justify-center space-x-2 active:scale-[0.98] disabled:bg-gray-400 cursor-pointer"
              >
                <Save size={18} />
                <span>{saving ? 'กำลังบันทึกตั้งค่าร้าน...' : 'บันทึกตั้งค่าสาขา, กล้อง & GPS'}</span>
              </button>
            </div>

            {/* CARD 4: เปลี่ยนชื่อผู้ใช้งาน & รหัสผ่านแอดมิน (อยู่หลังกล่องพิกัดลงเวลา GPS) */}
            <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-gray-100 space-y-3.5 overflow-hidden box-border">
              <div className="flex items-center space-x-2.5 text-gray-800 font-extrabold text-sm sm:text-base border-b border-gray-50 pb-2.5">
                <div className="w-8 h-8 sm:w-9 sm:h-9 bg-blue-100/80 text-blue-700 rounded-xl flex items-center justify-center shrink-0">
                  <ShieldCheck size={18} />
                </div>
                <div>
                  <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">บัญชีผู้ใช้งาน</h3>
                  <p className="text-[10px] sm:text-xs text-gray-400 font-normal">แก้ไขชื่อผู้ใช้งานและรหัสผ่านเข้าสู่ระบบ</p>
                </div>
              </div>

              {accountError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-2xl text-xs sm:text-sm font-semibold flex items-center space-x-1.5 break-words">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{accountError}</span>
                </div>
              )}

              <form onSubmit={handleSaveAccountCredentials} className="space-y-3">
                <div className="w-full min-w-0">
                  <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1">ชื่อผู้ใช้งานเข้าสู่ระบบ</label>
                  <div className="relative flex items-center">
                    <User size={17} className="absolute left-3.5 text-gray-400 pointer-events-none" />
                    <input
                      type="text"
                      autoComplete="username"
                      value={adminUsername}
                      onChange={(e) => setAdminUsername(e.target.value)}
                      placeholder="เช่น admin หรือ admin_shop1"
                      className="w-full min-w-0 max-w-full box-border block pl-10 pr-3 py-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-semibold text-gray-800"
                      required
                    />
                  </div>
                </div>

                <div className="w-full min-w-0">
                  <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1">รหัสผ่านใหม่</label>
                  <div className="relative flex items-center">
                    <Lock size={17} className="absolute left-3.5 text-gray-400 pointer-events-none" />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPin}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewPin(val);
                        if (!val.trim()) {
                          setCurrentPin('');
                          setConfirmPin('');
                        }
                      }}
                      placeholder="(เว้นว่างหากไม่เปลี่ยน)"
                      className="w-full min-w-0 max-w-full box-border block pl-10 pr-3 py-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono font-bold"
                    />
                  </div>
                </div>

                {hasNewPin && (
                  <div className="w-full min-w-0">
                    <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1">รหัสผ่านปัจจุบัน (เพื่อยืนยัน)</label>
                    <div className="relative flex items-center">
                      <Lock size={17} className="absolute left-3.5 text-gray-400 pointer-events-none" />
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={currentPin}
                        onChange={(e) => setCurrentPin(e.target.value)}
                        placeholder="กรอกรหัสผ่านเดิม"
                        className="w-full min-w-0 max-w-full box-border block pl-10 pr-3 py-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono font-bold"
                        required
                      />
                    </div>
                  </div>
                )}

                {hasNewPin && (
                  <div className="w-full min-w-0">
                    <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1">ยืนยันรหัสผ่านใหม่</label>
                    <div className="relative flex items-center">
                      <Key size={17} className="absolute left-3.5 text-gray-400 pointer-events-none" />
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value)}
                        placeholder="พิมพ์รหัสผ่านใหม่อีกครั้ง"
                        className="w-full min-w-0 max-w-full box-border block pl-10 pr-3 py-3 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono font-bold"
                        required
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingAccount}
                  className="w-full py-3 sm:py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm flex items-center justify-center space-x-1.5 active:scale-95 disabled:bg-gray-400 mt-1 cursor-pointer"
                >
                  <Key size={16} />
                  <span>{savingAccount ? 'กำลังบันทึก...' : 'บันทึกการเปลี่ยนแปลง'}</span>
                </button>
              </form>
            </div>

            {/* CARD 5: จัดการ & รีเซ็ตข้อมูลร้านค้า (พับเก็บเป็นค่าเริ่มต้นเพื่อความปลอดภัย) */}
            <div className="bg-white rounded-3xl shadow-sm border border-red-200 overflow-hidden box-border">
              <button
                type="button"
                onClick={() => setShowDangerZone((prev) => !prev)}
                className="w-full p-4 sm:p-5 flex items-center justify-between text-left bg-red-50/50 hover:bg-red-50 transition cursor-pointer"
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <div className="w-9 h-9 bg-red-100 text-red-600 rounded-xl flex items-center justify-center shrink-0">
                    <ShieldAlert size={19} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-red-900 text-sm sm:text-base">
                      ล้างข้อมูล/รีเซ็ตข้อมูลร้านค้า
                    </h3>
                    <p className="text-[11px] text-red-700/80 truncate">
                      กดเพื่อเปิดเครื่องมือล้างข้อมูล
                    </p>
                  </div>
                </div>
                <span className="text-xs font-bold text-red-600 bg-white px-2.5 py-1 rounded-xl border border-red-200 shrink-0 ml-2">
                  {showDangerZone ? 'ซ่อน' : 'เปิด'}
                </span>
              </button>

              {showDangerZone && (
                <div className="p-4 sm:p-5 border-t border-red-100 bg-red-50/30 space-y-4">
                  <p className="text-[11px] sm:text-xs text-red-800 leading-relaxed bg-white p-3 rounded-2xl border border-red-100">
                    เครื่องมือนี้ใช้สำหรับล้างประวัติการทำงานเฉพาะร้าน{' '}
                    <strong className="font-bold">"{shopName}"</strong> โดยข้อมูลตั้งค่าร้านและรายชื่อพนักงานจะยังคงอยู่ครบ
                  </p>

                  <form onSubmit={handleResetShopData} className="space-y-4 text-xs sm:text-sm">
                    {/* 1. เลือกขอบเขตการล้างข้อมูล */}
                    <div className="space-y-2">
                      <p className="font-bold text-red-900">1. เลือกช่วงเวลาที่ต้องการล้างข้อมูล</p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setResetScope('monthly')}
                          className={`p-2.5 rounded-2xl border font-bold text-xs transition cursor-pointer ${
                            resetScope === 'monthly'
                              ? 'bg-red-600 text-white border-red-600 shadow-xs'
                              : 'bg-white text-gray-700 border-red-200 hover:bg-red-50'
                          }`}
                        >
                          เฉพาะเดือนที่เลือก
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetScope('all')}
                          className={`p-2.5 rounded-2xl border font-bold text-xs transition cursor-pointer ${
                            resetScope === 'all'
                              ? 'bg-red-600 text-white border-red-600 shadow-xs'
                              : 'bg-white text-gray-700 border-red-200 hover:bg-red-50'
                          }`}
                        >
                          ล้างทั้งหมดของร้านนี้
                        </button>
                      </div>

                      {resetScope === 'monthly' && (
                        <div className="pt-1">
                          <p className="text-[11px] font-bold text-red-800 mb-1">ระบุเดือนที่ต้องการล้าง</p>
                          <div className="relative flex items-center">
                            <Calendar size={16} className="absolute left-3.5 text-red-500 pointer-events-none z-10" />
                            <input
                              type="month"
                              value={resetMonth}
                              onChange={(e) => e.target.value && setResetMonth(e.target.value)}
                              className="w-full max-w-full min-w-0 box-border block pl-10 pr-3 py-2.5 border border-red-200 rounded-xl bg-white font-mono font-bold text-gray-800 focus:outline-none focus:border-red-500"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. กล่องติ๊กเลือกหมวดข้อมูลที่จะล้าง */}
                    <div className="space-y-2">
                      <p className="font-bold text-red-900">2. เลือกหมวดข้อมูลที่ต้องการลบ</p>
                      <div className="bg-white rounded-2xl border border-red-200/80 divide-y divide-red-100 overflow-hidden">
                        {resetOptionsList.map((item) => {
                          const isChecked = Boolean(resetTargets[item.key]);
                          return (
                            <div
                              key={item.key}
                              onClick={() => toggleResetTarget(item.key)}
                              className={`flex items-center space-x-3 p-3.5 transition cursor-pointer select-none ${
                                isChecked ? 'bg-red-50/70' : 'hover:bg-gray-50'
                              }`}
                            >
                              <div
                                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                                  isChecked
                                    ? 'bg-red-600 border-red-600 text-white'
                                    : 'bg-white border-gray-300'
                                }`}
                              >
                                {isChecked && <CheckCircle2 size={14} strokeWidth={3} />}
                              </div>
                              <span className="text-xs sm:text-sm font-semibold text-gray-800 leading-snug">
                                {item.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* 3. ช่องพิมพ์ยืนยัน RESET */}
                    <div className="space-y-1.5 bg-white p-3.5 rounded-2xl border border-red-200">
                      <p className="text-xs font-bold text-red-800">
                        3. พิมพ์คำว่า <span className="font-mono bg-red-100 text-red-700 px-1.5 py-0.5 rounded">RESET</span> เพื่อยืนยันการลบข้อมูลถาวร
                      </p>
                      <input
                        type="text"
                        value={resetConfirmText}
                        onChange={(e) => setResetConfirmText(e.target.value)}
                        placeholder="พิมพ์คำว่า RESET ที่นี่"
                        className="w-full min-w-0 max-w-full box-border block p-2.5 border border-red-200 rounded-xl bg-red-50/40 focus:bg-white focus:outline-none focus:border-red-600 font-mono font-bold text-center tracking-widest uppercase text-red-700"
                      />
                      <p className="text-[10px] text-gray-400 text-center pt-0.5">
                        เมื่อกดยืนยันแล้ว ข้อมูลที่เลือกจะถูกลบถาวรและไม่สามารถกู้คืนได้
                      </p>
                    </div>

                    <button
                      type="submit"
                      disabled={!canExecuteReset}
                      className="w-full py-3.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm flex items-center justify-center space-x-2 active:scale-[0.98] disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Trash2 size={17} />
                      <span>
                        {isResettingData
                          ? 'กำลังล้างข้อมูล...'
                          : `ล้างข้อมูลตามที่เลือก (${selectedTargetCount} หมวด)`}
                      </span>
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>

        </div>
      </div>

      {/* BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-white/95 backdrop-blur-md rounded-[28px] shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          type="button"
          onClick={() => onTabChange ? onTabChange('home') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange ? onTabChange('employees') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Users size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">พนักงาน</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange ? onTabChange('payroll') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Calculator size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">เงินเดือน</span>
        </button>

        <button
          type="button"
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer"
        >
          <Settings size={20} className="text-[#15803d]" />
          <span className="text-[10px] mt-0.5">ตั้งค่า</span>
        </button>
      </div>

    </div>
  );
}