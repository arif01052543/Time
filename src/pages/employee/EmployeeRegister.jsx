import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, User, CreditCard, QrCode,
  CheckCircle2, UserPlus, Upload, Clock, LogIn, Store, Lock, Search
} from 'lucide-react';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ยิงคำสั่ง Supabase ซ้ำอัตโนมัติกรณีสัญญาณเน็ตบนมือถือ/iOS สะดุดชั่วขณะ
const runWithRetry = async (fn, retries = 2, delayMs = 600) => {
  let lastError;
  for (let i = 0; i <= retries; i++) {
    try {
      const result = await fn();
      if (result?.error) {
        const msg = String(result.error.message || '');
        if ((msg.includes('Load failed') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) && i < retries) {
          await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
          continue;
        }
      }
      return result;
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || err || '');
      if ((msg.includes('Load failed') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) && i < retries) {
        await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
};

// บีบอัดรูปภาพก่อนแปลงเป็น Base64 ป้องกันไฟล์ใหญ่จากกล้องมือถือจนส่งไม่ผ่าน
const compressImageFile = (file, maxWidth = 540, quality = 0.8, maxBytes = 480000) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        let width = Math.min(img.width, maxWidth);
        let q = quality;
        let dataUrl = '';

        for (let attempt = 0; attempt < 4; attempt++) {
          const scale = width / img.width;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          dataUrl = canvas.toDataURL('image/jpeg', q);
          if (dataUrl.length <= maxBytes) break;
          width = Math.round(width * 0.78);
          q = Math.max(0.5, q - 0.12);
        }

        if (dataUrl.length > maxBytes) {
          reject(new Error('ไฟล์รูปมีขนาดใหญ่เกินไป กรุณาเลือกรูปอื่น'));
          return;
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพนี้ได้'));
      img.src = event.target.result;
    };
    reader.onerror = () => reject(new Error('ไม่สามารถเปิดไฟล์รูปภาพนี้ได้'));
    reader.readAsDataURL(file);
  });

const formatFriendlyError = (err) => {
  const msg = String(err?.message || err || '');
  if (msg.includes('Load failed') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
    return 'การเชื่อมต่ออินเทอร์เน็ตขัดข้อง กรุณาตรวจสอบสัญญาณแล้วลองกดส่งใหม่อีกครั้ง';
  }
  return msg;
};

