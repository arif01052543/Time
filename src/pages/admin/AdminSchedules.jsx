import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, ArrowLeftRight, Settings2, Table2
} from 'lucide-react';

import ScheduleSummaryTab from './schedules/ScheduleSummaryTab';
import ScheduleRequestsTab from './schedules/ScheduleRequestsTab';
import ScheduleTemplatesTab from './schedules/ScheduleTemplatesTab';
import ScheduleModals from './schedules/ScheduleModals';

// แคชข้อมูลตารางกะรายเดือนในหน่วยความจำ เพื่อให้สลับเดือนหรือเข้าหน้านี้ซ้ำได้ทันที
const schedulesCache = {};
// แคชรูปโปรไฟล์พนักงานแยกตามรหัสร้าน (เปลี่ยนเดือนไม่ต้องโหลดรูปซ้ำ)
const avatarCacheByShop = {};

export default function AdminSchedules({ selectedBranch, onBack }) {
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'templates' | 'requests'
  const [loading, setLoading] = useState(true);

  const todayStr = (() => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().split('T')[0];
  })();

  const [summaryMonth, setSummaryMonth] = useState(() => todayStr.slice(0, 7));

  const [employees, setEmployees] = useState([]);
  const [shiftTemplates, setShiftTemplates] = useState([]);
  const [monthSchedules, setMonthSchedules] = useState([]);
  const [transferRequests, setTransferRequests] = useState([]);

  // Modal States
  const [editingEmpMode, setEditingEmpMode] = useState(null);
  const [editingCell, setEditingCell] = useState(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkInitialEmpId, setBulkInitialEmpId] = useState('');
  const [showAdminSwapModal, setShowAdminSwapModal] = useState(false);

  useEffect(() => {
    if (selectedBranch?.id) {
      setActiveShopId(selectedBranch.id);
      loadAllData();
    }
  }, [selectedBranch, summaryMonth]);

  const loadAllData = async (forceRefresh = false) => {
    if (!selectedBranch?.id) return;

    const shopId = selectedBranch.id;
    const cacheKey = `${shopId}_${summaryMonth}`;

    if (!forceRefresh && schedulesCache[cacheKey]) {
      const cached = schedulesCache[cacheKey];
      setEmployees(cached.employees);
      setShiftTemplates(cached.shiftTemplates);
      setMonthSchedules(cached.monthSchedules);
      setTransferRequests(cached.transferRequests);
      setLoading(false);
    } else {
      setLoading(true);
    }

    try {
      const [y, m] = summaryMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const monthStart = `${summaryMonth}-01`;
      const monthEnd = `${summaryMonth}-${String(lastDay).padStart(2, '0')}`;

      // จังหวะที่ 1: ยิงทั้ง 4 คำสั่งพร้อมกันแบบไม่ดึง avatar_url เพื่อให้ตารางกะแสดงผลทันที
      const [empRes, shiftRes, monthRes, reqRes] = await Promise.all([
        supabase
          .from('users')
          .select('id, name, position, is_flexible_shift, work_start, work_end, off_day')
          .eq('shop_id', shopId)
          .eq('role', 'employee')
          .eq('status', 'approved')
          .order('name', { ascending: true }),
        supabase
          .from('shop_shifts')
          .select('*')
          .eq('shop_id', shopId)
          .order('start_time', { ascending: true }),
        supabase
          .from('employee_schedules')
          .select('*')
          .eq('shop_id', shopId)
          .gte('work_date', monthStart)
          .lte('work_date', monthEnd),
        supabase
          .from('shift_transfers')
          .select('*')
          .eq('shop_id', shopId)
          .gte('source_date', monthStart)
          .lte('source_date', monthEnd)
          .order('source_date', { ascending: false })
          .order('created_at', { ascending: false })
      ]);

      if (empRes.error) throw empRes.error;
      if (shiftRes.error) throw shiftRes.error;

      const cachedAvatars = avatarCacheByShop[shopId] || {};
      const nextEmployees = (empRes.data || []).map((emp) => ({
        ...emp,
        avatar_url: cachedAvatars[emp.id] || ''
      }));
      const nextTemplates = shiftRes.data || [];
      const nextSchedules = monthRes.data || [];
      const nextRequests = reqRes.data || [];

      schedulesCache[cacheKey] = {
        employees: nextEmployees,
        shiftTemplates: nextTemplates,
        monthSchedules: nextSchedules,
        transferRequests: nextRequests
      };

      setEmployees(nextEmployees);
      setShiftTemplates(nextTemplates);
      setMonthSchedules(nextSchedules);
      setTransferRequests(nextRequests);
      setLoading(false); // ปิดหน้าโหลดทันทีไม่ต้องรอรูป!

      // จังหวะที่ 2: แอบดึง avatar_url เบื้องหลัง (ทำเฉพาะเมื่อยังไม่มีใน Cache ของร้านนี้)
      if (!avatarCacheByShop[shopId]) {
        supabase
          .from('users')
          .select('id, avatar_url')
          .eq('shop_id', shopId)
          .eq('role', 'employee')
          .eq('status', 'approved')
          .not('avatar_url', 'is', null)
          .then(({ data: avatarRows }) => {
            const avatarMap = {};
            (avatarRows || []).forEach((r) => {
              avatarMap[r.id] = r.avatar_url;
            });
            avatarCacheByShop[shopId] = avatarMap;

            if (Object.keys(avatarMap).length === 0) return;
            setEmployees((prev) => {
              const merged = prev.map((emp) =>
                avatarMap[emp.id] ? { ...emp, avatar_url: avatarMap[emp.id] } : emp
              );
              if (schedulesCache[cacheKey]) {
                schedulesCache[cacheKey].employees = merged;
              }
              return merged;
            });
          })
          .catch(() => {});
      }
    } catch (err) {
      console.error('Error loading schedules:', err);
      setLoading(false);
    }
  };

  const pendingCount = transferRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="min-h-screen w-full bg-gray-50 pb-12 overflow-x-hidden flex flex-col">
      {/* Header เต็มจอ 100% */}
      <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full">
        <div className="w-full max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center space-x-3 min-w-0 flex-1 text-left">
            <button
              onClick={onBack}
              className="w-10 h-10 bg-white/15 hover:bg-white/25 text-white rounded-2xl flex items-center justify-center transition cursor-pointer shrink-0"
            >
              <ArrowLeft size={20} />
            </button>
            <div className="min-w-0 flex-1 text-left">
              <h1 className="font-extrabold text-white text-base sm:text-lg lg:text-xl leading-tight text-left">
                จัดการกะ & ตารางกะ
              </h1>
              <p className="text-xs text-emerald-100 truncate mt-0.5 text-left">
                ร้าน : {selectedBranch?.shop_name || 'สาขาหลัก'}
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowAdminSwapModal(true)}
            className="bg-white text-[#15803d] hover:bg-emerald-50 text-xs sm:text-sm font-bold px-3.5 py-2.5 rounded-2xl flex items-center justify-center space-x-1.5 shadow-md transition active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ArrowLeftRight size={15} className="shrink-0" />
            <span>โอน/สลับกะ</span>
          </button>
        </div>
      </div>

      {/* Main Content เต็มพื้นที่ Responsive */}
      <div className="w-full max-w-7xl mx-auto px-3.5 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-4 flex-1 box-border">
        {/* Tabs เมนู 3 ส่วน: ตารางกะ -> แม่แบบกะ -> คำขอสลับกะ */}
        <div className="grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm text-center w-full box-border">
          <button
            onClick={() => setActiveTab('summary')}
            className={`py-2.5 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold flex items-center justify-center space-x-1 sm:space-x-1.5 transition cursor-pointer ${
              activeTab === 'summary'
                ? 'bg-emerald-50 text-[#15803d] border border-emerald-200'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Table2 size={14} className="shrink-0 hidden sm:inline" />
            <span className="truncate">จัดกะ</span>
          </button>

          <button
            onClick={() => setActiveTab('templates')}
            className={`py-2.5 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold flex items-center justify-center space-x-1 sm:space-x-1.5 transition cursor-pointer ${
              activeTab === 'templates'
                ? 'bg-blue-50 text-blue-800 border border-blue-200'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <Settings2 size={14} className="shrink-0 hidden sm:inline" />
            <span className="truncate">แม่แบบกะ ({shiftTemplates.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('requests')}
            className={`py-2.5 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold flex items-center justify-center space-x-1 sm:space-x-1.5 transition cursor-pointer ${
              activeTab === 'requests'
                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <ArrowLeftRight size={14} className="shrink-0 hidden sm:inline" />
            <span className="truncate">คำขอสลับกะ ({pendingCount})</span>
          </button>
        </div>

        {activeTab === 'summary' && (
          <ScheduleSummaryTab
            selectedBranch={selectedBranch}
            summaryMonth={summaryMonth}
            setSummaryMonth={setSummaryMonth}
            todayStr={todayStr}
            loading={loading}
            employees={employees}
            shiftTemplates={shiftTemplates}
            monthSchedules={monthSchedules}
            onOpenBulkModal={(empId = '') => {
              setBulkInitialEmpId(empId);
              setShowBulkModal(true);
            }}
            onOpenEmpModeModal={(emp) => setEditingEmpMode(emp)}
            onSelectCell={(cellData) => setEditingCell(cellData)}
            onGoToTemplates={() => setActiveTab('templates')}
            onReload={() => loadAllData(true)}
          />
        )}

        {activeTab === 'templates' && (
          <ScheduleTemplatesTab
            selectedBranch={selectedBranch}
            shiftTemplates={shiftTemplates}
            onReload={() => loadAllData(true)}
          />
        )}

        {activeTab === 'requests' && (
          <ScheduleRequestsTab
            selectedBranch={selectedBranch}
            summaryMonth={summaryMonth}
            setSummaryMonth={setSummaryMonth}
            loading={loading}
            employees={employees}
            transferRequests={transferRequests}
            onReload={() => loadAllData(true)}
          />
        )}
      </div>

      {/* รวม Modal ทั้งหมด */}
      <ScheduleModals
        selectedBranch={selectedBranch}
        summaryMonth={summaryMonth}
        setSummaryMonth={setSummaryMonth}
        todayStr={todayStr}
        employees={employees}
        shiftTemplates={shiftTemplates}
        monthSchedules={monthSchedules}
        editingEmpMode={editingEmpMode}
        setEditingEmpMode={setEditingEmpMode}
        editingCell={editingCell}
        setEditingCell={setEditingCell}
        showBulkModal={showBulkModal}
        setShowBulkModal={setShowBulkModal}
        bulkInitialEmpId={bulkInitialEmpId}
        showAdminSwapModal={showAdminSwapModal}
        setShowAdminSwapModal={setShowAdminSwapModal}
        onReload={() => loadAllData(true)}
      />
    </div>
  );
}