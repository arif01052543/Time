import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import { 
  ArrowLeft, CheckCircle2, XCircle, 
  Clock, Check, X,
  Home, Users, Calculator, Settings, Calendar
} from 'lucide-react';

export default function AdminAdvances({ selectedBranch, onBack, onTabChange }) {
  const getCurrentMonthStr = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 7);
  };

  const getLocalMonthFromIso = (isoStr) => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr).slice(0, 7);
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offset).toISOString().slice(0, 7);
  };

  const [advances, setAdvances] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthStr());
  const [filterStatus, setFilterStatus] = useState('pending'); // 'pending', 'approved', 'rejected'
  const [loading, setLoading] = useState(true);
  const [successToast, setSuccessToast] = useState(false);

  useEffect(() => {
    const shopId = selectedBranch?.id;
    if (shopId) {
      setActiveShopId(shopId);
    }
    fetchAdvances();

    if (!shopId) return;

    const channel = supabase
      .channel(`admin_advances_${shopId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'advances', filter: `shop_id=eq.${shopId}` },
        () => fetchAdvances()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedBranch]);

  const fetchAdvances = async () => {
    if (!selectedBranch?.id) {
      setAdvances([]);
      setLoading(false);
      return;
    }

    setActiveShopId(selectedBranch.id);
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('advances')
        .select(`
          *,
          users:user_id (
            name,
            position,
            avatar_url,
            bank_name,
            bank_account_no,
            bank_account_name,
            qr_code_url
          )
        `)
        .eq('shop_id', selectedBranch.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setAdvances(data || []);
    } catch (err) {
      console.error('Error fetching advances:', err);
    } finally {
      setLoading(false);
    }
  };

  // อัปเดตสถานะ (อนุมัติ / ปฏิเสธ)
  const handleUpdateStatus = async (id, newStatus) => {
    if (!selectedBranch?.id) return;

    setActiveShopId(selectedBranch.id);
    try {
      const { error } = await supabase
        .from('advances')
        .update({ status: newStatus })
        .eq('id', id)
        .eq('shop_id', selectedBranch.id);

      if (error) throw error;

      setSuccessToast(true);
      setTimeout(() => setSuccessToast(false), 3000);
      fetchAdvances();
    } catch (err) {
      alert('เกิดข้อผิดพลาดในการอัปเดตสถานะ: ' + (err.message || 'โปรดตรวจสอบสิทธิ์ Supabase'));
    }
  };

  // กรองรายการตามเดือนที่เลือก (ใช้สำหรับประวัติอนุมัติแล้ว / ปฏิเสธ)
  const monthlyAdvances = advances.filter((item) => {
    if (!selectedMonth) return true;
    const createdMonth = getLocalMonthFromIso(item.created_at);
    return createdMonth === selectedMonth;
  });

  // รายการรออนุมัติให้แสดงทั้งหมด (ป้องกันคำขอข้ามเดือนตกหล่น)
  const pendingList = advances.filter(a => a.status === 'pending');
  const approvedList = monthlyAdvances.filter(a => a.status === 'approved');
  const rejectedList = monthlyAdvances.filter(a => a.status === 'rejected');

  const totalApprovedAmount = approvedList.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const displayedList = 
    filterStatus === 'pending' ? pendingList :
    filterStatus === 'approved' ? approvedList : rejectedList;

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      
      {/* ส่วนเนื้อหาหลัก สามารถ Scroll ได้ */}
      <div className="flex-1 pb-24 w-full">
        
        {/* Header สีเขียวทรงโค้ง เต็มจอ 100% */}
        <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full">
          <div className="w-full max-w-7xl mx-auto space-y-3">
            <div className="flex items-center space-x-3 text-left">
              <button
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
                  ร้าน : {selectedBranch?.shop_name || 'สาขาหลัก'} • อนุมัติเดือนนี้ ฿{totalApprovedAmount.toLocaleString()}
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
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent text-white text-xs sm:text-sm font-bold focus:outline-none cursor-pointer [color-scheme:dark] text-right"
              />
            </div>
          </div>
        </div>

        {/* คอนเทนเนอร์หลักเต็มพื้นที่ Responsive */}
        <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4">

          {/* แจ้งเตือนอัปเดตสำเร็จ */}
          {successToast && (
            <div className="p-3.5 bg-emerald-100 border border-emerald-300 text-[#15803d] rounded-2xl text-xs sm:text-sm font-bold flex items-center space-x-2 shadow-sm animate-in fade-in zoom-in duration-200">
              <CheckCircle2 size={18} />
              <span>อัปเดตรายการเบิกเงินเรียบร้อยแล้ว</span>
            </div>
          )}

          {/* Filter Tabs (รออนุมัติ / อนุมัติแล้ว / ปฏิเสธ) */}
          <div className="grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm">
            <button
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
              <div className="text-center py-12 text-xs sm:text-sm text-gray-400">กำลังโหลดรายการ...</div>
            ) : displayedList.length === 0 ? (
              <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
                {filterStatus === 'pending'
                  ? 'ไม่มีรายการขอเบิกเงินที่รออนุมัติ'
                  : 'ไม่พบรายการขอเบิกเงินในเดือนนี้'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                {displayedList.map((item) => {
                  const user = item.users || {};
                  const createdDate = new Date(item.created_at);
                  const dateStr = `${createdDate.getDate()}/${createdDate.getMonth() + 1}/${createdDate.getFullYear()} ${String(createdDate.getHours()).padStart(2, '0')}:${String(createdDate.getMinutes()).padStart(2, '0')}`;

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
                                <img src={user.avatar_url} alt={user.name} className="w-full h-full object-cover" />
                              ) : (
                                <span>{user.name ? user.name.charAt(0) : 'U'}</span>
                              )}
                            </div>

                            <div className="min-w-0 text-left">
                              <h3 className="font-bold text-gray-800 text-sm sm:text-base truncate">{user.name || 'พนักงาน'}</h3>
                              <p className="text-[11px] sm:text-xs text-gray-400 truncate">
                                {user.position || 'พนักงาน'} • {dateStr}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-lg sm:text-xl font-black text-[#15803d] font-mono">
                              ฿{Number(item.amount || 0).toFixed(2)}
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
                        {(user.bank_name || user.bank_account_no) && (
                          <div className="bg-emerald-50/50 p-3 rounded-2xl border border-emerald-100 text-xs space-y-1">
                            <div className="flex justify-between text-gray-600 gap-2">
                              <span className="shrink-0">บัญชีรับเงิน:</span>
                              <span className="font-bold text-emerald-800 text-right">{user.bank_name} {user.bank_account_no}</span>
                            </div>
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
                            onClick={() => handleUpdateStatus(item.id, 'rejected')}
                            className="py-2.5 bg-red-50 hover:bg-red-100 text-red-600 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1 border border-red-200/70 transition cursor-pointer"
                          >
                            <X size={16} />
                            <span>ปฏิเสธ</span>
                          </button>

                          <button
                            onClick={() => handleUpdateStatus(item.id, 'approved')}
                            className="py-2.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1 shadow-md transition active:scale-95 cursor-pointer"
                          >
                            <Check size={16} />
                            <span>อนุมัติ & โอนเงิน</span>
                          </button>
                        </div>
                      ) : (
                        <div className="pt-1 flex justify-between items-center text-xs sm:text-sm border-t border-gray-50">
                          <span className="text-gray-400">สถานะ:</span>
                          <span className={`font-bold px-3 py-1 rounded-full text-xs ${
                            item.status === 'approved' 
                              ? 'bg-emerald-100 text-[#15803d]' 
                              : 'bg-red-100 text-red-600'
                          }`}>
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
          onClick={() => onTabChange ? onTabChange('home') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          onClick={() => onTabChange ? onTabChange('employees') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Users size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">พนักงาน</span>
        </button>

        <button
          onClick={() => onTabChange ? onTabChange('payroll') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Calculator size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">เงินเดือน</span>
        </button>

        <button
          onClick={() => onTabChange ? onTabChange('settings') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Settings size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">ตั้งค่า</span>
        </button>
      </div>

    </div>
  );
}