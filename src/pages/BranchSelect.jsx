import React, { useState, useEffect, useRef, useCallback } from 'react';
import { supabase, setActiveShopId, getSessionToken } from '../services/supabaseClient';
import { Store, Lock, CheckCircle2, PhoneCall, LogOut, RefreshCw, AlertCircle } from 'lucide-react';

export default function BranchSelect({ currentUser, onSelectBranch, onLogout }) {
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isSessionExpired, setIsSessionExpired] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);

  const latestReqIdRef = useRef(0);
  const maxBranches = currentUser?.max_branches || 1;

  const fetchBranches = useCallback(async () => {
    const reqId = ++latestReqIdRef.current;
    setLoading(true);
    setLoadError('');
    setIsSessionExpired(false);

    const token = getSessionToken('admin');
    if (!token) {
      if (reqId === latestReqIdRef.current) {
        setBranches([]);
        setIsSessionExpired(true);
        setLoadError('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
        setLoading(false);
      }
      return;
    }

    try {
      const { data, error } = await supabase.rpc('get_admin_branches', {
        p_session_token: token
      });

      if (reqId !== latestReqIdRef.current) return;

      if (error) throw error;
      setBranches(Array.isArray(data) ? data : []);
    } catch (err) {
      if (reqId !== latestReqIdRef.current) return;
      const msg = String(err?.message || '');
      const expired = msg.includes('เซสชันหมดอายุ');
      setIsSessionExpired(expired);
      setBranches([]);
      setLoadError(
        expired
          ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง'
          : 'ไม่สามารถโหลดรายชื่อสาขาได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'
      );
    } finally {
      if (reqId === latestReqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    setActiveShopId('');
    if (currentUser?.id) {
      fetchBranches();
    } else {
      setBranches([]);
      setLoading(false);
    }
    return () => {
      latestReqIdRef.current += 1;
    };
  }, [currentUser?.id, currentUser?.shop_id, fetchBranches]);

  useEffect(() => {
    if (!showContactModal) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setShowContactModal(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showContactModal]);

  const handleSelectBranch = (shop) => {
    setActiveShopId(shop.id);
    onSelectBranch(shop);
  };

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col justify-between overflow-x-hidden">
      {/* Header สีเขียวทรงโค้ง ขยายเต็มความกว้าง */}
      <div className="bg-[#15803d] pt-8 pb-12 px-4 sm:px-6 text-white text-center rounded-b-3xl sm:rounded-b-4xl shadow-md w-full shrink-0">
        <div className="max-w-2xl lg:max-w-4xl mx-auto relative">
          <button
            type="button"
            onClick={onLogout}
            className="absolute top-0 right-0 p-2 sm:p-2.5 bg-white/20 hover:bg-white/30 text-white rounded-full transition active:scale-95 backdrop-blur-sm cursor-pointer"
            title="ออกจากระบบ"
            aria-label="ออกจากระบบ"
          >
            <LogOut size={18} />
          </button>

          <div className="w-16 h-16 sm:w-20 sm:h-20 bg-white text-[#15803d] rounded-full flex items-center justify-center mx-auto mb-3 shadow-md">
            <Store size={36} strokeWidth={2.2} className="sm:w-10 sm:h-10" />
          </div>

          <h1 className="text-xl sm:text-2xl font-black tracking-wide px-10">เลือกสาขาเข้าใช้งาน</h1>
          <p className="text-xs sm:text-sm text-emerald-100 mt-1 font-light truncate px-6">
            ยินดีต้อนรับ {currentUser?.name || 'เจ้าของร้าน'}
          </p>
        </div>
      </div>

      {/* รายชื่อสาขา จัดกึ่งกลางหน้าจอ */}
      <div className="flex-1 max-w-2xl lg:max-w-4xl mx-auto w-full p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <p className="text-xs sm:text-sm font-bold text-gray-500 uppercase tracking-wider">
            สาขาที่คุณมีสิทธิ์เข้าถึง ({branches.length}/{maxBranches})
          </p>
          <span className="text-xs bg-emerald-100 text-emerald-800 font-bold px-2.5 py-0.5 rounded-full shrink-0">
            โควต้า {maxBranches} สาขา
          </span>
        </div>

        {loading ? (
          <div className="bg-white border border-gray-100 rounded-2xl p-8 text-center text-xs sm:text-sm text-gray-400 flex flex-col items-center space-y-2 shadow-sm">
            <RefreshCw size={22} className="animate-spin text-[#15803d]" />
            <span>กำลังโหลดรายชื่อสาขา...</span>
          </div>
        ) : loadError ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-5 text-center space-y-3">
            <div className="flex items-center justify-center space-x-2 text-red-700 text-xs sm:text-sm font-bold">
              <AlertCircle size={18} className="shrink-0" />
              <span>{loadError}</span>
            </div>
            {isSessionExpired ? (
              <button
                type="button"
                onClick={onLogout}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                ไปหน้าเข้าสู่ระบบใหม่
              </button>
            ) : (
              <button
                type="button"
                onClick={fetchBranches}
                className="px-4 py-2 bg-[#15803d] hover:bg-emerald-800 text-white rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 transition cursor-pointer"
              >
                <RefreshCw size={14} />
                <span>ลองโหลดใหม่</span>
              </button>
            )}
          </div>
        ) : branches.length === 0 ? (
          <div className="bg-white border border-gray-100 rounded-2xl p-8 text-center text-xs sm:text-sm text-gray-400 shadow-sm">
            ยังไม่มีสาขาที่ผูกกับบัญชีนี้ กรุณาติดต่อผู้ดูแลระบบ
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-3.5">
            {branches.map((shop) => (
              <button
                key={shop.id}
                type="button"
                onClick={() => handleSelectBranch(shop)}
                className="w-full p-4 sm:p-5 bg-white hover:bg-emerald-50/70 border border-gray-200 hover:border-emerald-500 rounded-2xl flex items-center justify-between gap-3 transition group text-left shadow-sm active:scale-[0.98] cursor-pointer min-w-0"
              >
                <div className="flex items-center space-x-3.5 min-w-0">
                  <div className="p-2.5 sm:p-3 bg-emerald-50 text-emerald-700 rounded-xl shadow-sm border border-emerald-100 group-hover:bg-emerald-600 group-hover:text-white transition shrink-0">
                    <Store size={22} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-gray-800 text-sm sm:text-base group-hover:text-emerald-900 truncate">
                      {shop.shop_name}
                    </h3>
                    <p className="text-xs text-gray-400 mt-0.5 truncate">
                      รัศมีลงงาน {shop.radius_meters ?? 100} เมตร
                    </p>
                  </div>
                </div>
                <CheckCircle2 size={20} className="text-emerald-600 opacity-0 group-hover:opacity-100 transition shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* ปุ่มติดต่อผู้พัฒนาเพื่อเพิ่มสาขา */}
        <button
          type="button"
          onClick={() => setShowContactModal(true)}
          className="w-full p-4 sm:p-5 border border-dashed border-amber-300 bg-amber-50/60 hover:bg-amber-100/80 text-amber-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition active:scale-[0.98] cursor-pointer"
        >
          <div className="flex items-center space-x-3.5 min-w-0">
            <div className="p-2.5 sm:p-3 rounded-xl shrink-0 bg-amber-200/80">
              <Lock size={22} />
            </div>
            <div className="text-left min-w-0">
              <h3 className="font-bold text-sm sm:text-base truncate">
                เพิ่ม / ขยายสาขาใหม่
              </h3>
              <p className="text-xs mt-0.5 text-amber-600">
                ติดต่อผู้พัฒนาเพื่อเปิดใช้งานสาขาเพิ่มเติม
              </p>
            </div>
          </div>
          <span className="w-full sm:w-auto text-center text-xs bg-amber-600 text-white px-3.5 py-2 sm:py-1.5 rounded-xl font-bold shrink-0">
            ติดต่อทีมงาน
          </span>
        </button>
      </div>

      <div className="p-4 text-center border-t border-gray-100 text-xs sm:text-sm text-gray-400 shrink-0">
        ต้องการขยายสาขาเพิ่มเติม ติดต่อทีมงานผู้พัฒนา
      </div>

      {/* POPUP: แจ้งช่องทางติดต่อผู้พัฒนาเพื่อเพิ่มสาขา */}
      {showContactModal && (
        <div
          onClick={() => setShowContactModal(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in zoom-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-md w-full text-center space-y-4 shadow-2xl"
          >
            <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <Lock size={32} />
            </div>
            <div>
              <h3 className="font-bold text-lg sm:text-xl text-gray-800">ต้องการเพิ่ม / ขยายสาขา</h3>
              <p className="text-xs sm:text-sm text-gray-500 mt-2 leading-relaxed">
                กรุณาติดต่อทีมงานผู้พัฒนาเพื่อแจ้งชื่อสาขาใหม่และเปิดสิทธิ์การใช้งานเพิ่มเติมให้ร้านของคุณ
              </p>
            </div>
            <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-100 text-left space-y-1.5">
              <p className="text-xs sm:text-sm font-bold text-emerald-800 flex items-center space-x-1.5">
                <PhoneCall size={14} className="shrink-0" />
                <span>ช่องทางติดต่อผู้พัฒนา:</span>
              </p>
              <p className="text-xs sm:text-sm text-emerald-700 font-mono font-semibold">LINE: @arif_mrn</p>
              <p className="text-xs sm:text-sm text-emerald-700 font-mono font-semibold">โทร: 081-007-2917</p>
            </div>
            <button
              type="button"
              onClick={() => setShowContactModal(false)}
              className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl text-xs sm:text-sm active:scale-95 transition shadow-md cursor-pointer"
            >
              ปิดหน้าต่าง
            </button>
          </div>
        </div>
      )}
    </div>
  );
}