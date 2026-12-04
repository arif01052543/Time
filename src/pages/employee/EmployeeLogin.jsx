import React, { useState, useEffect } from 'react';
import { Clock, Store, UserPlus, LogIn, AlertCircle, Phone, UserCheck, Check } from 'lucide-react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import EmployeeRegister from './EmployeeRegister';

const STORAGE_EMP_PHONE_KEY = 'last_emp_phone';
const STORAGE_EMP_AUTO_LOGIN_KEY = 'timetrack_emp_auto_login';

export default function EmployeeLogin({ onLoginSuccess, onSwitchToAdmin }) {
  const [phone, setPhone] = useState(() => localStorage.getItem(STORAGE_EMP_PHONE_KEY) || '');
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [autoChecking, setAutoChecking] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [showRegister, setShowRegister] = useState(false);

  const urlParams = new URLSearchParams(window.location.search);
  const shopIdFromUrl = urlParams.get('shop');

  useEffect(() => {
    setActiveShopId('');

    const initRememberedEmployee = async () => {
      try {
        const autoLoginUserId = localStorage.getItem(STORAGE_EMP_AUTO_LOGIN_KEY);
        if (!autoLoginUserId) {
          setAutoChecking(false);
          return;
        }

        let query = supabase
          .from('users')
          .select('*')
          .eq('id', autoLoginUserId)
          .eq('role', 'employee');

        if (shopIdFromUrl) {
          query = query.eq('shop_id', shopIdFromUrl);
        }

        const { data: userData, error } = await query.maybeSingle();

        if (!error && userData && userData.status === 'approved') {
          if (userData.shop_id) {
            setActiveShopId(userData.shop_id);
          }
          onLoginSuccess(userData);
          return;
        } else {
          // หากบัญชีพ้นสภาพ/ถูกระงับ หรือเปิดลิงก์ร้านอื่น ให้ล้างค่า Auto-login ออก
          localStorage.removeItem(STORAGE_EMP_AUTO_LOGIN_KEY);
        }
      } catch (err) {
        console.warn('Employee auto-login check skipped:', err);
        localStorage.removeItem(STORAGE_EMP_AUTO_LOGIN_KEY);
      } finally {
        setAutoChecking(false);
      }
    };

    initRememberedEmployee();
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '');

    if (cleanPhone.length < 9 || cleanPhone.length > 10) {
      setErrorMsg('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setActiveShopId('');

    try {
      const formattedDash =
        cleanPhone.length === 10
          ? `${cleanPhone.slice(0, 3)}-${cleanPhone.slice(3, 6)}-${cleanPhone.slice(6)}`
          : cleanPhone;

      let query = supabase
        .from('users')
        .select('*')
        .eq('role', 'employee')
        .in('pin_code', [cleanPhone, formattedDash]);

      if (shopIdFromUrl) {
        query = query.eq('shop_id', shopIdFromUrl);
      }

      const { data: usersList, error } = await query;

      if (error) {
        console.error('Login error:', error);
        setErrorMsg('เกิดข้อผิดพลาดในการตรวจสอบข้อมูล: ' + error.message);
        return;
      }

      if (!usersList || usersList.length === 0) {
        setErrorMsg('ไม่พบเบอร์โทรศัพท์นี้ในระบบ กรุณาตรวจสอบเบอร์โทรหรือลงทะเบียนใหม่');
        return;
      }

      const userData = usersList.find((u) => u.status === 'approved') || usersList[0];

      if (userData.status === 'pending') {
        setErrorMsg('บัญชีของคุณอยู่ระหว่างรอแอดมินอนุมัติเข้าใช้งาน');
        return;
      }

      if (userData.status === 'rejected') {
        setErrorMsg('คำขอลงทะเบียนของคุณไม่ได้รับการอนุมัติ');
        return;
      }

      if (userData.status === 'inactive') {
        setErrorMsg('บัญชีของคุณถูกระงับการใช้งาน (พ้นสภาพพนักงาน) กรุณาติดต่อเจ้าของร้าน');
        return;
      }

      if (userData.status !== 'approved') {
        setErrorMsg('บัญชีของคุณยังไม่พร้อมใช้งาน กรุณาติดต่อเจ้าของร้าน');
        return;
      }

      // บันทึกหรือล้างค่าจดจำการเข้าสู่ระบบ
      if (rememberMe) {
        localStorage.setItem(STORAGE_EMP_PHONE_KEY, cleanPhone);
        localStorage.setItem(STORAGE_EMP_AUTO_LOGIN_KEY, String(userData.id));
      } else {
        localStorage.removeItem(STORAGE_EMP_PHONE_KEY);
        localStorage.removeItem(STORAGE_EMP_AUTO_LOGIN_KEY);
      }

      if (userData.shop_id) {
        setActiveShopId(userData.shop_id);
      }

      onLoginSuccess(userData);
    } catch (err) {
      setErrorMsg('เกิดข้อผิดพลาดในการเชื่อมต่อระบบ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setLoading(false);
    }
  };

  if (showRegister) {
    return (
      <EmployeeRegister
        onBack={() => setShowRegister(false)}
        onRegisterSuccess={() => setShowRegister(false)}
      />
    );
  }

  if (autoChecking) {
    return (
      <div className="min-h-screen w-full bg-emerald-50/40 flex flex-col items-center justify-center p-4">
        <div className="w-16 h-16 bg-[#15803d] text-white rounded-full flex items-center justify-center shadow-lg mb-4 animate-pulse">
          <Clock size={34} strokeWidth={2.5} />
        </div>
        <p className="text-sm font-bold text-gray-800">กำลังเข้าสู่ระบบลงเวลาอัตโนมัติ...</p>
        <p className="text-xs text-gray-400 mt-1">โปรดรอสักครู่</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-emerald-50/40 flex flex-col justify-between overflow-x-hidden">
      
      {/* Header สีเขียวสดใสสำหรับพนักงานลงเวลา */}
      <div className="bg-[#15803d] pt-4 pb-12 sm:pt-6 sm:pb-14 px-4 sm:px-8 text-center text-white rounded-b-3xl sm:rounded-b-4xl shadow-md w-full shrink-0 flex flex-col items-center">
        
        {/* แถบด้านบน: ปุ่มสลับไปหน้าเจ้าของร้าน */}
        <div className="w-full max-w-5xl flex justify-between items-center gap-2 mb-4">
          <span className="text-[11px] sm:text-xs font-mono uppercase tracking-widest text-emerald-200">
            TIME TRACK • STAFF
          </span>
          <button
            type="button"
            onClick={onSwitchToAdmin}
            className="bg-emerald-950 hover:bg-emerald-900 text-white text-xs sm:text-sm px-3.5 py-2 rounded-full flex items-center space-x-1.5 shadow-sm border border-emerald-400/30 transition font-semibold active:scale-95 cursor-pointer"
          >
            <Store size={15} className="text-amber-400 shrink-0" />
            <span>เจ้าของร้าน</span>
          </button>
        </div>

        <div className="w-20 h-20 sm:w-24 sm:h-24 bg-white text-[#15803d] rounded-full flex items-center justify-center mx-auto mb-3 shadow-lg">
          <Clock size={44} strokeWidth={2.5} className="sm:w-12 sm:h-12" />
        </div>

        <h1 className="text-2xl sm:text-3xl font-black tracking-wide">ลงเวลาเข้า-ออกงาน</h1>
        
        <div className="inline-flex items-center space-x-1.5 mt-3.5 px-4 py-1.5 bg-white/20 rounded-full text-xs font-bold backdrop-blur-sm">
          <UserCheck size={15} className="shrink-0" />
          <span>สำหรับพนักงาน</span>
        </div>
      </div>

      {/* ฟอร์มเข้าสู่ระบบจัดกึ่งกลางหน้าจอ */}
      <div className="flex-1 max-w-md mx-auto w-full px-4 sm:px-0 py-6 sm:py-10 flex flex-col justify-center">
        <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-md border border-emerald-100 space-y-6 w-full box-border -mt-6 sm:-mt-8 relative z-10">
          
          <div className="text-center space-y-1">
            <h2 className="font-extrabold text-gray-800 text-xl sm:text-2xl">เข้าสู่ระบบพนักงาน</h2>
            <p className="text-xs sm:text-sm text-gray-400">
              กรอกเบอร์โทรศัพท์ 10 หลักที่ลงทะเบียนไว้
            </p>
          </div>

          {errorMsg && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-800 text-xs sm:text-sm rounded-2xl text-left sm:text-center font-semibold flex items-center justify-center space-x-2">
              <AlertCircle size={16} className="shrink-0 text-amber-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-emerald-600">
                <Phone size={20} />
              </div>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                placeholder="08X-XXX-XXXX"
                className="w-full text-center tracking-wider text-lg sm:text-2xl py-3.5 sm:py-4 pl-11 pr-4 bg-emerald-50/40 border border-emerald-200 rounded-2xl focus:outline-none focus:border-[#15803d] focus:bg-white transition font-mono font-bold text-gray-800 box-border"
                required
              />
            </div>

            {/* ตัวเลือกจดจำการเข้าสู่ระบบ */}
            <div className="flex items-center justify-start pt-0.5">
              <label className="inline-flex items-center space-x-2.5 cursor-pointer select-none group">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={rememberMe}
                  onClick={() => setRememberMe(!rememberMe)}
                  className={`w-5 h-5 rounded-lg border flex items-center justify-center transition cursor-pointer ${
                    rememberMe
                      ? 'bg-[#15803d] border-[#15803d] text-white shadow-xs'
                      : 'bg-gray-50 border-gray-300 group-hover:border-emerald-600'
                  }`}
                >
                  {rememberMe && <Check size={14} strokeWidth={3} />}
                </button>
                <span className="text-xs sm:text-sm font-semibold text-gray-700 group-hover:text-emerald-900">
                  จดจำเบอร์โทร & เข้าสู่ระบบอัตโนมัติ
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 sm:py-4 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-lg shadow-emerald-700/25 flex items-center justify-center space-x-2 transition active:scale-[0.98] disabled:bg-gray-400 cursor-pointer"
            >
              <span className="text-sm sm:text-base">{loading ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบพนักงาน'}</span>
              <LogIn size={18} className="shrink-0" />
            </button>
          </form>

          {/* ปุ่มสมัครพนักงานใหม่ */}
          <div className="pt-1">
            <div className="relative flex py-2 items-center">
              <div className="flex-grow border-t border-gray-100" />
              <span className="shrink mx-4 text-xs text-gray-400">พนักงานใหม่ยังไม่มีบัญชี?</span>
              <div className="flex-grow border-t border-gray-100" />
            </div>

            <button
              type="button"
              onClick={() => setShowRegister(true)}
              className="w-full py-3 bg-emerald-50 hover:bg-emerald-100 text-[#15803d] font-bold rounded-2xl border border-emerald-200/80 flex items-center justify-center space-x-2 text-xs sm:text-sm transition mt-2 active:scale-95 cursor-pointer"
            >
              <UserPlus size={16} className="shrink-0" />
              <span>ลงทะเบียนพนักงานใหม่ที่นี่</span>
            </button>
          </div>

        </div>
      </div>

      {/* Footer เว้นระยะด้านล่าง */}
      <div className="py-4 text-center text-xs text-gray-400">
        TIME TRACK © Employee Check-in
      </div>

    </div>
  );
}