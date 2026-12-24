import React, { useState, useEffect, useRef, useCallback } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, CheckCircle2, XCircle,
  Clock, Check, X, Loader2, AlertCircle,
  Home, Users, Calculator, Settings, Calendar
} from 'lucide-react';

const getCurrentMonthStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const getLocalMonthFromIso = (isoStr) => {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr).slice(0, 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const formatDateTime = (isoStr) => {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '-';
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const formatMoney = (val) =>
  Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

export default function AdminAdvances({ selectedBranch, onBack, onTabChange }) {
  const currentShopId = selectedBranch?.id || '';

  const latestFetchIdRef = useRef(0);
  const currentShopIdRef = useRef(currentShopId);

  const [advances, setAdvances] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthStr);
  const [filterStatus, setFilterStatus] = useState('pending'); // 'pending', 'approved', 'rejected'
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [updatingState, setUpdatingState] = useState(null); // { id, status }
  const [toast, setToast] = useState(null); // { type: 'success' | 'info', text }

  useEffect(() => {
    currentShopIdRef.current = currentShopId;
  }, [currentShopId]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const fetchAdvances = useCallback(async (shopId, { silent = false } = {}) => {
    if (!shopId) {
      setAdvances([]);
      setFetchError('');
      setLoading(false);
      return;
    }

    const reqId = ++latestFetchIdRef.current;
    setActiveShopId(shopId);
    if (!silent) {
      setLoading(true);
    }
    setFetchError('');

    try {
      // ระบุเฉพาะคอลัมน์ที่ใช้จริงและตัด qr_code_url (Base64) ออกเพื่อลดขนาดข้อมูลและโหลดไวขึ้น
      const { data, error } = await supabase
        .from('advances')
        .select(`
          id,
          user_id,
          shop_id,
          amount,
          reason,
          status,
          created_at,
          users:user_id (
            name,
            position,
            avatar_url,
            bank_name,
            bank_account_no,
            bank_account_name
          )
        `)
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (reqId !== latestFetchIdRef.current) return;
      setAdvances(data || []);
    } catch (err) {
      if (reqId !== latestFetchIdRef.current) return;
      console.error('Error fetching advances:', err);
      setFetchError(
        `โหลดรายการเบิกเงินไม่สำเร็จ (${err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'})`
      );
    } finally {
      if (reqId === latestFetchIdRef.current && !silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    setAdvances([]);
    setFetchError('');
    setUpdatingState(null);

    if (!currentShopId) {
      setLoading(false);
      return;
    }

    setActiveShopId(currentShopId);
    fetchAdvances(currentShopId);

    const channel = supabase
      .channel(`admin_advances_${currentShopId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'advances', filter: `shop_id=eq.${currentShopId}` },
        () => fetchAdvances(currentShopId, { silent: true })
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentShopId, fetchAdvances]);

  // อัปเดตสถานะ (อนุมัติ / ปฏิเสธ) พร้อมยืนยันก่อนทำและกันแก้ไขทับซ้อน
  const handleUpdateStatus = async (item, newStatus) => {
    if (!currentShopId || !item?.id || updatingState) return;

    const user = item.users || {};
    const empName = user.name || 'พนักงาน';
    const amountText = formatMoney(item.amount);
    const reqMonth = getLocalMonthFromIso(item.created_at);
    const currentMonth = getCurrentMonthStr();

    const confirmMsg =
      newStatus === 'approved'
        ? `ยืนยัน "อนุมัติ" คำขอเบิกเงินล่วงหน้าของ ${empName} จำนวน ฿${amountText} ?` +
          (reqMonth && reqMonth !== currentMonth
            ? `\n\nหมายเหตุ: คำขอนี้สร้างเมื่อเดือน ${reqMonth} (ระบบเงินเดือนจะนำไปหักในรอบเดือน ${reqMonth})`
            : '')
        : `ยืนยัน "ปฏิเสธ" คำขอเบิกเงินล่วงหน้าของ ${empName} จำนวน ฿${amountText} ?`;

    if (!window.confirm(confirmMsg)) return;

    setUpdatingState({ id: item.id, status: newStatus });
    setActiveShopId(currentShopId);

    try {
      const { data, error } = await supabase
        .from('advances')
        .update({ status: newStatus })
        .eq('id', item.id)
        .eq('shop_id', currentShopId)
        .eq('status', 'pending')
        .select('id, status');

      if (error) throw error;
      if (currentShopIdRef.current !== currentShopId) return;

      if (!data || data.length === 0) {
        alert('ไม่สามารถอัปเดตได้ รายการนี้อาจถูกจัดการไปแล้วในเครื่องอื่น หรือไม่มีสิทธิ์แก้ไข');
        fetchAdvances(currentShopId, { silent: true });
        return;
      }

      setAdvances((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, status: newStatus } : row))
      );
      setToast(
        newStatus === 'approved'
          ? { type: 'success', text: `อนุมัติคำขอเบิกเงินของ ${empName} (฿${amountText}) เรียบร้อยแล้ว` }
          : { type: 'info', text: `ปฏิเสธคำขอเบิกเงินของ ${empName} เรียบร้อยแล้ว` }
      );
      fetchAdvances(currentShopId, { silent: true });
    } catch (err) {
      if (currentShopIdRef.current !== currentShopId) return;
      alert('เกิดข้อผิดพลาดในการอัปเดตสถานะ: ' + (err.message || 'โปรดตรวจสอบสิทธิ์ Supabase'));
    } finally {
      if (currentShopIdRef.current === currentShopId) {
        setUpdatingState(null);
      }
    }
  };

  // กรองรายการตามเดือนที่เลือก (ใช้สำหรับประวัติอนุมัติแล้ว / ปฏิเสธ)
  const monthlyAdvances = advances.filter((item) => {
    if (!selectedMonth) return true;
    return getLocalMonthFromIso(item.created_at) === selectedMonth;
  });

  // รายการรออนุมัติให้แสดงทั้งหมด (ป้องกันคำขอข้ามเดือนตกหล่น)
  const pendingList = advances.filter((a) => a.status === 'pending');
  const approvedList = monthlyAdvances.filter((a) => a.status === 'approved');
  const rejectedList = monthlyAdvances.filter((a) => a.status === 'rejected');

  const totalApprovedAmount = approvedList.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const displayedList =
    filterStatus === 'pending'
      ? pendingList
      : filterStatus === 'approved'
      ? approvedList
      : rejectedList;

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      {/* ส่วนเนื้อหาหลัก สามารถ Scroll ได้ */}
      <div className="flex-1 pb-24 w-full">
        {/* Header สีเขียวทรงโค้ง เต็มจอ 100% */}
        <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full">
          <div className="w-full max-w-7xl mx-auto space-y-3">
            <div className="flex items-center space-x-3 text-left">
              <button
                type="button"
                onClick={onBack}
                className="w-10 h-10 bg-white/15 hover:bg-white/25 rounded-2xl flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <ArrowLeft size={20} className="text-white" />
              </button>
              <div className="min-w-0 flex-1 text-left">
                <h1 className="font-extrabold text-base sm:text-lg lg:text-xl leading-tight text-white text-left">
                  ขอเบิกเงินล่วงหน้า
                </h1>
                <p className="text-xs text-emerald-100 font-light truncate text-left mt-0.5">
                  ร้าน : {selectedBranch?.shop_name || 'สาขาหลัก'} • อนุมัติ ({selectedMonth}) ฿{formatMoney(totalApprovedAmount)}
                </p>
              </div>
            </div>

            {/* แถบเลือกเดือน */}
            <div className="flex items-center justify-between bg-[#0e5c2b]/80 border border-white/15 rounded-2xl px-3.5 py-2">
              <span className="text-xs text-emerald-100 font-medium flex items-center space-x-1.5">
                <Calendar size={14} className="text-emerald-200 shrink-0" />
                <span>เดือนที่ดูประวัติ:</span>
              </span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSelectedMonth(e.target.value);
                }}
                className="bg-transparent text-white text-xs sm:text-sm font-bold focus:outline-none cursor-pointer [color-scheme:dark] text-right"
              />
            </div>
          </div>
        </div>

        {/* คอนเทนเนอร์หลักเต็มพื้นที่ Responsive */}
        <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4">
          {/* แจ้งเตือนอัปเดตสำเร็จ */}
          {toast && (
            <div
              className={`p-3.5 border rounded-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 shadow-sm animate-in fade-in zoom-in duration-200 ${
                toast.type === 'success'
                  ? 'bg-emerald-100 border-emerald-300 text-[#15803d]'
                  : 'bg-gray-100 border-gray-300 text-gray-700'
              }`}
            >
              <CheckCircle2 size={18} className="shrink-0" />
              <span>{toast.text}</span>
            </div>
          )}

          {/* แจ้งเตือนเมื่อโหลดข้อมูลไม่สำเร็จ */}
          {fetchError && (
            <div className="bg-red-50 border border-red-300 text-red-900 rounded-2xl p-3.5 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-left">
              <div className="flex items-start space-x-2">
                <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">พบปัญหาการโหลดข้อมูล</p>
                  <p className="text-red-800 mt-0.5">{fetchError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchAdvances(currentShopId)}
                className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs shrink-0 transition cursor-pointer"
              >
                ลองโหลดใหม่
              </button>
            </div>
          )}

          {/* Filter Tabs (รออนุมัติ / อนุมัติแล้ว / ปฏิเสธ) */}
          <div className="grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm">
            <button
              type="button"
              onClick={() => setFilterStatus('pending')}
              className={`py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold transition flex items-center justify-center space-x-1.5 cursor-pointer ${
                filterStatus === 'pending'
                  ? 'bg-amber-50 text-amber-700 border border-amber-200/60'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <Clock size={14} className="shrink-0 hidden sm:inline" />
              <span className="truncate">รออนุมัติ ({pendingList.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus('approved')}
              className={`py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold transition flex items-center justify-center space-x-1.5 cursor-pointer ${
                filterStatus === 'approved'
                  ? 'bg-emerald-50 text-[#15803d] border border-emerald-200/60'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <CheckCircle2 size={14} className="shrink-0 hidden sm:inline" />
              <span className="truncate">อนุมัติแล้ว ({approvedList.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setFilterStatus('rejected')}
              className={`py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold transition flex items-center justify-center space-x-1.5 cursor-pointer ${
                filterStatus === 'rejected'
                  ? 'bg-red-50 text-red-600 border border-red-200/60'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <XCircle size={14} className="shrink-0 hidden sm:inline" />
              <span className="truncate">ปฏิเสธ ({rejectedList.length})</span>
            </button>
          </div>

          {/* รายการคำขอเบิกเงิน (1 คอลัมน์บนมือถือ / 2 คอลัมน์บนแท็บเล็ตและคอม) */}
          <div className="pt-1">
            {loading ? (
              <div className="text-center py-12 text-xs sm:text-sm text-gray-400 flex items-center justify-center space-x-2">
                <Loader2 size={16} className="animate-spin" />
                <span>กำลังโหลดรายการ...</span>
              </div>
            ) : displayedList.length === 0 ? (
              <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
                {fetchError
                  ? 'ยังแสดงรายการไม่ได้ กรุณากดลองโหลดใหม่ด้านบน'
                  : filterStatus === 'pending'
                  ? 'ไม่มีรายการขอเบิกเงินที่รออนุมัติ'
                  : 'ไม่พบรายการขอเบิกเงินในเดือนนี้'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                {displayedList.map((item) => {
                  const user = item.users || {};
                  const empName = user.name || 'พนักงาน';
                  const dateStr = formatDateTime(item.created_at);
                  const reqMonth = getLocalMonthFromIso(item.created_at);
                  const isCrossMonthPending =
                    item.status === 'pending' && Boolean(reqMonth) && reqMonth !== selectedMonth;
                  const bankText = [user.bank_name, user.bank_account_no].filter(Boolean).join(' ');
                  const isUpdatingThis = updatingState?.id === item.id;
                  const isApprovingThis = isUpdatingThis && updatingState?.status === 'approved';
                  const isRejectingThis = isUpdatingThis && updatingState?.status === 'rejected';

                  return (
                    <div
                      key={item.id}
                      className="bg-white rounded-3xl p-4 sm:p-5 shadow-sm border border-gray-100 flex flex-col justify-between space-y-3 relative overflow-hidden text-left"
                    >
                      <div className="space-y-3">
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-center space-x-3.5 min-w-0">
                            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-gray-100 text-gray-400 rounded-full flex items-center justify-center font-bold text-base sm:text-lg border overflow-hidden shrink-0">
                              {user.avatar_url ? (
                                <img src={user.avatar_url} alt={empName} className="w-full h-full object-cover" />
                              ) : (
                                <span>{empName.charAt(0)}</span>
                              )}
                            </div>

                            <div className="min-w-0 text-left">
                              <h3 className="font-bold text-gray-800 text-sm sm:text-base truncate">{empName}</h3>
                              <p className="text-[11px] sm:text-xs text-gray-400 truncate">
                                {user.position || 'พนักงาน'} • {dateStr}
                              </p>
                              {isCrossMonthPending && (
                                <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  คำขอเดือน {reqMonth}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-lg sm:text-xl font-black text-[#15803d] font-mono">
                              ฿{formatMoney(item.amount)}
                            </span>
                          </div>
                        </div>

                        {/* เหตุผลการขอเบิก */}
                        {item.reason && (
                          <div className="bg-gray-50 p-3 rounded-2xl border border-gray-100 text-xs sm:text-sm text-gray-600">
                            <span className="font-bold text-gray-700">เหตุผล: </span>
                            <span>{item.reason}</span>
                          </div>
                        )}

                        {/* ข้อมูลบัญชีรับเงิน */}
                        {(bankText || user.bank_account_name) && (
                          <div className="bg-emerald-50/50 p-3 rounded-2xl border border-emerald-100 text-xs space-y-1">
                            {bankText && (
                              <div className="flex justify-between text-gray-600 gap-2">
                                <span className="shrink-0">บัญชีรับเงิน:</span>
                                <span className="font-bold text-emerald-800 text-right">{bankText}</span>
                              </div>
                            )}
                            {user.bank_account_name && (
                              <div className="flex justify-between text-gray-600 gap-2">
                                <span className="shrink-0">ชื่อบัญชี:</span>
                                <span className="font-semibold text-gray-700 text-right">{user.bank_account_name}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* ปุ่มอนุมัติ / ปฏิเสธ หรือ แสดงสถานะ */}
                      {item.status === 'pending' ? (
                        <div className="grid grid-cols-2 gap-2.5 pt-1">
                          <button
                            type="button"
                            disabled={Boolean(updatingState)}
                            onClick={() => handleUpdateStatus(item, 'rejected')}
                            className="py-2.5 bg-red-50 hover:bg-red-100 disabled:opacity-60 disabled:cursor-not-allowed text-red-600 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1 border border-red-200/70 transition cursor-pointer"
                          >
                            {isRejectingThis ? (
                              <Loader2 size={16} className="animate-spin" />
                            ) : (
                              <X size={16} />
                            )}
                            <span>{isRejectingThis ? 'กำลังปฏิเสธ...' : 'ปฏิเสธ'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(updatingState)}
                            onClick={() => handleUpdateStatus(item, 'approved')}
                            className="py-2.5 bg-[#15803d] hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1 shadow-md transition active:scale-95 cursor-pointer"
                          >
                            {isApprovingThis ? (
                              <Loader2 size={16} className="animate-spin" />
                            ) : (
                              <Check size={16} />
                            )}
                            <span>{isApprovingThis ? 'กำลังบันทึก...' : 'อนุมัติ & โอนเงิน'}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="pt-1 flex justify-between items-center text-xs sm:text-sm border-t border-gray-50">
                          <span className="text-gray-400">สถานะ:</span>
                          <span
                            className={`font-bold px-3 py-1 rounded-full text-xs ${
                              item.status === 'approved'
                                ? 'bg-emerald-100 text-[#15803d]'
                                : 'bg-red-100 text-red-600'
                            }`}
                          >
                            {item.status === 'approved' ? 'อนุมัติแล้ว' : 'ปฏิเสธแล้ว'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-white/95 backdrop-blur-md rounded-[28px] shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('home') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('employees') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Users size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">พนักงาน</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('payroll') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Calculator size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">เงินเดือน</span>
        </button>

        <button
          type="button"
          onClick={() => (onTabChange ? onTabChange('settings') : onBack())}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Settings size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">ตั้งค่า</span>
        </button>
      </div>
    </div>
  );
}