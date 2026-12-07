import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import { 
  ArrowLeft, User, CreditCard, QrCode, 
  CheckCircle2, UserPlus, Upload, Clock, LogIn, Store, Lock, Search
} from 'lucide-react';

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
const compressImageFile = (file, maxWidth = 540, quality = 0.8) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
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

  // ตรวจสอบ shop_id จาก props หรือ URL (?shop=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const targetShopId = initialShopId || params.get('shop');
    if (targetShopId) {
      fetchSingleShop(targetShopId, true);
    }
  }, [initialShopId]);

  // ดึงข้อมูลเฉพาะร้านเดียวตาม ID (รองรับทั้งรหัสเพียวๆ และลิงก์เต็ม)
  const fetchSingleShop = async (shopIdToFind, isFromLink = false) => {
    let cleanId = String(shopIdToFind || '').trim();
    
    // ถ้าพนักงานเอาลิงก์เต็มมาวางในช่อง ให้ดึงเฉพาะค่าหลัง ?shop=
    if (cleanId.includes('shop=')) {
      const match = cleanId.match(/[?&]shop=([^&]+)/);
      if (match && match[1]) {
        cleanId = match[1].trim();
      }
    }

    if (!cleanId) {
      setShopError('กรุณากรอกรหัสร้าน');
      return;
    }

    setShopLoading(true);
    setShopError('');
    setActiveShopId(cleanId);
    try {
      const { data, error } = await runWithRetry(() =>
        supabase
          .from('shops')
          .select('id, shop_name, default_flexible_shift, default_work_start, default_work_end, default_off_day')
          .eq('id', cleanId)
          .single()
      );

      if (error || !data) {
        setActiveShopId('');
        setLockedShop(null);
        setFormData(prev => ({ ...prev, shop_id: '' }));
        setShopError(
          isFromLink
            ? 'ลิงก์สมัครไม่ถูกต้อง หรือไม่พบร้านค้านี้ในระบบ'
            : 'ไม่พบรหัสร้านนี้ กรุณาตรวจสอบกับเจ้าของร้านอีกครั้ง'
        );
        return;
      }

      setLockedShop(data);
      setFormData(prev => ({ ...prev, shop_id: data.id }));
    } catch (err) {
      setActiveShopId('');
      setLockedShop(null);
      setFormData(prev => ({ ...prev, shop_id: '' }));
      const msg = String(err?.message || '');
      setShopError(
        msg.includes('Load failed') || msg.includes('Failed to fetch')
          ? 'สัญญาณอินเทอร์เน็ตขัดข้อง กรุณากดตรวจสอบร้านอีกครั้ง'
          : 'ไม่พบรหัสร้านนี้ในระบบ'
      );
    } finally {
      setShopLoading(false);
    }
  };

  const handleFileUpload = async (e, fieldName) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      // QR Code เก็บความคมชัดสูงกว่าเล็กน้อย (640px) ส่วนรูปโปรไฟล์ย่อที่ 480px
      const targetWidth = fieldName === 'qr_code_url' ? 640 : 480;
      const compressedDataUrl = await compressImageFile(file, targetWidth, 0.82);
      setFormData(prev => ({ ...prev, [fieldName]: compressedDataUrl }));
    } catch {
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData(prev => ({ ...prev, [fieldName]: reader.result }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!lockedShop || !formData.shop_id) {
      alert('กรุณาระบุรหัสร้านและกดตรวจสอบร้านก่อนลงทะเบียน');
      return;
    }

    const cleanPhone = formData.pin_code.replace(/\D/g, '');
    if (cleanPhone.length < 9 || cleanPhone.length > 10) {
      alert('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)');
      return;
    }

    setLoading(true);
    setActiveShopId(lockedShop.id);
    try {
      // เช็กเบอร์โทรศัพท์ซ้ำทั้งระบบ เพื่อกันล็อกอินชนกันข้ามร้าน
      const { data: dupPhone, error: phoneErr } = await runWithRetry(() =>
        supabase
          .from('users')
          .select('id')
          .eq('pin_code', cleanPhone)
      );

      if (phoneErr) throw phoneErr;
      if (dupPhone && dupPhone.length > 0) {
        alert(`เบอร์โทรศัพท์ "${cleanPhone}" ถูกใช้งานลงทะเบียนแล้ว กรุณาใช้เบอร์อื่น`);
        setLoading(false);
        return;
      }

      const defaultStart = lockedShop?.default_work_start || '16:00';
      const defaultEnd = lockedShop?.default_work_end || '00:00';
      const defaultOff = lockedShop?.default_off_day || 'ไม่มีวันหยุด';

      const payload = {
        name: formData.name.trim(),
        pin_code: cleanPhone,
        position: formData.position.trim() || 'พนักงานทั่วไป',
        employment_type: formData.employment_type,
        shop_id: lockedShop.id,
        bank_name: formData.bank_name,
        bank_account_no: formData.bank_account_no,
        bank_account_name: formData.bank_account_name,
        qr_code_url: formData.qr_code_url || null,
        avatar_url: formData.avatar_url || null,
        id_card_last4: cleanPhone.slice(-4) || '0000',
        role: 'employee',
        status: 'pending',
        salary_rate: 0,
        late_penalty_rate: 0,
        is_flexible_shift: Boolean(lockedShop?.default_flexible_shift),
        work_start: defaultStart,
        work_end: defaultEnd,
        off_day: defaultOff
      };

      const { error } = await runWithRetry(() =>
        supabase.from('users').insert([payload])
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
              onClick={() => onRegisterSuccess ? onRegisterSuccess() : onBack()}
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
                      <span className="text-[10px] sm:text-xs bg-white text-emerald-700 px-2.5 py-1 rounded-lg font-bold border border-emerald-200 flex items-center space-x-1 shrink-0">
                        <Lock size={11} />
                        <span>ล็อกสาขาแล้ว</span>
                      </span>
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
                          onClick={() => fetchSingleShop(shopCodeInput, false)}
                          className="w-full sm:w-auto px-4 py-2.5 sm:py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 shrink-0 cursor-pointer transition"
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
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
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
                      maxLength={10}
                      value={formData.pin_code}
                      onChange={(e) => setFormData({ ...formData, pin_code: e.target.value.replace(/\D/g, '') })}
                      placeholder="08XXXXXXXX"
                      className="w-full min-w-0 block p-2.5 sm:p-3 border rounded-xl bg-gray-50 text-center font-mono focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-bold box-border"
                      required
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 text-xs sm:text-sm">ประเภทการจ้าง</label>
                    <select
                      value={formData.employment_type}
                      onChange={(e) => setFormData({ ...formData, employment_type: e.target.value })}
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
                    onChange={(e) => setFormData({ ...formData, position: e.target.value })}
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
                      onChange={(e) => setFormData({ ...formData, bank_name: e.target.value })}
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
                      onChange={(e) => setFormData({ ...formData, bank_account_no: e.target.value })}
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
                    onChange={(e) => setFormData({ ...formData, bank_account_name: e.target.value })}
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
                className="w-full py-3.5 sm:py-4 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-lg transition text-xs sm:text-sm flex items-center justify-center space-x-2 active:scale-[0.98] cursor-pointer"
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