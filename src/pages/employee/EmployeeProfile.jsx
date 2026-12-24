import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, Camera, Lock, LogOut, User, CreditCard,
  Store, Key, CheckCircle2, X, ShieldCheck,
  Home, Wallet, QrCode, Edit3, Trash2, AlertCircle, Loader2
} from 'lucide-react';

const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

const BANK_OPTIONS = [
  { value: 'กสิกรไทย', label: 'กสิกรไทย (KBANK)' },
  { value: 'ไทยพาณิชย์', label: 'ไทยพาณิชย์ (SCB)' },
  { value: 'กรุงไทย', label: 'กรุงไทย (KTB)' },
  { value: 'กรุงเทพ', label: 'กรุงเทพ (BBL)' },
  { value: 'กรุงศรีอยุธยา', label: 'กรุงศรีอยุธยา (BAY)' },
  { value: 'ออมสิน', label: 'ออมสิน (GSB)' },
  { value: 'พร้อมเพย์', label: 'พร้อมเพย์ (PromptPay)' }
];

const formatTimeShort = (val, fallback) => {
  const target = typeof val === 'string' && val.includes(':') ? val : fallback;
  return String(target || '').trim().slice(0, 5);
};

// ย่อขนาดรูปภาพก่อนแปลงเป็น Base64 เพื่อป้องกันไฟล์ขนาดใหญ่เกินไปและทำให้โหลดเร็วขึ้น
const compressImageToDataUrl = (file, maxDimension = 420, quality = 0.82) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;

        if (width > height) {
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          }
        } else if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

