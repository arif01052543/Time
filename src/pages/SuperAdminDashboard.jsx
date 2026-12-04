import React, { useState, useEffect } from 'react';
import { supabase, setActiveShopId } from '../services/supabaseClient';
import {
  ShieldCheck, Store, UserPlus, Lock, Unlock, Copy, Check,
  LogOut, Calendar, Users, RefreshCw, KeyRound, Plus, X,
  Pencil, Trash2, Search, ChevronDown, ChevronUp, Hash
} from 'lucide-react';

export default function SuperAdminDashboard({ onBack }) {
  const [masterKey, setMasterKey] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [copiedShopCodeId, setCopiedShopCodeId] = useState('');

  // ค้นหา, ตัวกรอง และเปิด-ปิดฟอร์มสร้างลูกค้าใหม่
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'suspended'
  const [showCreateForm, setShowCreateForm] = useState(false);

  // ฟอร์มสร้างลูกค้าใหม่
  const [newTenant, setNewTenant] = useState({
    shop_name: '',
    admin_name: '',
    admin_pin: '',
    max_branches: 1,
    expire_date: ''
  });
  const [creating, setCreating] = useState(false);

  // State สำหรับเพิ่มสาขาให้ลูกค้าเดิม
  const [branchModalShop, setBranchModalShop] = useState(null);
  const [newBranchName, setNewBranchName] = useState('');
  const [addingBranch, setAddingBranch] = useState(false);

  // State สำหรับแก้ไขข้อมูลร้าน/สาขา
  const [editModalShop, setEditModalShop] = useState(null);
  const [editForm, setEditForm] = useState({
    shop_name: '',
    admin_name: '',
    admin_pin: '',
    expire_date: '',
    subscription_status: 'active'
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // State สำหรับสถานะกำลังลบ
  const [deletingShopId, setDeletingShopId] = useState('');

  useEffect(() => {
    setActiveShopId(''); // เคลียร์รหัสร้านค้างในเครื่องทุกครั้งที่เข้าหน้า Super Admin
  }, []);

  // ฟังก์ชันตรวจสอบรหัสผ่านแอดมิน: ต้องยาว >= 6 ตัว และมีทั้งตัวอักษรภาษาอังกฤษ + ตัวเลข
  const validateAdminPassword = (pwd) => {
    const trimmed = pwd.trim();
    const hasLetter = /[a-zA-Z]/.test(trimmed);
    const hasNumber = /[0-9]/.test(trimmed);
    if (trimmed.length < 6 || !hasLetter || !hasNumber) {
      return 'รหัสผ่านแอดมินต้องมีความยาวอย่างน้อย 6 ตัวอักษร และต้องมีทั้งตัวอักษรภาษาอังกฤษปนกับตัวเลข (เช่น shop123)';
    }
    return null;
  };

  const fetchTenants = async (keyToUse = masterKey) => {
    setLoading(true);
    setActiveShopId('');
    try {
      const { data, error } = await supabase.rpc('super_get_tenants', {
        p_master_key: keyToUse.trim()
      });
      if (error) throw error;
      setTenants(data || []);
      setIsAuthenticated(true);
    } catch (err) {
      alert(err.message || 'รหัสผ่านไม่ถูกต้อง');
      setIsAuthenticated(false);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = (e) => {
    e.preventDefault();
    if (!masterKey.trim()) return;
    fetchTenants(masterKey);
  };

  const handleCreateTenant = async (e) => {
    e.preventDefault();
    const pwdError = validateAdminPassword(newTenant.admin_pin);
    if (pwdError) {
      alert(pwdError);
      return;
    }
    setCreating(true);
    setActiveShopId('');
    try {
      const { data, error } = await supabase.rpc('super_create_tenant', {
        p_master_key: masterKey.trim(),
        p_shop_name: newTenant.shop_name.trim(),
        p_admin_name: newTenant.admin_name.trim(),
        p_admin_pin: newTenant.admin_pin.trim(),
        p_max_branches: parseInt(newTenant.max_branches) || 1,
        p_expire_date: newTenant.expire_date || null
      });
      if (error) throw error;

      alert(`เปิดร้าน "${data.shop_name}" เรียบร้อยแล้ว!`);
      setNewTenant({
        shop_name: '',
        admin_name: '',
        admin_pin: '',
        max_branches: 1,
        expire_date: ''
      });
      setShowCreateForm(false);
      fetchTenants();
    } catch (err) {
      alert('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setCreating(false);
    }
  };

  // เปิดหน้าต่างเพิ่มสาขาให้ลูกค้าเดิม
  const openAddBranchModal = (shop) => {
    setBranchModalShop(shop);
    setNewBranchName(`${shop.shop_name} สาขา 2`);
  };

  // บันทึกสาขาใหม่ผูกกับเจ้าของร้านคนเดิม (พร้อมดึงพิกัดเริ่มต้นจากร้านต้นทาง)
  const handleAddBranch = async (e) => {
    e.preventDefault();
    if (!branchModalShop || !newBranchName.trim()) return;

    setAddingBranch(true);
    setActiveShopId('');
    try {
      let ownerUser = null;
      const { data: directAdmins, error: adminErr } = await supabase
        .from('users')
        .select('id, max_branches, shop_id')
        .eq('shop_id', branchModalShop.shop_id)
        .in('role', ['admin', 'owner'])
        .limit(1);

      if (adminErr) throw adminErr;

      if (directAdmins && directAdmins.length > 0) {
        ownerUser = directAdmins[0];
      } else {
        const { data: shopRow } = await supabase
          .from('shops')
          .select('owner_id')
          .eq('id', branchModalShop.shop_id)
          .maybeSingle();

        if (shopRow?.owner_id) {
          const { data: linkedOwner } = await supabase
            .from('users')
            .select('id, max_branches, shop_id')
            .eq('id', shopRow.owner_id)
            .maybeSingle();
          ownerUser = linkedOwner;
        }
      }

      if (!ownerUser) {
        throw new Error('ไม่พบบัญชีเจ้าของร้านต้นทาง กรุณาตรวจสอบข้อมูลแอดมิน');
      }

      const { data: parentShop } = await supabase
        .from('shops')
        .select('latitude, longitude')
        .eq('id', branchModalShop.shop_id)
        .maybeSingle();

      await supabase
        .from('shops')
        .update({ owner_id: ownerUser.id })
        .eq('id', branchModalShop.shop_id)
        .is('owner_id', null);

      const { error: insertErr } = await supabase
        .from('shops')
        .insert([{
          shop_name: newBranchName.trim(),
          owner_id: ownerUser.id,
          latitude: parentShop?.latitude ?? 0,
          longitude: parentShop?.longitude ?? 0,
          subscription_status: branchModalShop.subscription_status || 'active',
          expire_date: branchModalShop.expire_date || null
        }]);

      if (insertErr) throw insertErr;

      const { count } = await supabase
        .from('shops')
        .select('id', { count: 'exact', head: true })
        .or(`owner_id.eq.${ownerUser.id},id.eq.${ownerUser.shop_id}`);

      const updatedQuota = Math.max((ownerUser.max_branches || 1) + 1, count || 2);
      await supabase
        .from('users')
        .update({ max_branches: updatedQuota })
        .eq('id', ownerUser.id);

      alert(`เพิ่มสาขา "${newBranchName.trim()}" เรียบร้อยแล้ว!\nเจ้าของร้านสามารถล็อกอินด้วยรหัสผ่านเดิมเพื่อเลือกสาขาได้ทันที`);
      setBranchModalShop(null);
      setNewBranchName('');
      fetchTenants();
    } catch (err) {
      alert('เพิ่มสาขาไม่สำเร็จ: ' + err.message);
    } finally {
      setAddingBranch(false);
    }
  };

  // เปิดหน้าต่างแก้ไขข้อมูลร้าน/สาขา
  const openEditModal = (shop) => {
    setEditModalShop(shop);
    setEditForm({
      shop_name: shop.shop_name || '',
      admin_name: shop.admin_name || '',
      admin_pin: shop.admin_pin || '',
      expire_date: shop.expire_date || '',
      subscription_status: shop.subscription_status || 'active'
    });
  };

  // บันทึกการแก้ไขร้าน/สาขา
  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editModalShop || !editForm.shop_name.trim()) return;

    if (editModalShop.admin_name) {
      const pwdError = validateAdminPassword(editForm.admin_pin);
      if (pwdError) {
        alert(pwdError);
        return;
      }
    }

    setSavingEdit(true);
    setActiveShopId('');
    try {
      const { error: shopErr } = await supabase
        .from('shops')
        .update({
          shop_name: editForm.shop_name.trim(),
          expire_date: editForm.expire_date || null,
          subscription_status: editForm.subscription_status
        })
        .eq('id', editModalShop.shop_id);

      if (shopErr) throw shopErr;

      if (editModalShop.admin_name) {
        const { error: userErr } = await supabase
          .from('users')
          .update({
            name: editForm.admin_name.trim(),
            pin_code: editForm.admin_pin.trim()
          })
          .eq('shop_id', editModalShop.shop_id)
          .in('role', ['admin', 'owner']);

        if (userErr) throw userErr;
      }

      alert('บันทึกการแก้ไขเรียบร้อยแล้ว!');
      setEditModalShop(null);
      fetchTenants();
    } catch (err) {
      alert('แก้ไขข้อมูลไม่สำเร็จ: ' + err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  // ลบร้านค้าหรือสาขา
  const handleDeleteShop = async (shop) => {
    const isSubBranch = !shop.admin_name;
    const warningMsg = isSubBranch
      ? `ยืนยันการลบสาขา "${shop.shop_name}" ?\n(ข้อมูลพนักงานและประวัติลงเวลาของสาขานี้จะถูกลบทั้งหมด แต่ร้านหลักยังอยู่ปกติ)`
      : `⚠️ ยืนยันการลบร้าน "${shop.shop_name}" ?\nข้อมูลแอดมิน พนักงาน สลิปเงินเดือน และประวัติลงเวลาทั้งหมดของร้านนี้จะถูกลบถาวร ไม่สามารถกู้คืนได้!`;

    if (!window.confirm(warningMsg)) return;

    setDeletingShopId(shop.shop_id);
    setActiveShopId('');
    try {
      await supabase.from('payrolls').delete().eq('shop_id', shop.shop_id);
      await supabase.from('advances').delete().eq('shop_id', shop.shop_id);
      await supabase.from('leaves').delete().eq('shop_id', shop.shop_id);
      await supabase.from('time_entries').delete().eq('shop_id', shop.shop_id);
      await supabase.from('users').delete().eq('shop_id', shop.shop_id);

      const { error: delErr } = await supabase
        .from('shops')
        .delete()
        .eq('id', shop.shop_id);

      if (delErr) throw delErr;

      alert(`ลบ "${shop.shop_name}" เรียบร้อยแล้ว`);
      fetchTenants();
    } catch (err) {
      alert('ลบไม่สำเร็จ: ' + err.message);
    } finally {
      setDeletingShopId('');
    }
  };

  const handleToggleStatus = async (shop) => {
    const nextStatus = shop.subscription_status === 'active' ? 'suspended' : 'active';
    const confirmMsg =
      nextStatus === 'suspended'
        ? `ยืนยัน "ระงับการใช้งาน" ร้าน ${shop.shop_name} (ลูกค้าค้างจ่าย)?`
        : `ยืนยัน "เปิดใช้งาน" ร้าน ${shop.shop_name}?`;

    if (!window.confirm(confirmMsg)) return;

    try {
      const { error } = await supabase.rpc('super_update_tenant_status', {
        p_master_key: masterKey.trim(),
        p_shop_id: shop.shop_id,
        p_status: nextStatus,
        p_expire_date: shop.expire_date
      });
      if (error) throw error;
      fetchTenants();
    } catch (err) {
      alert('อัปเดตสถานะไม่สำเร็จ: ' + err.message);
    }
  };

  const handleCopyInvite = (shop) => {
    const text = `เปิดระบบให้เรียบร้อยครับ นี่คือข้อมูลสำหรับเข้าใช้งานระบบ TimeTrack 🎉\nร้าน: ${shop.shop_name}\n\n🔗 ลิงก์เข้าใช้งานระบบ (ใช้ลิงก์เดียวกันทั้งเจ้าของร้านและพนักงาน):\n${window.location.origin}\n(แนะนำให้เปิดลิงก์ใน Safari หรือ Chrome แล้วกด "เพิ่มไปยังหน้าจอโฮม" เพื่อเก็บเป็นไอคอนแอปครับ)\n\n👨‍💼 สำหรับเจ้าของร้าน:\nเข้าลิงก์ด้านบน -> กดปุ่ม "เจ้าของร้าน" มุมขวาบน แล้วกรอกข้อมูลนี้:\n• ชื่อผู้ใช้งาน: ${shop.admin_name || '-'}\n• รหัสผ่าน: ${shop.admin_pin || '-'}\n\n👷‍♂️ สำหรับพนักงาน (ส่งลิงก์ด้านบนพร้อมรหัสร้านนี้ให้พนักงานสมัคร):\nเข้าลิงก์ด้านบน -> กดปุ่ม "ลงทะเบียนที่นี่" แล้วนำรหัสร้านด้านล่างไปวาง:\n${shop.shop_id}`;
    navigator.clipboard.writeText(text);
    setCopiedId(shop.shop_id);
    setTimeout(() => setCopiedId(''), 2000);
  };

  const handleCopyShopCode = (shopId) => {
    navigator.clipboard.writeText(shopId);
    setCopiedShopCodeId(shopId);
    setTimeout(() => setCopiedShopCodeId(''), 2000);
  };

  // คำนวณสถิติรวม
  const activeCount = tenants.filter((t) => t.subscription_status === 'active').length;
  const suspendedCount = tenants.filter((t) => t.subscription_status !== 'active').length;
  const totalEmployees = tenants.reduce((sum, t) => sum + (Number(t.employee_count) || 0), 0);

  // กรองรายชื่อร้านค้าตามคำค้นหาและสถานะ
  const filteredTenants = tenants.filter((shop) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' && shop.subscription_status === 'active') ||
      (statusFilter === 'suspended' && shop.subscription_status !== 'active');

    const q = searchTerm.trim().toLowerCase();
    if (!q) return matchesStatus;

    const matchName = (shop.shop_name || '').toLowerCase().includes(q);
    const matchAdmin = (shop.admin_name || '').toLowerCase().includes(q);
    const matchId = (shop.shop_id || '').toLowerCase().includes(q);
    return matchesStatus && (matchName || matchAdmin || matchId);
  });

  // หน้าจอกรอกรหัสลับ Super Admin
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen w-full bg-slate-900 flex items-center justify-center p-4 overflow-x-hidden">
        <div className="bg-slate-800 border border-slate-700 p-6 sm:p-8 rounded-3xl max-w-sm w-full space-y-5 text-white shadow-2xl">
          <div className="w-16 h-16 bg-emerald-500/20 text-emerald-400 rounded-2xl flex items-center justify-center mx-auto border border-emerald-500/30">
            <ShieldCheck size={34} />
          </div>
          <div className="text-center space-y-1">
            <h1 className="text-xl font-extrabold">Super Admin Portal</h1>
            <p className="text-xs text-slate-400">ระบบจัดการร้านค้าลูกค้า (สำหรับผู้พัฒนา)</p>
          </div>
          <form onSubmit={handleLogin} className="space-y-3">
            <div className="relative">
              <KeyRound size={16} className="absolute left-3.5 top-3.5 text-slate-400" />
              <input
                type="password"
                value={masterKey}
                onChange={(e) => setMasterKey(e.target.value)}
                placeholder="กรอก Master Key"
                className="w-full pl-10 pr-4 py-3 bg-slate-900 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500 box-border"
                required
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 font-bold rounded-xl text-sm transition cursor-pointer"
            >
              {loading ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบจัดการ'}
            </button>
          </form>
          <button
            onClick={onBack}
            className="w-full text-xs text-slate-400 hover:text-white transition cursor-pointer"
          >
            ← กลับหน้าหลัก
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-gray-50 pb-12 overflow-x-hidden">
      {/* Header */}
      <div className="bg-slate-900 text-white p-4 sm:p-6 shadow-md sticky top-0 z-20 w-full">
        <div className="max-w-4xl lg:max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="p-2.5 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/30 shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div className="min-w-0">
              <h1 className="font-extrabold text-base sm:text-lg truncate">ระบบจัดการลูกค้า (Super Admin)</h1>
              <p className="text-xs text-slate-400 truncate">เปิดร้านใหม่ & ควบคุมสิทธิ์การชำระเงิน</p>
            </div>
          </div>
          <div className="flex items-center space-x-2 shrink-0">
            <button
              onClick={() => fetchTenants()}
              className="p-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-300 cursor-pointer transition"
              title="รีเฟรชข้อมูล"
            >
              <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              onClick={onBack}
              className="px-3 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded-xl text-xs font-bold flex items-center space-x-1 cursor-pointer transition"
            >
              <LogOut size={15} />
              <span>ออก</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-4xl lg:max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        {/* แถบสรุปภาพรวม 4 ช่อง */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-xs">
            <p className="text-[11px] sm:text-xs text-gray-400 font-medium">ร้าน / สาขาทั้งหมด</p>
            <p className="text-xl sm:text-2xl font-black text-gray-800 font-mono mt-0.5">{tenants.length}</p>
          </div>
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-emerald-100 shadow-xs">
            <p className="text-[11px] sm:text-xs text-emerald-700 font-medium">ใช้งานปกติ</p>
            <p className="text-xl sm:text-2xl font-black text-[#15803d] font-mono mt-0.5">{activeCount}</p>
          </div>
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-red-100 shadow-xs">
            <p className="text-[11px] sm:text-xs text-red-600 font-medium">ระงับการใช้งาน</p>
            <p className="text-xl sm:text-2xl font-black text-red-600 font-mono mt-0.5">{suspendedCount}</p>
          </div>
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-blue-100 shadow-xs">
            <p className="text-[11px] sm:text-xs text-blue-700 font-medium">พนักงานรวมทุกร้าน</p>
            <p className="text-xl sm:text-2xl font-black text-blue-700 font-mono mt-0.5">{totalEmployees}</p>
          </div>
        </div>

        {/* ปุ่มเปิด-ปิดฟอร์มสร้างลูกค้าใหม่ (ลดความรกของหน้าจอ) */}
        <div className="bg-white rounded-3xl shadow-xs border border-gray-100 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="w-full p-4 sm:p-5 flex items-center justify-between gap-3 hover:bg-emerald-50/40 transition cursor-pointer text-left"
          >
            <div className="flex items-center space-x-3 min-w-0">
              <div className="w-10 h-10 bg-emerald-100 text-[#15803d] rounded-2xl flex items-center justify-center shrink-0">
                <UserPlus size={20} />
              </div>
              <div className="min-w-0">
                <h2 className="font-extrabold text-gray-800 text-sm sm:text-base truncate">
                  เปิดร้านลูกค้าใหม่ (สร้างร้าน + แอดมินพร้อมกัน)
                </h2>
                <p className="text-[11px] sm:text-xs text-gray-400 truncate">
                  กดเพื่อกรอกข้อมูลเปิดบัญชีให้ลูกค้าใหม่ทันที
                </p>
              </div>
            </div>
            <div className="px-3 py-1.5 bg-[#15803d] text-white rounded-xl text-xs font-bold flex items-center space-x-1 shrink-0">
              {showCreateForm ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              <span>{showCreateForm ? 'ซ่อนฟอร์ม' : 'เปิดร้านใหม่'}</span>
            </div>
          </button>

          {showCreateForm && (
            <form
              onSubmit={handleCreateTenant}
              className="p-4 sm:p-6 pt-2 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs sm:text-sm"
            >
              <div>
                <label className="font-bold text-gray-700 block mb-1">ชื่อร้านลูกค้า *</label>
                <input
                  type="text"
                  placeholder="เช่น ร้านคาเฟ่สุขใจ"
                  value={newTenant.shop_name}
                  onChange={(e) => setNewTenant({ ...newTenant, shop_name: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">ชื่อเจ้าของร้าน (ใช้ล็อกอิน) *</label>
                <input
                  type="text"
                  placeholder="เช่น คุณบอส"
                  value={newTenant.admin_name}
                  onChange={(e) => setNewTenant({ ...newTenant, admin_name: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">ตั้งรหัสผ่านแอดมิน (ตัวอักษร + ตัวเลข 6 ตัวขึ้นไป) *</label>
                <input
                  type="text"
                  placeholder="เช่น admin8899"
                  value={newTenant.admin_pin}
                  onChange={(e) => setNewTenant({ ...newTenant, admin_pin: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 font-mono font-bold focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">วันหมดอายุรอบบิล (เว้นว่างได้)</label>
                <input
                  type="date"
                  value={newTenant.expire_date}
                  onChange={(e) => setNewTenant({ ...newTenant, expire_date: e.target.value })}
                  className="w-full min-w-0 max-w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border appearance-none"
                />
              </div>

              <div className="sm:col-span-2 pt-1 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="w-full sm:w-auto px-5 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex-1 py-3 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
                >
                  {creating ? 'กำลังสร้างร้านและบัญชี...' : '+ ยืนยันสร้างร้านลูกค้าใหม่'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* แถบค้นหา & ตัวกรองสถานะ */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหาชื่อร้าน, ชื่อแอดมิน หรือรหัสร้าน..."
              className="w-full pl-9 pr-8 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs sm:text-sm focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-xl shrink-0 text-center">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                statusFilter === 'all' ? 'bg-white text-gray-800 shadow-xs' : 'text-gray-500'
              }`}
            >
              ทั้งหมด ({tenants.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                statusFilter === 'active' ? 'bg-white text-[#15803d] shadow-xs' : 'text-gray-500'
              }`}
            >
              ปกติ ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('suspended')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                statusFilter === 'suspended' ? 'bg-white text-red-600 shadow-xs' : 'text-gray-500'
              }`}
            >
              ระงับ ({suspendedCount})
            </button>
          </div>
        </div>

        {/* รายชื่อร้านลูกค้าทั้งหมด */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="font-extrabold text-gray-700 text-xs sm:text-sm">
              รายการร้านค้าที่แสดง ({filteredTenants.length} จาก {tenants.length} รายการ)
            </h3>
          </div>

          {filteredTenants.length === 0 ? (
            <div className="bg-white p-10 rounded-3xl border border-gray-100 text-center text-xs sm:text-sm text-gray-400">
              ไม่พบร้านค้าที่ตรงกับเงื่อนไขการค้นหา
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {filteredTenants.map((shop) => {
                const isActive = shop.subscription_status === 'active';
                const isDeletingThis = deletingShopId === shop.shop_id;
                return (
                  <div
                    key={shop.shop_id}
                    className={`bg-white p-4 sm:p-5 rounded-3xl border shadow-xs flex flex-col justify-between gap-3.5 transition ${
                      isActive ? 'border-gray-100 hover:border-emerald-200' : 'border-red-200 bg-red-50/30'
                    }`}
                  >
                    <div className="space-y-2">
                      {/* ชื่อร้าน & ป้ายสถานะ */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center space-x-2 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              isActive ? 'bg-emerald-50 text-[#15803d]' : 'bg-red-100 text-red-600'
                            }`}
                          >
                            <Store size={18} />
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-extrabold text-gray-800 text-sm sm:text-base truncate">
                              {shop.shop_name}
                            </h4>
                            <button
                              type="button"
                              onClick={() => handleCopyShopCode(shop.shop_id)}
                              title="กดเพื่อคัดลอกรหัสร้าน"
                              className="inline-flex items-center space-x-1 text-[10px] font-mono text-gray-400 hover:text-emerald-700 cursor-pointer"
                            >
                              <Hash size={10} />
                              <span className="truncate max-w-[160px]">{shop.shop_id}</span>
                              {copiedShopCodeId === shop.shop_id ? (
                                <Check size={11} className="text-emerald-600" />
                              ) : (
                                <Copy size={10} />
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                          <span
                            className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold ${
                              isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {isActive ? 'ใช้งานปกติ' : 'ระงับการใช้งาน'}
                          </span>
                          {!shop.admin_name && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              สาขาย่อย
                            </span>
                          )}
                        </div>
                      </div>

                      {/* ข้อมูลแอดมิน & สถิติร้าน */}
                      <div className="bg-gray-50/90 p-3 rounded-2xl border border-gray-100 text-xs text-gray-600 space-y-1.5">
                        {shop.admin_name ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              แอดมิน: <strong className="text-gray-800">{shop.admin_name}</strong>
                            </span>
                            <span>
                              รหัสผ่าน:{' '}
                              <strong className="font-mono text-[#15803d] bg-white px-2 py-0.5 rounded-md border border-emerald-200">
                                {shop.admin_pin || '-'}
                              </strong>
                            </span>
                          </div>
                        ) : (
                          <p className="text-blue-700 font-medium text-[11px]">
                            ใช้บัญชีเจ้าของร้านหลักในการเข้าจัดการสาขานี้
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-200/70 text-[11px] text-gray-500">
                          <span className="flex items-center space-x-1 font-semibold">
                            <Users size={13} className="text-gray-400" />
                            <span>พนักงาน {shop.employee_count} คน</span>
                          </span>
                          {shop.expire_date ? (
                            <span className="flex items-center space-x-1 text-amber-700 font-bold">
                              <Calendar size={13} />
                              <span>หมดอายุ: {shop.expire_date}</span>
                            </span>
                          ) : (
                            <span className="text-gray-400">ไม่กำหนดวันหมดอายุ</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* ปุ่มคัดลอกข้อมูลส่งลูกค้า (เด่นชัด กดง่าย) */}
                    <div className="space-y-2 pt-1">
                      <button
                        onClick={() => handleCopyInvite(shop)}
                        className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer border ${
                          copiedId === shop.shop_id
                            ? 'bg-emerald-50 border-emerald-300 text-[#15803d]'
                            : 'bg-slate-800 hover:bg-slate-900 border-slate-800 text-white'
                        }`}
                      >
                        {copiedId === shop.shop_id ? (
                          <>
                            <Check size={15} className="text-emerald-600" />
                            <span>คัดลอกข้อความเชิญเรียบร้อยแล้ว!</span>
                          </>
                        ) : (
                          <>
                            <Copy size={14} />
                            <span>คัดลอกข้อมูล & ลิงก์ส่งให้ลูกค้า</span>
                          </>
                        )}
                      </button>

                      {/* แถบปุ่มจัดการรอง */}
                      <div className="grid grid-cols-4 gap-1.5">
                        <button
                          onClick={() => openAddBranchModal(shop)}
                          className="py-2 px-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate"
                        >
                          <Plus size={13} className="shrink-0" />
                          <span>เพิ่มสาขา</span>
                        </button>

                        <button
                          onClick={() => openEditModal(shop)}
                          className="py-2 px-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate"
                        >
                          <Pencil size={12} className="shrink-0" />
                          <span>แก้ไข</span>
                        </button>

                        <button
                          onClick={() => handleToggleStatus(shop)}
                          className={`py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate ${
                            isActive
                              ? 'bg-orange-100 hover:bg-orange-200 text-orange-800'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {isActive ? <Lock size={12} className="shrink-0" /> : <Unlock size={12} className="shrink-0" />}
                          <span>{isActive ? 'ระงับ' : 'ปลดล็อก'}</span>
                        </button>

                        <button
                          onClick={() => handleDeleteShop(shop)}
                          disabled={isDeletingThis}
                          className="py-2 px-1.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate"
                        >
                          <Trash2 size={12} className="shrink-0" />
                          <span>{isDeletingThis ? 'ลบ...' : 'ลบ'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal เพิ่มสาขาใหม่ให้ลูกค้าเดิม */}
      {branchModalShop && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-gray-800 text-base flex items-center space-x-2">
                <Store size={18} className="text-emerald-600 shrink-0" />
                <span>เพิ่มสาขาใหม่ให้ลูกค้า</span>
              </h3>
              <button
                onClick={() => setBranchModalShop(null)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-xs text-emerald-800 space-y-1">
              <p>ร้านต้นทาง: <strong>{branchModalShop.shop_name}</strong></p>
              <p>ระบบจะผูกสาขาใหม่เข้ากับบัญชีเจ้าของร้านเดิมโดยอัตโนมัติ ลูกค้าสามารถล็อกอินด้วยรหัสผ่านเดิมแล้วกดเลือกสาขาได้ทันที</p>
            </div>

            <form onSubmit={handleAddBranch} className="space-y-4 text-xs sm:text-sm">
              <div>
                <label className="font-bold text-gray-700 block mb-1">ชื่อสาขาใหม่ *</label>
                <input
                  type="text"
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="เช่น ร้านคาเฟ่สุขใจ สาขา 2"
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-semibold box-border"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={addingBranch}
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
              >
                {addingBranch ? 'กำลังสร้างสาขา...' : 'ยืนยันเปิดสาขาใหม่'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal แก้ไขข้อมูลร้านค้า/สาขา */}
      {editModalShop && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-gray-800 text-base flex items-center space-x-2">
                <Pencil size={17} className="text-amber-600 shrink-0" />
                <span>แก้ไขข้อมูลร้านค้า / สาขา</span>
              </h3>
              <button
                onClick={() => setEditModalShop(null)}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5 text-xs sm:text-sm">
              <div>
                <label className="font-bold text-gray-700 block mb-1">ชื่อร้าน / ชื่อสาขา *</label>
                <input
                  type="text"
                  value={editForm.shop_name}
                  onChange={(e) => setEditForm({ ...editForm, shop_name: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-semibold box-border"
                  required
                />
              </div>

              {editModalShop.admin_name && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">ชื่อแอดมิน *</label>
                    <input
                      type="text"
                      value={editForm.admin_name}
                      onChange={(e) => setEditForm({ ...editForm, admin_name: e.target.value })}
                      className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">รหัสผ่าน (6 ตัวขึ้นไป) *</label>
                    <input
                      type="text"
                      value={editForm.admin_pin}
                      onChange={(e) => setEditForm({ ...editForm, admin_pin: e.target.value })}
                      className="w-full p-3 border rounded-xl bg-gray-50 font-mono font-bold focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-gray-700">วันหมดอายุรอบบิล</label>
                  {editForm.expire_date && (
                    <button
                      type="button"
                      onClick={() => setEditForm({ ...editForm, expire_date: '' })}
                      className="text-[11px] text-red-500 hover:underline cursor-pointer"
                    >
                      ล้างวันที่
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={editForm.expire_date}
                  onChange={(e) => setEditForm({ ...editForm, expire_date: e.target.value })}
                  className="w-full min-w-0 max-w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border appearance-none"
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">สถานะการใช้งาน</label>
                <select
                  value={editForm.subscription_status}
                  onChange={(e) => setEditForm({ ...editForm, subscription_status: e.target.value })}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-semibold box-border"
                >
                  <option value="active">ใช้งานปกติ (Active)</option>
                  <option value="suspended">ระงับการใช้งาน (Suspended)</option>
                </select>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditModalShop(null)}
                  className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 py-3 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
                >
                  {savingEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}