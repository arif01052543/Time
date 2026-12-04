import React, { useState, useEffect } from 'react';
import { Store, Users, User, Lock, LogIn, ShieldCheck, Eye, EyeOff, Check } from 'lucide-react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';

const STORAGE_REMEMBER_KEY = 'timetrack_admin_remember_creds';
const STORAGE_AUTO_LOGIN_KEY = 'timetrack_admin_auto_login';

export default function AdminLogin({ onLoginSuccess, onSwitchToEmployee }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [autoChecking, setAutoChecking] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // ตรวจสอบข้อมูลที่บันทึกไว้เมื่อเปิดหน้า Login
  useEffect(() => {
    setActiveShopId(''); // เคลียร์รหัสร้านค้างในเครื่องก่อนตรวจสอบเสมอ

    const initRememberedSession = async () => {
      try {
        // 1. โหลดชื่อผู้ใช้/รหัสผ่านที่เคยจำไว้มาใส่ในช่องกรอก
        const savedCredsRaw = localStorage.getItem(STORAGE_REMEMBER_KEY);
        if (savedCredsRaw) {
          const parsed = JSON.parse(savedCredsRaw);
          if (parsed?.username) setUsername(parsed.username);
          if (parsed?.password) setPassword(parsed.password);
          setRememberMe(true);
        }

        // 2. ตรวจสอบว่าเปิดโหมด "เข้าสู่ระบบอัตโนมัติ" ค้างไว้หรือไม่
        const autoLoginUserId = localStorage.getItem(STORAGE_AUTO_LOGIN_KEY);
        if (autoLoginUserId) {
          const { data: userData, error: userError } = await supabase
            .from('users')
            .select('*')
            .eq('id', autoLoginUserId)
            .in('role', ['admin', 'owner'])
            .maybeSingle();

          if (!userError && userData) {
            if (userData.shop_id) {
              setActiveShopId(userData.shop_id);
            }

            let shopData = null;
            if (userData.shop_id) {
              const { data: sData } = await supabase
                .from('shops')
                .select('*')
                .eq('id', userData.shop_id)
                .maybeSingle();
              shopData = sData || null;
            }

            onLoginSuccess({
              ...userData,
              shops: shopData
            });
            return;
          } else {
            // หากไม่พบบัญชีหรือถูกเปลี่ยนสิทธิ์ ให้ล้าง Auto-login ออก
            localStorage.removeItem(STORAGE_AUTO_LOGIN_KEY);
          }
        }
      } catch (err) {
        console.warn('Auto login check skipped:', err);
        localStorage.removeItem(STORAGE_AUTO_LOGIN_KEY);
      } finally {
        setAutoChecking(false);
      }
    };

    initRememberedSession();
  }, []);

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setActiveShopId('');

    try {
      const cleanUsername = username.trim();
      const cleanPassword = password.trim();

      const { data: userData, error: userError } = await supabase
        .from('users')
        .select('*')
        .ilike('name', cleanUsername)
        .eq('pin_code', cleanPassword)
        .in('role', ['admin', 'owner'])
        .maybeSingle();

      if (userError) {
        throw new Error(`[Database Error] ${userError.message}`);
      }

      if (!userData) {
        setErrorMsg('ไม่พบบัญชีผู้ใช้ หรือรหัสผ่านไม่ถูกต้อง');
        setLoading(false);
        return;
      }

      // บันทึกหรือล้างค่า "จดจำการเข้าสู่ระบบ"
      if (rememberMe) {
        localStorage.setItem(
          STORAGE_REMEMBER_KEY,
          JSON.stringify({ username: cleanUsername, password: cleanPassword })
        );
        localStorage.setItem(STORAGE_AUTO_LOGIN_KEY, String(userData.id));
      } else {
        localStorage.removeItem(STORAGE_REMEMBER_KEY);
        localStorage.removeItem(STORAGE_AUTO_LOGIN_KEY);
      }

      if (userData.shop_id) {
        setActiveShopId(userData.shop_id);
      }

      let shopData = null;
      if (userData.shop_id) {
        const { data: sData, error: sError } = await supabase
          .from('shops')
          .select('*')
          .eq('id', userData.shop_id)
          .maybeSingle();

        if (sError) {
          console.warn('Shop query error:', sError.message);
        } else {
          shopData = sData;
        }
      }

      onLoginSuccess({
        ...userData,
        shops: shopData
      });
    } catch (err) {
      console.error('Login Process Exception:', err);
      setErrorMsg(err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อระบบ');
    } finally {
      setLoading(false);
    }
  };

  if (autoChecking) {
    return (
      <div className="min-h-screen w-full bg-stone-100 flex flex-col items-center justify-center p-4">
        <div className="w-16 h-16 bg-emerald-950 text-amber-400 rounded-3xl flex items-center justify-center shadow-lg mb-4 animate-pulse">
          <Store size={32} />
        </div>
        <p className="text-sm font-bold text-emerald-950">กำลังเข้าสู่ระบบอัตโนมัติ...</p>
        <p className="text-xs text-gray-400 mt-1">โปรดรอสักครู่</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-stone-100 flex flex-col justify-between overflow-x-hidden">
      
      {/* Header แบนเนอร์สีเขียวเข้มลึก */}
      <div className="bg-emerald-950 w-full pt-4 pb-12 sm:pt-6 sm:pb-14 px-4 sm:px-8 text-center text-white rounded-b-3xl sm:rounded-b-4xl shadow-lg shrink-0 flex flex-col items-center">
        
        {/* แถบปุ่มสลับไปหน้าพนักงาน */}
        <div className="w-full max-w-5xl flex justify-between items-center gap-2 mb-4">
          <span className="text-[11px] sm:text-xs font-mono uppercase tracking-widest text-emerald-400/80">
            TIME TRACK • OWNER
          </span>
          <button
            type="button"
            onClick={onSwitchToEmployee}
            className="bg-[#15803d] hover:bg-emerald-600 text-white text-xs sm:text-sm px-3.5 py-2 rounded-full flex items-center space-x-1.5 shadow-sm border border-emerald-500/40 transition font-semibold active:scale-95 cursor-pointer"
          >
            <Users size={15} className="shrink-0" />
            <span>เข้าสู่ระบบพนักงาน</span>
          </button>
        </div>

        <div className="w-20 h-20 sm:w-24 sm:h-24 bg-emerald-900/90 text-amber-400 border-2 border-amber-400/40 rounded-3xl flex items-center justify-center mx-auto mb-3 shadow-xl">
          <Store className="w-10 h-10 sm:w-12 sm:h-12" strokeWidth={2.2} />
        </div>

        <h1 className="text-2xl sm:text-3xl font-black tracking-wide">TIME-TRACK</h1>

        <div className="inline-flex items-center space-x-1.5 mt-3.5 px-4 py-1.5 bg-amber-400/15 border border-amber-400/35 text-amber-300 rounded-full text-xs font-bold">
          <ShieldCheck size={15} className="shrink-0" />
          <span>สำหรับเจ้าของร้าน / ผู้จัดการ</span>
        </div>
      </div>

      {/* Form ฟอร์มตรงกลาง */}
      <div className="w-full max-w-md mx-auto px-4 sm:px-0 py-6 sm:py-10 flex-1 flex flex-col justify-center">
        <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-md border border-emerald-950/10 -mt-6 sm:-mt-8 relative z-10">
          <div className="text-center mb-6">
            <h2 className="font-extrabold text-emerald-950 text-xl sm:text-2xl">เข้าสู่ระบบเจ้าของร้าน</h2>
            <p className="text-xs text-gray-400 mt-1">กรอกชื่อผู้ใช้งานและรหัสผ่านผู้ดูแลระบบ</p>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 bg-red-50 text-red-600 text-xs sm:text-sm rounded-2xl text-center font-semibold border border-red-100 break-words">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-4 sm:space-y-5">
            <div className="text-left">
              <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1.5">ชื่อผู้ใช้งาน</label>
              <div className="relative flex items-center">
                <User size={18} className="absolute left-4 text-emerald-800/60 pointer-events-none" />
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="กรอกชื่อผู้ใช้งาน"
                  className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-sm focus:outline-none focus:border-emerald-900 focus:bg-white transition text-gray-800 font-semibold box-border"
                  required
                />
              </div>
            </div>

            <div className="text-left">
              <label className="text-xs sm:text-sm font-bold text-gray-700 block mb-1.5">รหัสผ่าน</label>
              <div className="relative flex items-center">
                <Lock size={18} className="absolute left-4 text-emerald-800/60 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-11 pr-12 py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-sm focus:outline-none focus:border-emerald-900 focus:bg-white transition text-gray-800 font-mono font-bold box-border"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  className="absolute right-3.5 p-1.5 text-gray-400 hover:text-emerald-900 transition cursor-pointer"
                  title={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {/* ตัวเลือกจดจำการเข้าสู่ระบบ */}
            <div className="flex items-center justify-between pt-0.5">
              <label className="inline-flex items-center space-x-2.5 cursor-pointer select-none group">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={rememberMe}
                  onClick={() => setRememberMe(!rememberMe)}
                  className={`w-5 h-5 rounded-lg border flex items-center justify-center transition cursor-pointer ${
                    rememberMe
                      ? 'bg-emerald-900 border-emerald-900 text-amber-400 shadow-xs'
                      : 'bg-gray-50 border-gray-300 group-hover:border-emerald-700'
                  }`}
                >
                  {rememberMe && <Check size={14} strokeWidth={3} />}
                </button>
                <span className="text-xs sm:text-sm font-semibold text-gray-700 group-hover:text-emerald-950">
                  จดจำรหัส & เข้าสู่ระบบอัตโนมัติ
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 sm:py-4 mt-2 bg-emerald-950 hover:bg-emerald-900 text-white font-bold rounded-2xl shadow-lg shadow-emerald-950/25 flex items-center justify-center space-x-2 transition active:scale-[0.98] disabled:bg-gray-400 cursor-pointer text-sm sm:text-base"
            >
              <span>{loading ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบจัดการร้าน'}</span>
              <LogIn size={18} className="shrink-0 text-amber-400" />
            </button>
          </form>
        </div>
      </div>

      {/* Footer ด้านล่างสุด */}
      <div className="w-full p-4 text-center text-xs text-gray-400 shrink-0">
        TIME TRACK © Owner & Admin Management
      </div>

    </div>
  );
}