export default function EmployeeProfile({ currentUser, selectedBranch, onBack, onTabChange, onLogout }) {
  const [userInfo, setUserInfo] = useState(currentUser);
  const [isUploading, setIsUploading] = useState(false);

  // Modal เปลี่ยน PIN
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinForm, setPinForm] = useState({
    currentPin: '',
    newPin: '',
    confirmPin: ''
  });
  const [pinError, setPinError] = useState('');
  const [pinSuccess, setPinSuccess] = useState('');
  const [isSavingPin, setIsSavingPin] = useState(false);

  // Modal แก้ไขข้อมูลบัญชี & แนบ QR Code
  const [showBankModal, setShowBankModal] = useState(false);
  const [bankForm, setBankForm] = useState({
    bank_name: 'กสิกรไทย',
    bank_account_no: '',
    bank_account_name: '',
    qr_code_url: null
  });
  const [isSavingBank, setIsSavingBank] = useState(false);

  // Toast การแจ้งเตือน
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });
  const toastTimerRef = useRef(null);
  const pinCloseTimerRef = useRef(null);

  const getResolvedShopId = () =>
    userInfo?.shop_id ||
    currentUser?.shop_id ||
    selectedBranch?.id ||
    userInfo?.shops?.id ||
    currentUser?.shops?.id ||
    '';

  const showToast = (message, type = 'success') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ show: true, message, type });
    toastTimerRef.current = setTimeout(() => {
      setToast({ show: false, message: '', type: 'success' });
    }, 3000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (pinCloseTimerRef.current) clearTimeout(pinCloseTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let isCancelled = false;
    const shopId = currentUser?.shop_id || selectedBranch?.id || currentUser?.shops?.id;
    if (!currentUser?.id || !shopId) return;

    setUserInfo(currentUser);

    const fetchLatestUserData = async () => {
      try {
        setActiveShopId(shopId);
        const { data, error } = await supabase
          .from('users')
          .select('*, shops(*)')
          .eq('id', currentUser.id)
          .eq('shop_id', shopId)
          .single();

        if (isCancelled) return;
        if (error) throw error;
        if (data) {
          setUserInfo(data);
          setBankForm({
            bank_name: data.bank_name || 'กสิกรไทย',
            bank_account_no: data.bank_account_no || '',
            bank_account_name: data.bank_account_name || data.name || '',
            qr_code_url: data.qr_code_url || null
          });
        }
      } catch (err) {
        if (!isCancelled) {
          console.error('Error fetching user data:', err);
        }
      }
    };

    fetchLatestUserData();
    return () => {
      isCancelled = true;
    };
  }, [currentUser?.id, currentUser?.shop_id, selectedBranch?.id]);

  const openBankModal = () => {
    setBankForm({
      bank_name: userInfo?.bank_name || 'กสิกรไทย',
      bank_account_no: userInfo?.bank_account_no || '',
      bank_account_name: userInfo?.bank_account_name || userInfo?.name || '',
      qr_code_url: userInfo?.qr_code_url || null
    });
    setShowBankModal(true);
  };

  const openPinModal = () => {
    if (pinCloseTimerRef.current) {
      clearTimeout(pinCloseTimerRef.current);
      pinCloseTimerRef.current = null;
    }
    setPinError('');
    setPinSuccess('');
    setPinForm({ currentPin: '', newPin: '', confirmPin: '' });
    setShowPinModal(true);
  };

  const closePinModal = () => {
    if (pinCloseTimerRef.current) {
      clearTimeout(pinCloseTimerRef.current);
      pinCloseTimerRef.current = null;
    }
    setShowPinModal(false);
    setPinError('');
    setPinSuccess('');
    setPinForm({ currentPin: '', newPin: '', confirmPin: '' });
  };

  const validateImageFile = (file) => {
    if (!file.type || !file.type.startsWith('image/')) {
      showToast('กรุณาเลือกไฟล์รูปภาพเท่านั้น (JPG, PNG ฯลฯ)', 'error');
      return false;
    }
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      showToast('ขนาดไฟล์รูปภาพต้องไม่เกิน 10 MB', 'error');
      return false;
    }
    return true;
  };

  // เปลี่ยนรูปโปรไฟล์ (ย่อขนาดอัตโนมัติ)
  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isUploading) return;
    if (!validateImageFile(file)) return;

    const shopId = getResolvedShopId();
    if (!userInfo?.id || !shopId) {
      showToast('ไม่พบข้อมูลผู้ใช้หรือร้านค้า กรุณาเข้าสู่ระบบใหม่', 'error');
      return;
    }

    setIsUploading(true);
    try {
      setActiveShopId(shopId);
      const compressedAvatar = await compressImageToDataUrl(file, 400, 0.82);

      const { data: updatedRows, error } = await supabase
        .from('users')
        .update({ avatar_url: compressedAvatar })
        .eq('id', userInfo.id)
        .eq('shop_id', shopId)
        .select('id');

      if (error) throw error;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error('ไม่สามารถอัปเดตรูปโปรไฟล์ได้ (ไม่พบข้อมูลหรือติดสิทธิ์ RLS)');
      }

      setUserInfo((prev) => ({ ...prev, avatar_url: compressedAvatar }));
      showToast('อัปเดตรูปโปรไฟล์สำเร็จเรียบร้อย');
    } catch (err) {
      showToast('เกิดข้อผิดพลาดในการเปลี่ยนรูป: ' + err.message, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  // แนบไฟล์รูป QR Code (ย่อขนาดอัตโนมัติ)
  const handleQrUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!validateImageFile(file)) return;

    try {
      const compressedQr = await compressImageToDataUrl(file, 480, 0.85);
      setBankForm((prev) => ({ ...prev, qr_code_url: compressedQr }));
    } catch {
      showToast('ไม่สามารถอ่านไฟล์รูปภาพได้', 'error');
    }
  };

  // บันทึกข้อมูลบัญชีธนาคาร & QR Code
  const handleSaveBankInfo = async (e) => {
    e.preventDefault();
    if (isSavingBank) return;

    const cleanAccountNo = bankForm.bank_account_no.trim();
    const cleanAccountName = bankForm.bank_account_name.trim();
    if (!cleanAccountNo || !cleanAccountName) {
      showToast('กรุณากรอกเลขที่บัญชีและชื่อบัญชีให้ครบถ้วน', 'error');
      return;
    }

    const shopId = getResolvedShopId();
    if (!userInfo?.id || !shopId) {
      showToast('ไม่พบข้อมูลผู้ใช้หรือร้านค้า กรุณาเข้าสู่ระบบใหม่', 'error');
      return;
    }

    setIsSavingBank(true);
    try {
      setActiveShopId(shopId);
      const payload = {
        bank_name: bankForm.bank_name || 'กสิกรไทย',
        bank_account_no: cleanAccountNo,
        bank_account_name: cleanAccountName,
        qr_code_url: bankForm.qr_code_url
      };

      const { data: updatedRows, error } = await supabase
        .from('users')
        .update(payload)
        .eq('id', userInfo.id)
        .eq('shop_id', shopId)
        .select('id');

      if (error) throw error;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error('ไม่สามารถบันทึกข้อมูลบัญชีได้ (ไม่พบข้อมูลหรือติดสิทธิ์ RLS)');
      }

      setUserInfo((prev) => ({ ...prev, ...payload }));
      setShowBankModal(false);
      showToast('บันทึกข้อมูลบัญชีธนาคารและ QR Code เรียบร้อย');
    } catch (err) {
      showToast('เกิดข้อผิดพลาดในการบันทึก: ' + err.message, 'error');
    } finally {
      setIsSavingBank(false);
    }
  };

  // เปลี่ยนรหัส PIN
  const handleChangePin = async (e) => {
    e.preventDefault();
    if (isSavingPin) return;

    setPinError('');
    setPinSuccess('');

    const currentSavedPin = String(userInfo?.pin_code || '1234');
    const cleanNewPin = pinForm.newPin.trim();
    const cleanConfirmPin = pinForm.confirmPin.trim();

    if (pinForm.currentPin !== currentSavedPin) {
      setPinError('รหัส PIN เดิมไม่ถูกต้อง');
      return;
    }

    if (cleanNewPin.length < 4 || cleanNewPin.length > 6) {
      setPinError('รหัส PIN ใหม่ต้องมีความยาว 4-6 ตัวอักษร/ตัวเลข');
      return;
    }

    if (cleanNewPin !== cleanConfirmPin) {
      setPinError('รหัส PIN ใหม่และการยืนยันรหัสไม่ตรงกัน');
      return;
    }

    const shopId = getResolvedShopId();
    if (!userInfo?.id || !shopId) {
      setPinError('ไม่พบข้อมูลผู้ใช้หรือร้านค้า กรุณาเข้าสู่ระบบใหม่');
      return;
    }

    setIsSavingPin(true);
    try {
      setActiveShopId(shopId);
      const { data: updatedRows, error } = await supabase
        .from('users')
        .update({ pin_code: cleanNewPin })
        .eq('id', userInfo.id)
        .eq('shop_id', shopId)
        .select('id');

      if (error) throw error;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error('ไม่สามารถเปลี่ยนรหัส PIN ได้ (ไม่พบข้อมูลหรือติดสิทธิ์ RLS)');
      }

      setUserInfo((prev) => ({ ...prev, pin_code: cleanNewPin }));
      setPinSuccess('เปลี่ยนรหัส PIN สำเร็จแล้ว');
      pinCloseTimerRef.current = setTimeout(() => {
        closePinModal();
      }, 1500);
    } catch (err) {
      setPinError('เกิดข้อผิดพลาดในการบันทึก: ' + err.message);
    } finally {
      setIsSavingPin(false);
    }
  };

  // ตรวจสอบประเภทพนักงานตามคอลัมน์ employment_type ในตาราง users
  const empType = String(userInfo?.employment_type || 'daily').toLowerCase().trim();
  const isPartTime =
    empType === 'part_time' ||
    empType === 'part-time' ||
    empType === 'parttime' ||
    empType === 'hourly' ||
    empType.includes('พาร์ทไทม์') ||
    empType.includes('ชั่วโมง');
  const isMonthly = empType === 'monthly' || empType.includes('รายเดือน');

  const employmentLabel = isPartTime ? 'พนักงานพาร์ทไทม์' : 'พนักงานประจำ';
  const salaryUnitLabel = isPartTime ? 'ชั่วโมง' : isMonthly ? 'เดือน' : 'วัน';
  const displayShopName = selectedBranch?.shop_name || userInfo?.shops?.shop_name || 'สาขาหลัก';
  const workStartDisplay = formatTimeShort(userInfo?.work_start, selectedBranch?.default_work_start || '16:00');
  const workEndDisplay = formatTimeShort(userInfo?.work_end, selectedBranch?.default_work_end || '00:00');
  const hasCustomBankOption =
    Boolean(bankForm.bank_name) && !BANK_OPTIONS.some((opt) => opt.value === bankForm.bank_name);

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      {/* ส่วนเนื้อหาหลัก สามารถ Scroll ได้ */}
      <div className="flex-1 pb-28 w-full">
        {/* Header */}
        <div className="bg-[#15803d] pt-6 pb-14 px-4 sm:px-6 text-white rounded-b-3xl sm:rounded-b-[44px] shadow-md sticky top-0 z-20 w-full">
          <div className="max-w-3xl lg:max-w-5xl mx-auto flex justify-between items-center">
            <button
              type="button"
              onClick={onBack}
              className="w-10 h-10 bg-white/10 hover:bg-white/20 rounded-2xl flex items-center justify-center transition backdrop-blur-sm cursor-pointer shrink-0"
            >
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-extrabold text-base sm:text-lg tracking-wide truncate px-2">โปรไฟล์ของฉัน</h1>
            <div className="w-10 shrink-0" />
          </div>
        </div>

        {/* คอนเทนเนอร์หลักตรงกลาง */}
        <div className="max-w-3xl lg:max-w-5xl mx-auto px-4 sm:px-6 space-y-4 sm:space-y-6">
          {/* Toast Notification */}
          {toast.show && (
            <div className={`mt-3 p-3 rounded-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 shadow-sm animate-in fade-in zoom-in duration-200 ${
              toast.type === 'success' ? 'bg-emerald-100 text-[#15803d] border border-emerald-300' : 'bg-red-100 text-red-700 border border-red-300'
            }`}>
              {toast.type === 'success' ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertCircle size={16} className="shrink-0" />}
              <span>{toast.message}</span>
            </div>
          )}

          {/* PROFILE AVATAR OVERLAY CARD */}
          <div className="-mt-12 relative z-20 bg-white rounded-3xl p-5 sm:p-6 shadow-lg border border-gray-100 text-center space-y-3">
            <div className="relative w-24 h-24 sm:w-28 sm:h-28 mx-auto">
              {/* รูปวงกลมโปรไฟล์ */}
              <div className="w-24 h-24 sm:w-28 sm:h-28 bg-gray-100 rounded-full border-4 border-[#15803d] shadow-md overflow-hidden flex items-center justify-center text-2xl sm:text-3xl font-extrabold text-gray-400 shrink-0">
                {userInfo?.avatar_url ? (
                  <img src={userInfo.avatar_url} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  <span>{userInfo?.name ? userInfo.name.charAt(0) : 'U'}</span>
                )}
              </div>

              {/* ปุ่มไอคอนกล้อง */}
              <label className={`absolute bottom-0 right-0 bg-[#15803d] hover:bg-emerald-800 text-white w-8 h-8 sm:w-9 sm:h-9 rounded-full shadow-md flex items-center justify-center cursor-pointer transition transform active:scale-95 border-2 border-white z-10 ${
                isUploading ? 'opacity-70 cursor-not-allowed' : ''
              }`}>
                {isUploading ? (
                  <Loader2 size={16} className="animate-spin text-white" />
                ) : (
                  <Camera size={16} />
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                  style={{ display: 'none' }}
                  disabled={isUploading}
                />
              </label>
            </div>

            <div className="min-w-0">
              <h2 className="font-extrabold text-gray-800 text-lg sm:text-xl break-words">{userInfo?.name || 'พนักงาน'}</h2>
              <div className="flex flex-wrap items-center justify-center gap-1.5 mt-1.5">
                <span className="inline-block px-3 py-1 bg-gray-100 text-gray-700 text-xs font-bold rounded-full border border-gray-200">
                  {userInfo?.position || 'พนักงานเสิร์ฟ'}
                </span>
                <span
                  className={`inline-block px-3 py-1 text-xs font-bold rounded-full border ${
                    isPartTime
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-emerald-50 text-[#15803d] border-emerald-200/80'
                  }`}
                >
                  {employmentLabel}
                </span>
              </div>
            </div>
          </div>

          {/* 2 คอลัมน์บนจอใหญ่ (md ขึ้นไป) และเรียงลงล่างบนมือถือ */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 items-start">
            {/* 1. ข้อมูลการทำงาน */}
            <div className="bg-white p-4 sm:p-5 rounded-3xl shadow-sm border border-gray-100 space-y-3">
              <div className="flex items-center space-x-2 text-[#15803d] font-extrabold text-xs sm:text-sm border-b pb-2.5">
                <Store size={18} className="shrink-0" />
                <span>ข้อมูลการทำงาน & สาขา</span>
              </div>

              <div className="space-y-2 text-xs sm:text-sm">
                <div className="flex justify-between items-center gap-2 py-1.5 border-b border-gray-50">
                  <span className="text-gray-400 shrink-0">ร้านที่สังกัด:</span>
                  <span className="font-bold text-gray-800 text-right break-words">{displayShopName}</span>
                </div>

                <div className="flex justify-between items-center gap-2 py-1.5 border-b border-gray-50">
                  <span className="text-gray-400 shrink-0">ประเภทพนักงาน:</span>
                  <span
                    className={`font-bold px-2.5 py-0.5 rounded-lg text-xs shrink-0 ${
                      isPartTime
                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                        : 'bg-emerald-50 text-[#15803d] border border-emerald-200'
                    }`}
                  >
                    {employmentLabel}
                  </span>
                </div>

                <div className="flex justify-between items-center gap-2 py-1.5 border-b border-gray-50">
                  <span className="text-gray-400 shrink-0">เวลาเข้า - ออกงาน:</span>
                  {userInfo?.is_flexible_shift || (isPartTime && (!userInfo?.work_start || !userInfo?.work_end)) ? (
                    <span className="font-bold text-amber-700 text-right">
                      ตามตารางกะงาน
                    </span>
                  ) : (
                    <span className="font-bold font-mono text-emerald-700 text-right">
                      {workStartDisplay} น. - {workEndDisplay} น.
                    </span>
                  )}
                </div>

                <div className="flex justify-between items-center gap-2 py-1.5 border-b border-gray-50">
                  <span className="text-gray-400 shrink-0">วันหยุดประจำสัปดาห์:</span>
                  <span className="font-bold text-purple-700 text-right">
                    {userInfo?.is_flexible_shift ? 'ตามตารางกะงาน' : (userInfo?.off_day || 'ไม่มีวันหยุด')}
                  </span>
                </div>

                <div className="flex justify-between items-center gap-2 py-1.5">
                  <span className="text-gray-400 shrink-0">อัตราค่าจ้าง:</span>
                  <span className="font-extrabold text-gray-800 font-mono text-right">
                    ฿{Number(userInfo?.salary_rate || 0).toLocaleString()} / {salaryUnitLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* 2. ข้อมูลบัญชีรับเงิน */}
            <div className="bg-white p-4 sm:p-5 rounded-3xl shadow-sm border border-gray-100 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b pb-2.5">
                <div className="flex items-center space-x-2 text-[#15803d] font-extrabold text-xs sm:text-sm">
                  <CreditCard size={18} className="shrink-0" />
                  <span>ข้อมูลบัญชีรับเงิน</span>
                </div>
                <button
                  type="button"
                  onClick={openBankModal}
                  className="flex items-center space-x-1 text-xs font-bold text-[#15803d] bg-emerald-50 hover:bg-emerald-100 px-3 py-1 rounded-xl transition cursor-pointer shrink-0"
                >
                  <Edit3 size={14} />
                  <span>แก้ไข</span>
                </button>
              </div>

              <div className="space-y-2 text-xs sm:text-sm">
                <div className="flex justify-between items-center gap-2 py-1.5 border-b border-gray-50">
                  <span className="text-gray-400 shrink-0">ธนาคาร:</span>
                  <span className="font-bold text-emerald-800 text-right">{userInfo?.bank_name || 'ไม่ระบุ'}</span>
                </div>

                <div className="flex justify-between items-center gap-2 py-1.5 border-b border-gray-50">
                  <span className="text-gray-400 shrink-0">เลขบัญชี/พร้อมเพย์:</span>
                  <span className="font-bold font-mono text-gray-800 text-right break-all">{userInfo?.bank_account_no || 'ไม่ระบุ'}</span>
                </div>

                <div className="flex justify-between items-center gap-2 py-1.5 border-b border-gray-50">
                  <span className="text-gray-400 shrink-0">ชื่อบัญชี:</span>
                  <span className="font-semibold text-gray-700 text-right break-words">{userInfo?.bank_account_name || userInfo?.name}</span>
                </div>

                {/* ส่วนแสดง QR Code */}
                <div className="pt-2 text-center">
                  <span className="text-xs text-gray-400 block mb-2 font-medium">รูป QR Code สำหรับรับเงิน</span>
                  {userInfo?.qr_code_url ? (
                    <div className="w-32 h-32 sm:w-36 sm:h-36 bg-gray-50 p-2 rounded-2xl border mx-auto shadow-sm overflow-hidden">
                      <img src={userInfo.qr_code_url} alt="QR Code" className="w-full h-full object-contain rounded-xl" />
                    </div>
                  ) : (
                    <div className="p-3 bg-gray-50 rounded-2xl border text-xs text-gray-400 italic">
                      ยังไม่ได้แนบรูป QR Code รับเงิน
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 3. ความปลอดภัย & การจัดการ */}
          <div className="bg-white p-4 sm:p-5 rounded-3xl shadow-sm border border-gray-100 space-y-3">
            <div className="flex items-center space-x-2 text-[#15803d] font-extrabold text-xs sm:text-sm border-b pb-2.5">
              <ShieldCheck size={18} className="shrink-0" />
              <span>ความปลอดภัย & การจัดการ</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={openPinModal}
                className="w-full p-3.5 rounded-2xl bg-gray-50 hover:bg-emerald-50/60 border border-gray-100 flex items-center justify-between gap-2 text-xs sm:text-sm transition group cursor-pointer"
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                    <Key size={18} />
                  </div>
                  <div className="text-left min-w-0">
                    <h4 className="font-bold text-gray-800 group-hover:text-emerald-800 truncate">เปลี่ยนรหัส PIN เข้างาน</h4>
                    <p className="text-[10px] sm:text-xs text-gray-400">
                      รหัสปัจจุบัน: {'•'.repeat(String(userInfo?.pin_code || '1234').length)}
                    </p>
                  </div>
                </div>
                <span className="text-xs text-emerald-700 font-bold bg-white px-3 py-1 rounded-xl border border-gray-200 shrink-0">
                  แก้ไข
                </span>
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="w-full p-3.5 rounded-2xl bg-red-50 hover:bg-red-100 border border-red-100 flex items-center justify-between text-xs sm:text-sm transition text-red-600 font-bold active:scale-[0.98] cursor-pointer"
              >
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 bg-red-100 text-red-600 rounded-xl flex items-center justify-center shrink-0">
                    <LogOut size={18} />
                  </div>
                  <span>ออกจากระบบ</span>
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL แก้ไขข้อมูลบัญชี & QR CODE */}
      {showBankModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-xs sm:text-sm max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <CreditCard size={18} />
                </div>
                <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">แก้ไขข้อมูลบัญชีรับเงิน</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowBankModal(false)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center font-bold transition cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveBankInfo} className="space-y-3.5">
              <div>
                <label className="font-bold text-gray-700 block mb-1">เลือกธนาคาร</label>
                <select
                  value={bankForm.bank_name}
                  onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-medium text-xs sm:text-sm cursor-pointer box-border"
                >
                  {hasCustomBankOption && (
                    <option value={bankForm.bank_name}>{bankForm.bank_name}</option>
                  )}
                  {BANK_OPTIONS.map((bank) => (
                    <option key={bank.value} value={bank.value}>
                      {bank.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">เลขที่บัญชี / เบอร์พร้อมเพย์</label>
                <input
                  type="text"
                  placeholder="เช่น 020-x-xxxxx-x"
                  value={bankForm.bank_account_no}
                  onChange={(e) => setBankForm({ ...bankForm, bank_account_no: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 font-mono focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm box-border"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">ชื่อบัญชี</label>
                <input
                  type="text"
                  placeholder="ชื่อ-นามสกุล เจ้าของบัญชี"
                  value={bankForm.bank_account_name}
                  onChange={(e) => setBankForm({ ...bankForm, bank_account_name: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-semibold box-border"
                  required
                />
              </div>

              {/* อัปโหลด QR Code */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="font-bold text-gray-700 block">แนบรูป QR Code สแกนจ่ายเงิน</label>
                  {bankForm.qr_code_url && (
                    <button
                      type="button"
                      onClick={() => setBankForm({ ...bankForm, qr_code_url: null })}
                      className="text-red-500 hover:text-red-700 text-xs flex items-center space-x-0.5 cursor-pointer"
                    >
                      <Trash2 size={13} />
                      <span>ลบรูป</span>
                    </button>
                  )}
                </div>

                {bankForm.qr_code_url ? (
                  <div className="border border-emerald-200 rounded-2xl p-2 bg-emerald-50/40 text-center">
                    <img
                      src={bankForm.qr_code_url}
                      alt="QR Code Preview"
                      className="w-32 h-32 object-contain mx-auto rounded-xl shadow-sm bg-white p-1"
                    />
                    <span className="text-xs text-emerald-700 font-bold block mt-1.5">✓ เลือกรูป QR Code แล้ว</span>
                  </div>
                ) : (
                  <label className="border-2 border-dashed border-gray-300 hover:border-emerald-500 rounded-2xl p-4 flex flex-col items-center justify-center bg-gray-50 cursor-pointer transition group">
                    <QrCode size={26} className="text-gray-400 group-hover:text-emerald-600 mb-1" />
                    <span className="text-xs sm:text-sm font-bold text-gray-600 group-hover:text-emerald-800">คลิกเพื่ออัปโหลด QR Code</span>
                    <span className="text-[10px] sm:text-xs text-gray-400">รองรับไฟล์ JPG, PNG (ไม่เกิน 10 MB)</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleQrUpload}
                      className="hidden"
                      style={{ display: 'none' }}
                    />
                  </label>
                )}
              </div>

              <button
                type="submit"
                disabled={isSavingBank}
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm active:scale-95 disabled:bg-gray-400 mt-2 cursor-pointer"
              >
                {isSavingBank ? 'กำลังบันทึก...' : 'บันทึกข้อมูลบัญชี'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL เปลี่ยนรหัส PIN */}
      {showPinModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-xs sm:text-sm max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
                  <Lock size={18} />
                </div>
                <h3 className="font-extrabold text-gray-800 text-sm sm:text-base">เปลี่ยนรหัส PIN เข้าใช้งาน</h3>
              </div>
              <button
                type="button"
                onClick={closePinModal}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center font-bold transition cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {pinError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-600 rounded-xl text-xs sm:text-sm font-semibold flex items-center space-x-1.5">
                <AlertCircle size={16} className="shrink-0" />
                <span>{pinError}</span>
              </div>
            )}

            {pinSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs sm:text-sm font-semibold flex items-center space-x-1.5">
                <CheckCircle2 size={16} className="shrink-0" />
                <span>{pinSuccess}</span>
              </div>
            )}

            <form onSubmit={handleChangePin} className="space-y-3">
              <div>
                <label className="font-bold text-gray-700 block mb-1">รหัส PIN เดิม</label>
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="ป้อน PIN เดิม"
                  value={pinForm.currentPin}
                  onChange={(e) => setPinForm({ ...pinForm, currentPin: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 text-center font-mono font-bold text-sm sm:text-base focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">รหัส PIN ใหม่</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  maxLength={6}
                  placeholder="ป้อน PIN ใหม่ (4-6 ตัว)"
                  value={pinForm.newPin}
                  onChange={(e) => setPinForm({ ...pinForm, newPin: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 text-center font-mono font-bold text-sm sm:text-base focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">ยืนยันรหัส PIN ใหม่</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  maxLength={6}
                  placeholder="ป้อน PIN ใหม่ อีกครั้ง"
                  value={pinForm.confirmPin}
                  onChange={(e) => setPinForm({ ...pinForm, confirmPin: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 text-center font-mono font-bold text-sm sm:text-base focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={isSavingPin}
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm active:scale-95 disabled:bg-gray-400 mt-2 cursor-pointer"
              >
                {isSavingPin ? 'กำลังบันทึก...' : 'บันทึกรหัส PIN ใหม่'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION BAR จัดกลางตามทุกขนาดหน้าจอ */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md sm:max-w-lg bg-white/95 backdrop-blur-md rounded-3xl shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('home') : onBack())}
          className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={22} className="text-gray-400" />
          <span className="text-[10px] sm:text-xs mt-0.5">หน้าแรก</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('payroll') : onBack())}
          className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Wallet size={22} className="text-gray-400" />
          <span className="text-[10px] sm:text-xs mt-0.5">เงินเดือน</span>
        </button>

        <button
          type="button"
          className="flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer"
        >
          <User size={22} className="text-[#15803d]" />
          <span className="text-[10px] sm:text-xs mt-0.5">ฉัน</span>
        </button>
      </div>
    </div>
  );
}