export default function EmployeeRegister({ initialShopId, onBack, onRegisterSuccess }) {
  const [lockedShop, setLockedShop] = useState(null);
  const [isShopFromLink, setIsShopFromLink] = useState(false);
  const [shopCodeInput, setShopCodeInput] = useState('');
  const [shopLoading, setShopLoading] = useState(false);
  const [shopError, setShopError] = useState('');

  const [loading, setLoading] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    pin_code: '',
    position: 'พนักงานทั่วไป',
    employment_type: 'full_time',
    shop_id: '',
    bank_name: 'กสิกรไทย',
    bank_account_no: '',
    bank_account_name: '',
    qr_code_url: '',
    avatar_url: ''
  });

  const latestShopReqRef = useRef(0);

  useEffect(() => {
    setActiveShopId('');
    const params = new URLSearchParams(window.location.search);
    const targetShopId = initialShopId || params.get('shop');
    if (targetShopId) {
      fetchSingleShop(targetShopId, true);
    }
    return () => {
      latestShopReqRef.current += 1;
    };
  }, [initialShopId]);

  // ดึงข้อมูลเฉพาะร้านเดียวผ่าน RPC (รองรับทั้งรหัสเพียวๆ และลิงก์เต็ม)
  const fetchSingleShop = async (shopIdToFind, isFromLink = false) => {
    let cleanId = String(shopIdToFind || '').trim();

    if (cleanId.includes('shop=')) {
      const match = cleanId.match(/[?&]shop=([^&#]+)/);
      if (match && match[1]) {
        try {
          cleanId = decodeURIComponent(match[1]).trim();
        } catch {
          cleanId = match[1].trim();
        }
      }
    }

    if (!cleanId) {
      setShopError('กรุณากรอกรหัสร้าน');
      return;
    }

    if (!UUID_REGEX.test(cleanId)) {
      setLockedShop(null);
      setFormData((prev) => ({ ...prev, shop_id: '' }));
      setShopError(
        isFromLink
          ? 'ลิงก์สมัครไม่ถูกต้อง กรุณาตรวจสอบลิงก์กับเจ้าของร้านอีกครั้ง'
          : 'รูปแบบรหัสร้านไม่ถูกต้อง กรุณาคัดลอกรหัสร้านจากเจ้าของร้านอีกครั้ง'
      );
      return;
    }

    const reqId = ++latestShopReqRef.current;
    setShopLoading(true);
    setShopError('');
    try {
      const { data, error } = await runWithRetry(() =>
        supabase.rpc('lookup_shop_for_register', { p_shop_id: cleanId })
      );

      if (reqId !== latestShopReqRef.current) return;

      if (error || !data) {
        setLockedShop(null);
        setFormData((prev) => ({ ...prev, shop_id: '' }));
        setShopError(
          error
            ? formatFriendlyError(error)
            : isFromLink
            ? 'ลิงก์สมัครไม่ถูกต้อง หรือไม่พบร้านค้านี้ในระบบ'
            : 'ไม่พบรหัสร้านนี้ กรุณาตรวจสอบกับเจ้าของร้านอีกครั้ง'
        );
        return;
      }

      if (data.is_available === false) {
        setLockedShop(null);
        setFormData((prev) => ({ ...prev, shop_id: '' }));
        setShopError('ร้านค้านี้ถูกระงับการใช้งานหรือหมดอายุแล้ว กรุณาติดต่อเจ้าของร้าน');
        return;
      }

      setLockedShop(data);
      setIsShopFromLink(isFromLink);
      setFormData((prev) => ({ ...prev, shop_id: data.id }));
    } catch (err) {
      if (reqId !== latestShopReqRef.current) return;
      setLockedShop(null);
      setFormData((prev) => ({ ...prev, shop_id: '' }));
      setShopError(formatFriendlyError(err) || 'ไม่พบรหัสร้านนี้ในระบบ');
    } finally {
      if (reqId === latestShopReqRef.current) {
        setShopLoading(false);
      }
    }
  };

  const handleChangeShop = () => {
    setLockedShop(null);
    setIsShopFromLink(false);
    setShopError('');
    setFormData((prev) => ({ ...prev, shop_id: '' }));
  };

  const handleFileUpload = async (e, fieldName) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type || !file.type.startsWith('image/')) {
      alert('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      alert('ไฟล์รูปภาพมีขนาดใหญ่เกิน 15 MB กรุณาเลือกรูปอื่น');
      return;
    }

    try {
      // QR Code เก็บความคมชัดสูงกว่าเล็กน้อย (640px) ส่วนรูปโปรไฟล์ย่อที่ 480px
      const targetWidth = fieldName === 'qr_code_url' ? 640 : 480;
      const maxBytes = fieldName === 'qr_code_url' ? 680000 : 480000;
      const compressedDataUrl = await compressImageFile(file, targetWidth, 0.82, maxBytes);
      setFormData((prev) => ({ ...prev, [fieldName]: compressedDataUrl }));
    } catch (err) {
      alert(err?.message || 'ไม่สามารถประมวลผลรูปภาพได้ กรุณาเลือกรูปอื่น');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!lockedShop || !formData.shop_id) {
      alert('กรุณาระบุรหัสร้านและกดตรวจสอบร้านก่อนลงทะเบียน');
      return;
    }

    const cleanName = formData.name.trim();
    if (!cleanName) {
      alert('กรุณากรอกชื่อ - นามสกุล');
      return;
    }

    const cleanPosition = formData.position.trim() || 'พนักงานทั่วไป';
    const cleanPhone = formData.pin_code.replace(/\D/g, '');
    if (cleanPhone.length < 9 || cleanPhone.length > 10) {
      alert('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)');
      return;
    }

    setLoading(true);
    try {
      const { error } = await runWithRetry(() =>
        supabase.rpc('register_employee', {
          p_shop_id: lockedShop.id,
          p_name: cleanName,
          p_phone: cleanPhone,
          p_position: cleanPosition,
          p_employment_type: formData.employment_type,
          p_bank_name: formData.bank_name,
          p_bank_account_no: formData.bank_account_no.trim(),
          p_bank_account_name: formData.bank_account_name.trim(),
          p_qr_code_url: formData.qr_code_url || null,
          p_avatar_url: formData.avatar_url || null
        })
      );

      if (error) throw error;

      setIsSubmitted(true);
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการลงทะเบียน: ' + formatFriendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">

      {/* แสดงหน้าส่งคำขอสำเร็จ */}
      {isSubmitted ? (
        <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 text-center animate-in fade-in zoom-in duration-200">
          <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-gray-100 max-w-md w-full space-y-5 text-center box-border">
            <div className="w-16 h-16 sm:w-20 sm:h-20 bg-emerald-100 text-[#15803d] rounded-full flex items-center justify-center shadow-inner mx-auto shrink-0">
              <CheckCircle2 size={40} className="sm:w-12 sm:h-12" strokeWidth={2.5} />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg sm:text-2xl font-extrabold text-gray-800">ส่งคำขอลงทะเบียนสำเร็จ!</h2>
              <p className="text-xs sm:text-sm text-gray-500 max-w-xs mx-auto leading-relaxed">
                ข้อมูลของคุณถูกส่งไปยังร้าน <strong className="text-emerald-700">{lockedShop?.shop_name}</strong> เรียบร้อยแล้ว กรุณารอแอดมินอนุมัติเข้าสู่ระบบ
              </p>
            </div>

            <div className="w-full bg-amber-50 border border-amber-200/80 rounded-2xl p-3 sm:p-3.5 text-xs sm:text-sm text-amber-800 font-medium flex items-center justify-center space-x-2">
              <Clock size={16} className="shrink-0 text-amber-600" />
              <span className="truncate">สถานะปัจจุบัน: <strong className="font-bold">รอแอดมินตรวจสอบ</strong></span>
            </div>

            <button
              type="button"
              onClick={() => (onRegisterSuccess ? onRegisterSuccess() : onBack())}
              className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-lg transition text-xs sm:text-sm flex items-center justify-center space-x-2 active:scale-95 cursor-pointer mt-2"
            >
              <LogIn size={18} />
              <span>กลับสู่หน้าเข้าสู่ระบบ</span>
            </button>
          </div>
        </div>
      ) : (
        /* ฟอร์มลงทะเบียนปกติ */
        <div className="flex-1 pb-10 w-full">

          {/* Header สีเขียวทรงโค้ง */}
          <div className="bg-[#15803d] p-4 sm:p-6 text-white rounded-b-3xl sm:rounded-b-4xl shadow-md sticky top-0 z-20 w-full">
            <div className="max-w-2xl lg:max-w-3xl mx-auto flex items-center space-x-3">
              <button
                type="button"
                onClick={onBack}
                className="w-9 h-9 sm:w-10 sm:h-10 bg-white/10 hover:bg-white/20 rounded-2xl flex items-center justify-center transition backdrop-blur-sm active:scale-95 cursor-pointer shrink-0"
              >
                <ArrowLeft size={18} className="sm:w-5 sm:h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-extrabold text-base sm:text-lg leading-tight truncate">ลงทะเบียนพนักงานใหม่</h1>
                <p className="text-[11px] sm:text-xs text-emerald-100 font-light truncate">
                  กรอกข้อมูลเพื่อส่งคำขออนุมัติเข้าใช้งาน
                </p>
              </div>
            </div>
          </div>

          {/* คอนเทนเนอร์ฟอร์มลงทะเบียน */}
          <div className="max-w-2xl lg:max-w-3xl mx-auto p-3.5 sm:p-6 space-y-4 sm:space-y-6">
            <form id="register-form" onSubmit={handleSubmit} className="space-y-4 sm:space-y-5 text-xs sm:text-sm w-full">

              {/* ข้อมูลส่วนตัว */}
              <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-gray-100 space-y-3.5 w-full box-border">
                <div className="flex items-center space-x-2 text-gray-800 font-extrabold text-sm sm:text-base border-b border-gray-100 pb-2.5">
                  <User size={18} className="text-[#15803d] shrink-0" />
                  <span>ข้อมูลส่วนตัว</span>
                </div>

                {/* ส่วนแสดงชื่อร้านที่ล็อกไว้ หรือ ช่องกรอกรหัสร้าน */}
                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">
                    ร้านที่ทำงาน/สาขา
                  </label>

                  {shopLoading ? (
                    <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-gray-500 text-xs sm:text-sm">
                      กำลังตรวจสอบข้อมูลร้าน...
                    </div>
                  ) : lockedShop ? (
                    <div className="p-3 sm:p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <Store size={18} className="text-[#15803d] shrink-0" />
                        <span className="font-bold text-emerald-900 text-xs sm:text-sm truncate">
                          {lockedShop.shop_name}
                        </span>
                      </div>
                      <div className="flex items-center space-x-1.5 shrink-0">
                        {!isShopFromLink && (
                          <button
                            type="button"
                            onClick={handleChangeShop}
                            className="text-[10px] sm:text-xs bg-white hover:bg-gray-100 text-gray-600 px-2.5 py-1 rounded-lg font-bold border border-gray-200 cursor-pointer"
                          >
                            เปลี่ยน
                          </button>
                        )}
                        <span className="text-[10px] sm:text-xs bg-white text-emerald-700 px-2.5 py-1 rounded-lg font-bold border border-emerald-200 flex items-center space-x-1">
                          <Lock size={11} />
                          <span>ล็อกสาขาแล้ว</span>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={shopCodeInput}
                          onChange={(e) => setShopCodeInput(e.target.value)}
                          placeholder="วางลิงก์หรือรหัสร้านที่ได้รับจากแอดมิน"
                          className="flex-1 min-w-0 p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono box-border"
                        />
                        <button
                          type="button"
                          disabled={shopLoading}
                          onClick={() => fetchSingleShop(shopCodeInput, false)}
                          className="w-full sm:w-auto px-4 py-2.5 sm:py-3 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 shrink-0 cursor-pointer transition"
                        >
                          <Search size={15} />
                          <span>ตรวจสอบร้าน</span>
                        </button>
                      </div>
                      {shopError ? (
                        <p className="text-[11px] text-red-600 font-medium">{shopError}</p>
                      ) : (
                        <p className="text-[11px] text-gray-400">
                          แนะนำให้เข้าผ่านลิงก์หรือสแกน QR Code จากเจ้าของร้านเพื่อระบุสาขาอัตโนมัติ
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">ชื่อ - นามสกุล</label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="เช่น สมชาย ใจดี"
                    className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm box-border"
                    required
                  />
                </div>

                {/* Grid 1 คอลัมน์บนมือถือ และ 2 คอลัมน์บนจอใหญ่ */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full box-border">
                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 text-xs sm:text-sm">เบอร์โทรศัพท์ (10 หลัก)</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={14}
                      value={formData.pin_code}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          pin_code: e.target.value.replace(/\D/g, '').slice(0, 10)
                        }))
                      }
                      placeholder="08XXXXXXXX"
                      className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 text-center font-mono focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-bold box-border"
                      required
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 text-xs sm:text-sm">ประเภทการจ้าง</label>
                    <select
                      value={formData.employment_type}
                      onChange={(e) => setFormData((prev) => ({ ...prev, employment_type: e.target.value }))}
                      className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-medium text-xs sm:text-sm text-gray-800 cursor-pointer box-border"
                    >
                      <option value="full_time">ประจำ</option>
                      <option value="part_time">พาร์ทไทม์</option>
                    </select>
                  </div>
                </div>

                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">ตำแหน่งงาน</label>
                  <input
                    type="text"
                    value={formData.position}
                    onChange={(e) => setFormData((prev) => ({ ...prev, position: e.target.value }))}
                    placeholder="เช่น พนักงานเสิร์ฟ, บาริสต้า"
                    className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm box-border"
                    required
                  />
                </div>

                {/* รูปโปรไฟล์ */}
                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">รูปโปรไฟล์</label>
                  <div className="flex items-center justify-between sm:justify-start gap-3 bg-gray-50 p-2.5 rounded-xl border border-dashed border-gray-300 w-full box-border">
                    <label className="cursor-pointer bg-white border border-gray-200 text-gray-700 px-3 py-2 rounded-lg font-bold text-xs sm:text-sm flex items-center space-x-1.5 hover:bg-gray-100 transition shadow-sm shrink-0 active:scale-95">
                      <Upload size={15} className="text-emerald-600 shrink-0" />
                      <span>อัปโหลดรูป</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileUpload(e, 'avatar_url')}
                        className="hidden"
                        style={{ display: 'none' }}
                      />
                    </label>
                    {formData.avatar_url && (
                      <div className="w-9 h-9 rounded-full overflow-hidden border border-emerald-300 shrink-0 shadow-sm">
                        <img src={formData.avatar_url} alt="Profile" className="w-full h-full object-cover" />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* ข้อมูลบัญชีรับเงิน */}
              <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-sm border border-gray-100 space-y-3.5 w-full box-border">
                <div className="flex items-center space-x-2 text-gray-800 font-extrabold text-sm sm:text-base border-b border-gray-100 pb-2.5">
                  <CreditCard size={18} className="text-[#15803d] shrink-0" />
                  <span className="truncate">ข้อมูลบัญชีรับเงิน & QR Code</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full box-border">
                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 text-xs sm:text-sm">ธนาคาร</label>
                    <select
                      value={formData.bank_name}
                      onChange={(e) => setFormData((prev) => ({ ...prev, bank_name: e.target.value }))}
                      className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-medium text-xs sm:text-sm text-gray-800 cursor-pointer box-border"
                    >
                      <option value="กสิกรไทย">กสิกรไทย (KBANK)</option>
                      <option value="ไทยพาณิชย์">ไทยพาณิชย์ (SCB)</option>
                      <option value="กรุงเทพ">กรุงเทพ (BBL)</option>
                      <option value="กรุงไทย">กรุงไทย (KTB)</option>
                      <option value="กรุงศรี">กรุงศรี (BAY)</option>
                      <option value="ออมสิน">ออมสิน (GSB)</option>
                      <option value="พร้อมเพย์">พร้อมเพย์ (PromptPay)</option>
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 text-xs sm:text-sm">เลขบัญชี / พร้อมเพย์</label>
                    <input
                      type="text"
                      value={formData.bank_account_no}
                      onChange={(e) => setFormData((prev) => ({ ...prev, bank_account_no: e.target.value }))}
                      placeholder="xxx-x-xxxxx-x"
                      className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono box-border"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">ชื่อบัญชี</label>
                  <input
                    type="text"
                    value={formData.bank_account_name}
                    onChange={(e) => setFormData((prev) => ({ ...prev, bank_account_name: e.target.value }))}
                    placeholder="นาย สมชาย ใจดี"
                    className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm box-border"
                  />
                </div>

                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">รูป QR Code รับเงินเดือน</label>
                  <div className="flex items-center justify-between sm:justify-start gap-3 bg-gray-50 p-2.5 rounded-xl border border-dashed border-gray-300 w-full box-border">
                    <label className="cursor-pointer bg-white border border-gray-200 text-gray-700 px-3 py-2 rounded-lg font-bold text-xs sm:text-sm flex items-center space-x-1.5 hover:bg-gray-100 transition shadow-sm shrink-0 active:scale-95">
                      <QrCode size={15} className="text-emerald-600 shrink-0" />
                      <span>แนบรูป QR Code</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileUpload(e, 'qr_code_url')}
                        className="hidden"
                        style={{ display: 'none' }}
                      />
                    </label>
                    {formData.qr_code_url && (
                      <div className="w-10 h-10 border rounded-lg overflow-hidden bg-white shrink-0 shadow-sm">
                        <img src={formData.qr_code_url} alt="QR Code" className="w-full h-full object-cover" />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* ปุ่มส่งคำขอลงทะเบียน */}
              <button
                type="submit"
                disabled={loading || !lockedShop}
                className="w-full py-3.5 sm:py-4 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-lg transition text-xs sm:text-sm flex items-center justify-center space-x-2 active:scale-[0.98] cursor-pointer disabled:cursor-not-allowed"
              >
                <UserPlus size={18} className="shrink-0" />
                <span>{loading ? 'กำลังส่งคำขอ...' : 'ส่งคำขอลงทะเบียน'}</span>
              </button>

            </form>
          </div>
        </div>
      )}

    </div>
  );
}