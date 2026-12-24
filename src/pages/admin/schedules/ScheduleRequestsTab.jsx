import React, { useState } from 'react';
import { UserCheck, UserX, Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { supabase, setActiveShopId } from '../../../services/supabaseClient';
import { executeShiftTransferOrSwap } from './scheduleHelpers';

const normalizeTimeHHmm = (val, fallback) => {
  if (typeof val !== 'string' || !val.includes(':')) return fallback;
  return val.trim().slice(0, 5);
};

export default function ScheduleRequestsTab({
  selectedBranch,
  summaryMonth,
  setSummaryMonth,
  loading,
  employees,
  transferRequests,
  onReload
}) {
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [processingId, setProcessingId] = useState(null);

  const branchDefaultStart = normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00');
  const branchDefaultEnd = normalizeTimeHHmm(selectedBranch?.default_work_end, '00:00');

  // เลื่อนเดือนก่อนหน้า / ถัดไป
  const handleShiftMonth = (offset) => {
    if (!summaryMonth || !summaryMonth.includes('-')) return;
    const [y, m] = summaryMonth.split('-').map(Number);
    if (!y || !m) return;
    const d = new Date(y, m - 1 + offset, 1);
    const nextMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    setSummaryMonth(nextMonth);
  };

  const handleApproveRequest = async (req, isApprove) => {
    if (!selectedBranch?.id || processingId || req.status !== 'pending') return;

    if (isApprove) {
      if (!req.requester_id || !req.target_employee_id || !req.source_date) {
        alert('ข้อมูลคำขอไม่ครบถ้วน ไม่สามารถอนุมัติได้');
        return;
      }
      if (req.requester_id === req.target_employee_id) {
        alert('พนักงานผู้ขอและผู้รับโอนเป็นคนเดียวกัน ไม่สามารถอนุมัติได้');
        return;
      }
    }

    setProcessingId(req.id);
    setActiveShopId(selectedBranch.id);
    let scheduleUpdated = false;

    try {
      // เช็กสถานะล่าสุดจากฐานข้อมูลก่อน กันกดอนุมัติ/ปฏิเสธซ้ำจากหลายเครื่อง
      const { data: latestReq, error: checkErr } = await supabase
        .from('shift_transfers')
        .select('status')
        .eq('id', req.id)
        .eq('shop_id', selectedBranch.id)
        .maybeSingle();
      if (checkErr) throw checkErr;

      if (!latestReq) {
        alert('ไม่พบคำขอนี้ในระบบแล้ว');
        onReload();
        return;
      }
      if (latestReq.status !== 'pending') {
        alert('คำขอนี้ถูกดำเนินการไปแล้ว ระบบกำลังรีเฟรชข้อมูลล่าสุด');
        onReload();
        return;
      }

      if (isApprove) {
        await executeShiftTransferOrSwap({
          shopId: selectedBranch.id,
          employees,
          transferType: req.transfer_type,
          requesterId: req.requester_id,
          targetId: req.target_employee_id,
          workDate: req.source_date,
          noteText: req.reason,
          defaultWorkStart: branchDefaultStart,
          defaultWorkEnd: branchDefaultEnd
        });
        scheduleUpdated = true;
      }

      const { error } = await supabase
        .from('shift_transfers')
        .update({ status: isApprove ? 'approved' : 'rejected' })
        .eq('id', req.id)
        .eq('shop_id', selectedBranch.id);

      if (error) {
        if (scheduleUpdated) {
          alert('อัปเดตตารางกะแล้ว แต่บันทึกสถานะคำขอไม่สำเร็จ: ' + error.message);
          onReload();
          return;
        }
        throw error;
      }

      alert(isApprove ? 'อนุมัติคำขอและอัปเดตตารางกะแล้ว!' : 'ปฏิเสธคำขอเรียบร้อย');
      onReload();
    } catch (err) {
      alert('ดำเนินการไม่สำเร็จ: ' + err.message);
    } finally {
      setProcessingId(null);
    }
  };

  const filteredRequests = transferRequests.filter((req) => {
    if (statusFilter === 'all') return true;
    return req.status === statusFilter;
  });

  const pendingCount = transferRequests.filter((r) => r.status === 'pending').length;
  const approvedCount = transferRequests.filter((r) => r.status === 'approved').length;
  const rejectedCount = transferRequests.filter((r) => r.status === 'rejected').length;

  return (
    <div className="w-full space-y-4 text-left">
      {/* แถบเลือกเดือนดูย้อนหลัง + ตัวกรองสถานะ */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-gray-100 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-left">
            <h3 className="font-extrabold text-gray-800 text-sm sm:text-base flex items-center space-x-1.5">
              <Calendar size={17} className="text-amber-600 shrink-0" />
              <span>รายการโอนกะ / สลับกะประจำเดือน</span>
            </h3>
            <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5">
              เลือกเดือนเพื่อดูประวัติและคำขอสลับกะย้อนหลังทั้งหมด ({transferRequests.length} รายการ)
            </p>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => handleShiftMonth(-1)}
              title="เดือนก่อนหน้า"
              className="p-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl transition cursor-pointer shrink-0"
            >
              <ChevronLeft size={16} />
            </button>
            <input
              type="month"
              value={summaryMonth}
              onChange={(e) => {
                if (e.target.value) setSummaryMonth(e.target.value);
              }}
              className="flex-1 sm:w-44 font-bold text-xs sm:text-sm text-gray-800 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:border-emerald-600 box-border text-center appearance-none"
            />
            <button
              type="button"
              onClick={() => handleShiftMonth(1)}
              title="เดือนถัดไป"
              className="p-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl transition cursor-pointer shrink-0"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        {/* ปุ่มกรองตามสถานะ */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-gray-100 text-[11px] sm:text-xs">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-full font-bold transition cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-gray-800 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            ทั้งหมด ({transferRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className={`px-3 py-1.5 rounded-full font-bold transition cursor-pointer ${
              statusFilter === 'pending'
                ? 'bg-amber-600 text-white'
                : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            รออนุมัติ ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('approved')}
            className={`px-3 py-1.5 rounded-full font-bold transition cursor-pointer ${
              statusFilter === 'approved'
                ? 'bg-[#15803d] text-white'
                : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            อนุมัติแล้ว ({approvedCount})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('rejected')}
            className={`px-3 py-1.5 rounded-full font-bold transition cursor-pointer ${
              statusFilter === 'rejected'
                ? 'bg-red-600 text-white'
                : 'bg-red-50 text-red-700 hover:bg-red-100'
            }`}
          >
            ปฏิเสธแล้ว ({rejectedCount})
          </button>
        </div>
      </div>

      {/* รายการคำขอในเดือนที่เลือก (1 คอลัมน์บนมือถือ / 2 คอลัมน์บนแท็บเล็ตและคอม) */}
      {loading ? (
        <div className="text-center py-12 bg-white rounded-3xl border text-xs sm:text-sm text-gray-400">
          กำลังโหลดข้อมูลประจำเดือน {summaryMonth}...
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-3xl border text-xs sm:text-sm text-gray-400">
          ไม่มีรายการโอนกะ / สลับกะในเดือน {summaryMonth}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {filteredRequests.map((req) => {
            const reqEmp = employees.find((e) => e.id === req.requester_id);
            const targetEmp = employees.find((e) => e.id === req.target_employee_id);
            const isPending = req.status === 'pending';
            const isThisProcessing = processingId === req.id;

            return (
              <div
                key={req.id}
                className={`bg-white p-4 sm:p-5 rounded-3xl border shadow-sm flex flex-col justify-between space-y-3 text-left ${
                  isPending ? 'border-amber-300' : 'border-gray-100'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] sm:text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        req.transfer_type === 'transfer'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-purple-100 text-purple-800'
                      }`}
                    >
                      {req.transfer_type === 'transfer' ? 'โอนกะให้เข้าแทน' : 'ขอสลับกะกัน'}
                    </span>

                    <span
                      className={`text-[10px] sm:text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        req.status === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : req.status === 'rejected'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {req.status === 'approved'
                        ? 'อนุมัติแล้ว'
                        : req.status === 'rejected'
                        ? 'ปฏิเสธแล้ว'
                        : 'รออนุมัติ'}
                    </span>
                  </div>

                  <div className="text-xs sm:text-sm text-gray-800">
                    <strong>{reqEmp?.name || 'พนักงาน'}</strong>{' '}
                    {req.transfer_type === 'transfer' ? 'โอนงานให้' : 'ขอสลับกะกับ'}{' '}
                    <strong>{targetEmp?.name || 'เพื่อนร่วมงาน'}</strong>
                  </div>

                  <div className="text-xs text-gray-500 flex flex-wrap gap-x-4 gap-y-1 bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                    <span>วันที่: <strong className="text-gray-700">{req.source_date}</strong></span>
                    {req.reason && <span>เหตุผล: {req.reason}</span>}
                  </div>
                </div>

                {isPending && (
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      disabled={Boolean(processingId)}
                      onClick={() => handleApproveRequest(req, false)}
                      className="py-2.5 bg-red-50 hover:bg-red-100 disabled:opacity-60 disabled:cursor-not-allowed text-red-600 font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center space-x-1 cursor-pointer transition"
                    >
                      <UserX size={15} />
                      <span>{isThisProcessing ? 'กำลังดำเนินการ...' : 'ปฏิเสธ'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(processingId)}
                      onClick={() => handleApproveRequest(req, true)}
                      className="py-2.5 bg-[#15803d] hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center space-x-1 cursor-pointer transition"
                    >
                      <UserCheck size={15} />
                      <span>{isThisProcessing ? 'กำลังดำเนินการ...' : 'อนุมัติ & อัปเดตกะ'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}