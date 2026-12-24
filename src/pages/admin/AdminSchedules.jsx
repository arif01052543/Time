import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, ArrowLeftRight, Settings2, Table2, AlertTriangle, RefreshCw
} from 'lucide-react';

import ScheduleSummaryTab from './schedules/ScheduleSummaryTab';
import ScheduleRequestsTab from './schedules/ScheduleRequestsTab';
import ScheduleTemplatesTab from './schedules/ScheduleTemplatesTab';
import ScheduleModals from './schedules/ScheduleModals';

// แคชข้อมูลตารางกะรายเดือนในหน่วยความจำ เพื่อให้สลับเดือนหรือเข้าหน้านี้ซ้ำได้ทันที
const schedulesCache = {};
// แคชรูปโปรไฟล์พนักงานแยกตามรหัสร้าน (เปลี่ยนเดือนไม่ต้องโหลดรูปซ้ำ)
const avatarCacheByShop = {};

// ล้างแคชเดือนอื่นของสาขาเดียวกันหลังมีการแก้ไขข้อมูล (เช่น เปลี่ยนโหมดกะ/แม่แบบกะ/จัดกะ)
const clearShopMonthCaches = (shopId, keepKey = '') => {
  const prefix = `${shopId}_`;
  Object.keys(schedulesCache).forEach((key) => {
    if (key.startsWith(prefix) && key !== keepKey) {
      delete schedulesCache[key];
    }
  });
};

export default function AdminSchedules({ selectedBranch, onBack }) {
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'templates' | 'requests'
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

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

  // Refs กัน Race Condition เวลาสลับสาขา/เดือนเร็ว ๆ และคุมจังหวะโหลดรูปโปรไฟล์เบื้องหลัง
  const fetchReqIdRef = useRef(0);
  const prevShopIdRef = useRef(null);
  const avatarRefreshedShopRef = useRef(null);

  useEffect(() => {
    const shopId = selectedBranch?.id || null;

    if (!shopId) {
      prevShopIdRef.current = null;
      avatarRefreshedShopRef.current = null;
      setEmployees([]);
      setShiftTemplates([]);
      setMonthSchedules([]);
      setTransferRequests([]);
      setLoadError('');
      setLoading(false);
      return;
    }

    // ถ้ามีการสลับสาขา ให้ปิด Modal เดิมที่เปิดค้างและรีเซ็ตสถานะโหลดรูป
    if (prevShopIdRef.current !== shopId) {
      prevShopIdRef.current = shopId;
      avatarRefreshedShopRef.current = null;
      setEditingEmpMode(null);
      setEditingCell(null);
      setShowBulkModal(false);
      setShowAdminSwapModal(false);
      setLoadError('');
    }

    setActiveShopId(shopId);
    loadAllData(false);
  }, [selectedBranch?.id, summaryMonth]);

  const loadAllData = async (forceRefresh = false) => {
    const shopId = selectedBranch?.id;
    if (!shopId) return;

    const validMonth =
      typeof summaryMonth === 'string' && /^\d{4}-\d{2}$/.test(summaryMonth)
        ? summaryMonth
        : todayStr.slice(0, 7);

    const cacheKey = `${shopId}_${validMonth}`;
    const reqId = ++fetchReqIdRef.current;

    if (forceRefresh) {
      // ล้างแคชเดือนอื่นของสาขานี้ กันข้อมูลพนักงาน/แม่แบบกะเก่าค้างตอนสลับเดือน
      clearShopMonthCaches(shopId, cacheKey);
    }

    const cached = schedulesCache[cacheKey];
    const hasCache = Boolean(cached);

    // แสดงแคชทันที (ถ้ามี) เพื่อให้เปลี่ยนเดือนหรือเข้าหน้านี้ลื่นไหล แล้วค่อยดึงข้อมูลจริงเบื้องหลังเสมอ
    if (hasCache) {
      setEmployees(cached.employees);
      setShiftTemplates(cached.shiftTemplates);
      setMonthSchedules(cached.monthSchedules);
      setTransferRequests(cached.transferRequests);
      setLoading(false);
    } else {
      // เคลียร์ข้อมูลร้านเก่า/เดือนเก่าไม่ให้แวบค้างตอนยังไม่มีแคช
      setEmployees([]);
      setShiftTemplates([]);
      setMonthSchedules([]);
      setTransferRequests([]);
      setLoading(true);
    }

    setLoadError('');
    setActiveShopId(shopId);

    try {
      const [y, m] = validMonth.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const monthStart = `${validMonth}-01`;
      const monthEnd = `${validMonth}-${String(lastDay).padStart(2, '0')}`;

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

      if (reqId !== fetchReqIdRef.current) return;

      if (empRes.error) throw empRes.error;
      if (shiftRes.error) throw shiftRes.error;
      if (monthRes.error) throw monthRes.error;
      if (reqRes.error) throw reqRes.error;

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
      setLoading(false);

      // จังหวะที่ 2: แอบรีเฟรช avatar_url เบื้องหลัง 1 ครั้งต่อการเข้าหน้า/สลับสาขา หรือเมื่อ forceRefresh
      if (forceRefresh || avatarRefreshedShopRef.current !== shopId) {
        avatarRefreshedShopRef.current = shopId;
        supabase
          .from('users')
          .select('id, avatar_url')
          .eq('shop_id', shopId)
          .eq('role', 'employee')
          .eq('status', 'approved')
          .not('avatar_url', 'is', null)
          .then(({ data: avatarRows, error: avatarErr }) => {
            if (avatarErr || reqId !== fetchReqIdRef.current) return;
            const avatarMap = {};
            (avatarRows || []).forEach((r) => {
              avatarMap[r.id] = r.avatar_url;
            });
            avatarCacheByShop[shopId] = avatarMap;

            setEmployees((prev) => {
              const merged = prev.map((emp) => ({
                ...emp,
                avatar_url: avatarMap[emp.id] || ''
              }));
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
      if (reqId !== fetchReqIdRef.current) return;
      setLoadError(
        hasCache
          ? `ไม่สามารถอัปเดตข้อมูลล่าสุดได้ (แสดงข้อมูลแคชเดิม): ${err.message}`
          : `โหลดข้อมูลตารางกะไม่สำเร็จ: ${err.message}`
      );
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
              type="button"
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
            type="button"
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
        {loadError && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3">
            <div className="flex items-center space-x-2 min-w-0">
              <AlertTriangle size={16} className="shrink-0" />
              <span className="font-semibold break-words">{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => loadAllData(true)}
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center space-x-1 shrink-0 cursor-pointer transition"
            >
              <RefreshCw size={12} />
              <span>ลองใหม่</span>
            </button>
          </div>
        )}

        {/* Tabs เมนู 3 ส่วน: ตารางกะ -> แม่แบบกะ -> คำขอสลับกะ */}
        <div className="grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm text-center w-full box-border">
          <button
            type="button"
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
            type="button"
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
            type="button"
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