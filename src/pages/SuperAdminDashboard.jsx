import React, { useState, useEffect, useRef, useCallback } from 'react';
import { supabase, setActiveShopId } from '../services/supabaseClient';
import {
  ShieldCheck, Store, UserPlus, Lock, Unlock, Copy, Check,
  LogOut, Calendar, Users, RefreshCw, KeyRound, Plus, X,
  Pencil, Trash2, Search, ChevronDown, ChevronUp, Hash,
  Sparkles, Crown, AlertCircle, ArrowUpRight
} from 'lucide-react';

// แปลง Date เป็น YYYY-MM-DD ตามเวลาท้องถิ่น
const formatDateOnly = (dt) =>
  `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

// แปลงสตริงวันที่ YYYY-MM-DD แบบ Local Time และตรวจความถูกต้องจริง (กันเคสอย่าง 2026-02-31)
const parseDateOnly = (dateVal) => {
  if (!dateVal) return null;
  const match = String(dateVal).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(y, m - 1, d);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
};

// สร้างสตริงวันที่ YYYY-MM-DD ตามเวลาท้องถิ่น บวกเพิ่มได้ตามจำนวนวัน
const getLocalDateStr = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return formatDateOnly(d);
};

// ตัดเฉพาะส่วน YYYY-MM-DD สำหรับใส่ใน <input type="date" />
const normalizeDateInput = (dateVal) => {
  const dt = parseDateOnly(dateVal);
  return dt ? formatDateOnly(dt) : '';
};

// บวกวันต่อจากวันหมดอายุเดิม (ถ้ายังไม่หมดอายุ) หรือเริ่มนับจากวันนี้ถ้าหมดอายุไปแล้ว/ยังไม่กำหนดวัน
const addDaysFromBase = (baseDateStr, offsetDays = 0) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const candidate = parseDateOnly(baseDateStr);
  const base = candidate && candidate > today ? candidate : today;
  base.setDate(base.getDate() + offsetDays);
  return formatDateOnly(base);
};

// คำนวณจำนวนวันที่เหลือก่อนหมดอายุ (ติดลบ = เลยกำหนดแล้ว)
const getDaysRemaining = (dateStr) => {
  const target = parseDateOnly(dateStr);
  if (!target) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
};

// แปลงวันที่เป็นรูปแบบไทยสั้นๆ สำหรับแสดงผลและใส่ข้อความเชิญ
const formatDateThai = (dateStr) => {
  const dt = parseDateOnly(dateStr);
  if (!dt) return dateStr ? String(dateStr).slice(0, 10) : '';
  return dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

const isAuthError = (err) => {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === '42501' ||
    msg.includes('รหัสผ่าน super admin ไม่ถูกต้อง') ||
    msg.includes('master key') ||
    msg.includes('unauthorized') ||
    msg.includes('invalid key') ||
    msg.includes('รหัสผ่านไม่ถูกต้อง') ||
    msg.includes('รหัสลับไม่ถูกต้อง')
  );
};

const copyTextToClipboard = async (text) => {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
};

// ตรวจสอบรหัสผ่านแอดมิน: ต้องยาว >= 6 ตัว และมีทั้งตัวอักษรภาษาอังกฤษ + ตัวเลข
const validateAdminPassword = (pwd) => {
  const trimmed = String(pwd || '').trim();
  const hasLetter = /[a-zA-Z]/.test(trimmed);
  const hasNumber = /[0-9]/.test(trimmed);
  if (trimmed.length < 6 || !hasLetter || !hasNumber) {
    return 'รหัสผ่านแอดมินต้องมีความยาวอย่างน้อย 6 ตัวอักษร และต้องมีทั้งตัวอักษรภาษาอังกฤษปนกับตัวเลข (เช่น shop123)';
  }
  return null;
};

const INITIAL_NEW_TENANT = () => ({
  shop_name: '',
  admin_name: '',
  admin_pin: '',
  max_branches: 1,
  plan_type: 'trial',
  expire_date: getLocalDateStr(7)
});

export default function SuperAdminDashboard({ onBack }) {
  const [masterKey, setMasterKey] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [fetchError, setFetchError] = useState('');
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [copiedShopCodeId, setCopiedShopCodeId] = useState('');

  // ค้นหา, ตัวกรอง และเปิด-ปิดฟอร์มสร้างลูกค้าใหม่
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'suspended'
  const [planFilter, setPlanFilter] = useState('all'); // 'all' | 'trial' | 'paid' | 'expiring'
  const [showCreateForm, setShowCreateForm] = useState(false);

  // ฟอร์มสร้างลูกค้าใหม่ (ค่าเริ่มต้น: ทดลองใช้ 7 วัน)
  const [newTenant, setNewTenant] = useState(INITIAL_NEW_TENANT);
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
    plan_type: 'paid',
    expire_date: '',
    subscription_status: 'active'
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // State สำหรับอัปเกรดจากทดลองใช้ -> ใช้งานจริง
  const [upgradeModalShop, setUpgradeModalShop] = useState(null);
  const [upgradePlanMode, setUpgradePlanMode] = useState('monthly'); // 'monthly' | 'yearly' | 'lifetime' | 'custom'
  const [upgradeExpireDate, setUpgradeExpireDate] = useState('');
  const [upgrading, setUpgrading] = useState(false);

  // State สำหรับสถานะกำลังลบ / สลับสถานะร้าน
  const [deletingShopId, setDeletingShopId] = useState('');
  const [togglingShopId, setTogglingShopId] = useState('');

  const latestFetchIdRef = useRef(0);
  const isAuthenticatedRef = useRef(false);
  const inviteCopyTimerRef = useRef(null);
  const codeCopyTimerRef = useRef(null);

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  useEffect(() => {
    setActiveShopId(''); // เคลียร์รหัสร้านค้างในเครื่องทุกครั้งที่เข้าหน้า Super Admin
    return () => {
      latestFetchIdRef.current += 1;
      if (inviteCopyTimerRef.current) clearTimeout(inviteCopyTimerRef.current);
      if (codeCopyTimerRef.current) clearTimeout(codeCopyTimerRef.current);
    };
  }, []);

  // รองรับปุ่ม Escape เพื่อปิด Modal เมื่อไม่ได้กำลังบันทึกข้อมูล
  useEffect(() => {
    const hasOpenModal = Boolean(upgradeModalShop || branchModalShop || editModalShop);
    if (!hasOpenModal) return;

    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (upgradeModalShop && !upgrading) setUpgradeModalShop(null);
      else if (branchModalShop && !addingBranch) setBranchModalShop(null);
      else if (editModalShop && !savingEdit) setEditModalShop(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [upgradeModalShop, upgrading, branchModalShop, addingBranch, editModalShop, savingEdit]);

  const handleExit = () => {
    latestFetchIdRef.current += 1;
    setMasterKey('');
    setTenants([]);
    setIsAuthenticated(false);
    setLoginError('');
    setFetchError('');
    setActiveShopId('');
    if (onBack) onBack();
  };

  // ดึงรายการร้านค้าทั้งหมดผ่าน RPC เท่านั้น (รวม plan_type และ admin_id)
  const fetchTenants = useCallback(async (keyToUse) => {
    const trimmedKey = String(keyToUse || '').trim();
    if (!trimmedKey) return;

    const reqId = ++latestFetchIdRef.current;
    setLoading(true);
    setLoginError('');
    setFetchError('');
    setActiveShopId('');

    try {
      const { data, error } = await supabase.rpc('super_get_tenants', {
        p_master_key: trimmedKey
      });
      if (error) throw error;
      if (reqId !== latestFetchIdRef.current) return;

      const normalizedTenants = (data || []).map((t) => ({
        ...t,
        plan_type: t.plan_type === 'trial' ? 'trial' : 'paid',
        subscription_status: t.subscription_status || 'active'
      }));

      setTenants(normalizedTenants);
      setIsAuthenticated(true);
    } catch (err) {
      if (reqId !== latestFetchIdRef.current) return;
      const errMsg = err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้';
      if (!isAuthenticatedRef.current || isAuthError(err)) {
        setIsAuthenticated(false);
        setLoginError(errMsg || 'รหัสผ่านไม่ถูกต้อง');
      } else {
        setFetchError(`รีเฟรชรายการร้านค้าไม่สำเร็จ (${errMsg}) แสดงข้อมูลล่าสุดที่มีอยู่`);
      }
    } finally {
      if (reqId === latestFetchIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const handleLogin = (e) => {
    e.preventDefault();
    if (!masterKey.trim() || loading) return;
    fetchTenants(masterKey);
  };

  const handleSwitchNewTenantPlan = (type) => {
    setNewTenant((prev) => ({
      ...prev,
      plan_type: type,
      expire_date: type === 'trial' ? getLocalDateStr(7) : ''
    }));
  };

  // สร้างร้านใหม่ + แอดมิน + plan_type ใน RPC เดียว
  const handleCreateTenant = async (e) => {
    e.preventDefault();
    if (creating) return;

    const shopName = newTenant.shop_name.trim();
    const adminName = newTenant.admin_name.trim();
    const adminPin = newTenant.admin_pin.trim();

    if (!shopName || !adminName) {
      alert('กรุณากรอกชื่อร้านและชื่อเจ้าของร้านให้ครบถ้วน');
      return;
    }

    const pwdError = validateAdminPassword(adminPin);
    if (pwdError) {
      alert(pwdError);
      return;
    }

    setCreating(true);
    setActiveShopId('');
    try {
      const { data, error } = await supabase.rpc('super_create_tenant', {
        p_master_key: masterKey.trim(),
        p_shop_name: shopName,
        p_admin_name: adminName,
        p_admin_pin: adminPin,
        p_max_branches: parseInt(newTenant.max_branches, 10) || 1,
        p_expire_date: normalizeDateInput(newTenant.expire_date) || null,
        p_plan_type: newTenant.plan_type
      });
      if (error) throw error;

      const createdShopName = data?.shop_name || shopName;
      const planLabel = newTenant.plan_type === 'trial' ? 'ทดลองใช้' : 'ใช้งานจริง';

      alert(`เปิดร้าน "${createdShopName}" (${planLabel}) เรียบร้อยแล้ว!`);
      setNewTenant(INITIAL_NEW_TENANT());
      setShowCreateForm(false);
      fetchTenants(masterKey);
    } catch (err) {
      alert('เกิดข้อผิดพลาด: ' + (err?.message || 'ไม่สามารถสร้างร้านได้'));
    } finally {
      setCreating(false);
    }
  };

  // เปิดหน้าต่างเพิ่มสาขาให้ลูกค้าเดิม
  const openAddBranchModal = (shop) => {
    setBranchModalShop(shop);
    setNewBranchName(`${shop.shop_name} สาขา 2`);
  };

  // เพิ่มสาขาใหม่ผ่าน RPC (ผูก owner_id + อัปเดตโควต้าใน Transaction เดียว)
  const handleAddBranch = async (e) => {
    e.preventDefault();
    if (!branchModalShop || addingBranch) return;

    const branchName = newBranchName.trim();
    if (!branchName) {
      alert('กรุณากรอกชื่อสาขาใหม่');
      return;
    }

    setAddingBranch(true);
    setActiveShopId('');
    try {
      const { error } = await supabase.rpc('super_add_branch', {
        p_master_key: masterKey.trim(),
        p_parent_shop_id: branchModalShop.shop_id,
        p_branch_name: branchName
      });
      if (error) throw error;

      alert(
        `เพิ่มสาขา "${branchName}" เรียบร้อยแล้ว!\nเจ้าของร้านสามารถล็อกอินด้วยรหัสผ่านเดิมเพื่อเลือกสาขาได้ทันที`
      );
      setBranchModalShop(null);
      setNewBranchName('');
      fetchTenants(masterKey);
    } catch (err) {
      alert('เพิ่มสาขาไม่สำเร็จ: ' + (err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'));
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
      plan_type: shop.plan_type === 'trial' ? 'trial' : 'paid',
      expire_date: normalizeDateInput(shop.expire_date),
      subscription_status: shop.subscription_status || 'active'
    });
  };

  // บันทึกการแก้ไขร้าน/สาขา + แอดมินแบบระบุตัว (p_admin_id) ผ่าน RPC เดียว
  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editModalShop || savingEdit) return;

    const shopName = editForm.shop_name.trim();
    if (!shopName) {
      alert('กรุณากรอกชื่อร้าน / ชื่อสาขา');
      return;
    }

    const isEditingAdmin = Boolean(editModalShop.admin_id);
    const adminName = editForm.admin_name.trim();
    const adminPin = editForm.admin_pin.trim();

    if (isEditingAdmin) {
      if (!adminName) {
        alert('กรุณากรอกชื่อแอดมิน');
        return;
      }
      const pwdError = validateAdminPassword(adminPin);
      if (pwdError) {
        alert(pwdError);
        return;
      }
    }

    setSavingEdit(true);
    setActiveShopId('');
    try {
      const { error } = await supabase.rpc('super_update_shop', {
        p_master_key: masterKey.trim(),
        p_shop_id: editModalShop.shop_id,
        p_shop_name: shopName,
        p_subscription_status: editForm.subscription_status,
        p_expire_date: normalizeDateInput(editForm.expire_date) || null,
        p_plan_type: editForm.plan_type,
        p_admin_id: isEditingAdmin ? editModalShop.admin_id : null,
        p_admin_name: isEditingAdmin ? adminName : null,
        p_admin_pin: isEditingAdmin ? adminPin : null
      });
      if (error) throw error;

      alert('บันทึกการแก้ไขเรียบร้อยแล้ว!');
      setEditModalShop(null);
      fetchTenants(masterKey);
    } catch (err) {
      alert('แก้ไขข้อมูลไม่สำเร็จ: ' + (err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'));
    } finally {
      setSavingEdit(false);
    }
  };

  // เปิดหน้าต่างอัปเกรดจากทดลองใช้ -> ใช้งานจริง (บวกต่อจากวันหมดอายุเดิมหากยังไม่หมด)
  const openUpgradeModal = (shop) => {
    setUpgradeModalShop(shop);
    setUpgradePlanMode('monthly');
    setUpgradeExpireDate(addDaysFromBase(shop.expire_date, 30));
  };

  const handleSelectUpgradeMode = (mode) => {
    setUpgradePlanMode(mode);
    const baseDate = upgradeModalShop?.expire_date;
    if (mode === 'monthly') setUpgradeExpireDate(addDaysFromBase(baseDate, 30));
    else if (mode === 'yearly') setUpgradeExpireDate(addDaysFromBase(baseDate, 365));
    else if (mode === 'lifetime') setUpgradeExpireDate('');
  };

  // อัปเกรดเป็นใช้งานจริงผ่าน RPC
  const handleConfirmUpgrade = async (e) => {
    e.preventDefault();
    if (!upgradeModalShop || upgrading) return;

    setUpgrading(true);
    setActiveShopId('');
    try {
      const nextExpire =
        upgradePlanMode === 'lifetime' ? null : normalizeDateInput(upgradeExpireDate) || null;
      const { error } = await supabase.rpc('super_upgrade_shop', {
        p_master_key: masterKey.trim(),
        p_shop_id: upgradeModalShop.shop_id,
        p_expire_date: nextExpire
      });
      if (error) throw error;

      alert(`อัปเกรดร้าน "${upgradeModalShop.shop_name}" เป็นบัญชีใช้งานจริงเรียบร้อยแล้ว!`);
      setUpgradeModalShop(null);
      fetchTenants(masterKey);
    } catch (err) {
      alert('อัปเกรดไม่สำเร็จ: ' + (err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'));
    } finally {
      setUpgrading(false);
    }
  };

  // ลบร้านค้าหรือสาขาผ่าน RPC (กันลบร้านหลักที่มีสาขาย่อย + Cascade ทั้ง 9 ตารางลูก)
  const handleDeleteShop = async (shop) => {
    if (deletingShopId || togglingShopId) return;

    const isSubBranch = !shop.admin_id;
    const warningMsg = isSubBranch
      ? `ยืนยันการลบสาขา "${shop.shop_name}" ?\n(ข้อมูลพนักงาน ตารางกะ และประวัติลงเวลาของสาขานี้จะถูกลบทั้งหมด แต่ร้านหลักยังอยู่ปกติ)`
      : `ยืนยันการลบร้าน "${shop.shop_name}" ?\nข้อมูลแอดมิน พนักงาน ตารางกะ สลิปเงินเดือน และประวัติลงเวลาทั้งหมดของร้านนี้จะถูกลบถาวร ไม่สามารถกู้คืนได้!\n(หากร้านนี้มีสาขาย่อยผูกอยู่ กรุณาลบสาขาย่อยออกก่อน)`;

    if (!window.confirm(warningMsg)) return;

    setDeletingShopId(shop.shop_id);
    setActiveShopId('');
    try {
      const { error } = await supabase.rpc('super_delete_shop', {
        p_master_key: masterKey.trim(),
        p_shop_id: shop.shop_id
      });
      if (error) throw error;

      alert(`ลบ "${shop.shop_name}" เรียบร้อยแล้ว`);
      fetchTenants(masterKey);
    } catch (err) {
      alert('ลบไม่สำเร็จ: ' + (err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'));
    } finally {
      setDeletingShopId('');
    }
  };

  const handleToggleStatus = async (shop) => {
    if (togglingShopId || deletingShopId) return;

    const nextStatus = shop.subscription_status === 'active' ? 'suspended' : 'active';
    const confirmMsg =
      nextStatus === 'suspended'
        ? `ยืนยัน "ระงับการใช้งาน" ร้าน ${shop.shop_name} (ลูกค้าค้างจ่าย)?`
        : `ยืนยัน "เปิดใช้งาน" ร้าน ${shop.shop_name}?`;

    if (!window.confirm(confirmMsg)) return;

    setTogglingShopId(shop.shop_id);
    setActiveShopId('');
    try {
      const { error } = await supabase.rpc('super_update_tenant_status', {
        p_master_key: masterKey.trim(),
        p_shop_id: shop.shop_id,
        p_status: nextStatus,
        p_expire_date: normalizeDateInput(shop.expire_date) || null
      });
      if (error) throw error;
      fetchTenants(masterKey);
    } catch (err) {
      alert('อัปเดตสถานะไม่สำเร็จ: ' + (err?.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูลได้'));
    } finally {
      setTogglingShopId('');
    }
  };

  const handleCopyInvite = async (shop) => {
    const isTrial = shop.plan_type === 'trial';
    const headerText = isTrial
      ? `เปิดสิทธิ์ทดลองใช้งานระบบ TimeTrack ให้เรียบร้อยครับ 🎉\nร้าน: ${shop.shop_name}\nประเภทบัญชี: ทดลองใช้${shop.expire_date ? ` (หมดอายุ ${formatDateThai(shop.expire_date)})` : ''}`
      : `เปิดระบบให้เรียบร้อยครับ นี่คือข้อมูลสำหรับเข้าใช้งานระบบ TimeTrack 🎉\nร้าน: ${shop.shop_name}`;

    const text = `${headerText}\n\n🔗 ลิงก์เข้าใช้งานระบบ (ใช้ลิงก์เดียวกันทั้งเจ้าของร้านและพนักงาน):\n${window.location.origin}\n(แนะนำให้เปิดลิงก์ใน Safari หรือ Chrome แล้วกด "เพิ่มไปยังหน้าจอโฮม" เพื่อเก็บเป็นไอคอนแอปครับ)\n\n👨‍💼 สำหรับเจ้าของร้าน:\nเข้าลิงก์ด้านบน -> กดปุ่ม "เจ้าของร้าน" มุมขวาบน แล้วกรอกข้อมูลนี้:\n• ชื่อผู้ใช้งาน: ${shop.admin_name || '-'}\n• รหัสผ่าน: ${shop.admin_pin || '-'}\n\n👷‍♂️ สำหรับพนักงาน (ส่งลิงก์ด้านบนพร้อมรหัสร้านนี้ให้พนักงานสมัคร):\nเข้าลิงก์ด้านบน -> กดปุ่ม "ลงทะเบียนที่นี่" แล้วนำรหัสร้านด้านล่างไปวาง:\n${shop.shop_id}`;

    const ok = await copyTextToClipboard(text);
    if (ok) {
      if (inviteCopyTimerRef.current) clearTimeout(inviteCopyTimerRef.current);
      setCopiedId(shop.shop_id);
      inviteCopyTimerRef.current = setTimeout(() => setCopiedId(''), 2000);
    } else {
      alert('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาคัดลอกข้อความด้วยตนเอง');
    }
  };

  const handleCopyShopCode = async (shopId) => {
    const ok = await copyTextToClipboard(shopId);
    if (ok) {
      if (codeCopyTimerRef.current) clearTimeout(codeCopyTimerRef.current);
      setCopiedShopCodeId(shopId);
      codeCopyTimerRef.current = setTimeout(() => setCopiedShopCodeId(''), 2000);
    } else {
      alert(`ไม่สามารถคัดลอกอัตโนมัติได้ รหัสร้านคือ: ${shopId}`);
    }
  };

  // คำนวณสถิติรวม
  const activeCount = tenants.filter((t) => t.subscription_status === 'active').length;
  const suspendedCount = tenants.filter((t) => t.subscription_status !== 'active').length;
  const trialCount = tenants.filter((t) => t.plan_type === 'trial').length;
  const paidCount = tenants.filter((t) => t.plan_type !== 'trial').length;
  const expiringSoonCount = tenants.filter((t) => {
    const days = getDaysRemaining(t.expire_date);
    return days !== null && days <= 3;
  }).length;
  const totalEmployees = tenants.reduce((sum, t) => sum + (Number(t.employee_count) || 0), 0);

  // กรองรายชื่อร้านค้าตามคำค้นหา สถานะ และประเภทบัญชี
  const filteredTenants = tenants.filter((shop) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' && shop.subscription_status === 'active') ||
      (statusFilter === 'suspended' && shop.subscription_status !== 'active');

    const daysLeft = getDaysRemaining(shop.expire_date);
    const matchesPlan =
      planFilter === 'all' ||
      (planFilter === 'trial' && shop.plan_type === 'trial') ||
      (planFilter === 'paid' && shop.plan_type !== 'trial') ||
      (planFilter === 'expiring' && daysLeft !== null && daysLeft <= 3);

    const q = searchTerm.trim().toLowerCase();
    if (!q) return matchesStatus && matchesPlan;

    const matchName = (shop.shop_name || '').toLowerCase().includes(q);
    const matchAdmin = (shop.admin_name || '').toLowerCase().includes(q);
    const matchId = (shop.shop_id || '').toLowerCase().includes(q);
    return matchesStatus && matchesPlan && (matchName || matchAdmin || matchId);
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
                onChange={(e) => {
                  setMasterKey(e.target.value);
                  if (loginError) setLoginError('');
                }}
                placeholder="กรอก Master Key"
                className="w-full pl-10 pr-4 py-3 bg-slate-900 border border-slate-700 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500 box-border"
                required
              />
            </div>

            {loginError && (
              <div className="p-2.5 bg-red-500/15 border border-red-500/40 rounded-xl text-xs text-red-200 flex items-start space-x-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-red-300" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed font-bold rounded-xl text-sm transition cursor-pointer"
            >
              {loading ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบจัดการ'}
            </button>
          </form>
          <button
            type="button"
            onClick={handleExit}
            className="w-full text-xs text-slate-400 hover:text-white transition cursor-pointer"
          >
            ← กลับหน้าหลัก
          </button>
        </div>
      </div>
    );
  }

  const upgradeDaysLeft = upgradeModalShop ? getDaysRemaining(upgradeModalShop.expire_date) : null;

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
              <p className="text-xs text-slate-400 truncate">เปิดร้านใหม่ & ควบคุมสิทธิ์ทดลองใช้ / ใช้งานจริง</p>
            </div>
          </div>
          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => fetchTenants(masterKey)}
              className="p-2.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed rounded-xl text-slate-300 cursor-pointer transition"
              title="รีเฟรชข้อมูล"
              aria-label="รีเฟรชข้อมูล"
            >
              <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={handleExit}
              className="px-3 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded-xl text-xs font-bold flex items-center space-x-1 cursor-pointer transition"
            >
              <LogOut size={15} />
              <span>ออก</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-4xl lg:max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        {/* แจ้งเตือนเมื่อรีเฟรชไม่สำเร็จ */}
        {fetchError && (
          <div className="bg-red-50 border border-red-200 text-red-900 rounded-2xl p-3.5 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-start space-x-2">
              <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" />
              <p className="font-semibold leading-snug">{fetchError}</p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => fetchTenants(masterKey)}
              className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white font-bold rounded-xl text-xs shrink-0 transition cursor-pointer"
            >
              ลองโหลดใหม่
            </button>
          </div>
        )}

        {/* แถบสรุปภาพรวม 6 ช่อง */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
          <div className="bg-white p-3.5 rounded-2xl border border-gray-100 shadow-xs">
            <p className="text-[11px] text-gray-400 font-medium">ร้าน / สาขาทั้งหมด</p>
            <p className="text-xl sm:text-2xl font-black text-gray-800 font-mono mt-0.5">{tenants.length}</p>
          </div>
          <div className="bg-white p-3.5 rounded-2xl border border-violet-200 shadow-xs">
            <p className="text-[11px] text-violet-700 font-medium flex items-center space-x-1">
              <Sparkles size={12} />
              <span>ทดลองใช้</span>
            </p>
            <p className="text-xl sm:text-2xl font-black text-violet-700 font-mono mt-0.5">{trialCount}</p>
          </div>
          <div className="bg-white p-3.5 rounded-2xl border border-emerald-200 shadow-xs">
            <p className="text-[11px] text-emerald-700 font-medium flex items-center space-x-1">
              <Crown size={12} />
              <span>ใช้งานจริง</span>
            </p>
            <p className="text-xl sm:text-2xl font-black text-[#15803d] font-mono mt-0.5">{paidCount}</p>
          </div>
          <div className="bg-white p-3.5 rounded-2xl border border-emerald-100 shadow-xs">
            <p className="text-[11px] text-emerald-600 font-medium">ใช้งานปกติ</p>
            <p className="text-xl sm:text-2xl font-black text-emerald-700 font-mono mt-0.5">{activeCount}</p>
          </div>
          <div className="bg-white p-3.5 rounded-2xl border border-red-100 shadow-xs">
            <p className="text-[11px] text-red-600 font-medium">ระงับการใช้งาน</p>
            <p className="text-xl sm:text-2xl font-black text-red-600 font-mono mt-0.5">{suspendedCount}</p>
          </div>
          <div className="bg-white p-3.5 rounded-2xl border border-blue-100 shadow-xs">
            <p className="text-[11px] text-blue-700 font-medium">พนักงานรวมทุกร้าน</p>
            <p className="text-xl sm:text-2xl font-black text-blue-700 font-mono mt-0.5">{totalEmployees}</p>
          </div>
        </div>

        {/* ปุ่มเปิด-ปิดฟอร์มสร้างลูกค้าใหม่ */}
        <div className="bg-white rounded-3xl shadow-xs border border-gray-100 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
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
                  เลือกเปิดเป็นบัญชี "ทดลองใช้" หรือ "ใช้งานจริง" ได้ทันที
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
              className="p-4 sm:p-6 pt-3 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs sm:text-sm"
            >
              {/* เลือกประเภทบัญชี: ทดลองใช้ vs ใช้งานจริง */}
              <div className="sm:col-span-2">
                <label className="font-bold text-gray-700 block mb-1.5">ประเภทบัญชีลูกค้า *</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSwitchNewTenantPlan('trial')}
                    className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer flex items-center space-x-2.5 ${
                      newTenant.plan_type === 'trial'
                        ? 'border-violet-500 bg-violet-50 text-violet-900'
                        : 'border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        newTenant.plan_type === 'trial' ? 'bg-violet-200 text-violet-800' : 'bg-gray-200 text-gray-500'
                      }`}
                    >
                      <Sparkles size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="font-extrabold text-xs sm:text-sm">ทดลองใช้</p>
                      <p className="text-[11px] opacity-80 truncate">ตั้งค่าเริ่มต้น 7 วัน</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSwitchNewTenantPlan('paid')}
                    className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer flex items-center space-x-2.5 ${
                      newTenant.plan_type === 'paid'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                        : 'border-gray-200 bg-gray-50 text-gray-500 hover:bg-gray-100'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        newTenant.plan_type === 'paid' ? 'bg-emerald-200 text-[#15803d]' : 'bg-gray-200 text-gray-500'
                      }`}
                    >
                      <Crown size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="font-extrabold text-xs sm:text-sm">ใช้งานจริง</p>
                      <p className="text-[11px] opacity-80 truncate">ลูกค้าชำระเงินแล้ว</p>
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">ชื่อร้านลูกค้า *</label>
                <input
                  type="text"
                  placeholder="เช่น ร้านคาเฟ่สุขใจ"
                  value={newTenant.shop_name}
                  onChange={(e) => setNewTenant((prev) => ({ ...prev, shop_name: e.target.value }))}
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
                  onChange={(e) => setNewTenant((prev) => ({ ...prev, admin_name: e.target.value }))}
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
                  onChange={(e) => setNewTenant((prev) => ({ ...prev, admin_pin: e.target.value }))}
                  className="w-full p-3 border rounded-xl bg-gray-50 font-mono font-bold focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                  required
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="font-bold text-gray-700">
                    {newTenant.plan_type === 'trial' ? 'วันหมดอายุทดลองใช้' : 'วันหมดอายุรอบบิล (เว้นว่างได้)'}
                  </label>
                  <div className="flex items-center space-x-1">
                    {newTenant.plan_type === 'trial' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setNewTenant((prev) => ({ ...prev, expire_date: getLocalDateStr(7) }))}
                          className="text-[10px] px-2 py-0.5 bg-violet-100 hover:bg-violet-200 text-violet-800 rounded-md font-bold cursor-pointer"
                        >
                          +7 วัน
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewTenant((prev) => ({ ...prev, expire_date: getLocalDateStr(14) }))}
                          className="text-[10px] px-2 py-0.5 bg-violet-100 hover:bg-violet-200 text-violet-800 rounded-md font-bold cursor-pointer"
                        >
                          +14 วัน
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewTenant((prev) => ({ ...prev, expire_date: getLocalDateStr(30) }))}
                          className="text-[10px] px-2 py-0.5 bg-violet-100 hover:bg-violet-200 text-violet-800 rounded-md font-bold cursor-pointer"
                        >
                          +30 วัน
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setNewTenant((prev) => ({ ...prev, expire_date: getLocalDateStr(30) }))}
                          className="text-[10px] px-2 py-0.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-md font-bold cursor-pointer"
                        >
                          +30 วัน
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewTenant((prev) => ({ ...prev, expire_date: getLocalDateStr(365) }))}
                          className="text-[10px] px-2 py-0.5 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-md font-bold cursor-pointer"
                        >
                          +1 ปี
                        </button>
                        {newTenant.expire_date && (
                          <button
                            type="button"
                            onClick={() => setNewTenant((prev) => ({ ...prev, expire_date: '' }))}
                            className="text-[10px] px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-md font-bold cursor-pointer"
                          >
                            ไม่กำหนด
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <input
                  type="date"
                  value={newTenant.expire_date}
                  onChange={(e) => setNewTenant((prev) => ({ ...prev, expire_date: e.target.value }))}
                  className="w-full min-w-0 max-w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border appearance-none"
                />
              </div>

              <div className="sm:col-span-2 pt-1 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setShowCreateForm(false)}
                  className="w-full sm:w-auto px-5 py-3 bg-gray-100 hover:bg-gray-200 disabled:opacity-60 text-gray-700 font-bold rounded-2xl transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className={`flex-1 py-3 text-white font-bold rounded-2xl shadow-md transition cursor-pointer disabled:bg-gray-400 disabled:cursor-not-allowed ${
                    newTenant.plan_type === 'trial'
                      ? 'bg-violet-700 hover:bg-violet-800'
                      : 'bg-[#15803d] hover:bg-emerald-800'
                  }`}
                >
                  {creating
                    ? 'กำลังสร้างร้านและบัญชี...'
                    : newTenant.plan_type === 'trial'
                    ? '+ ยืนยันเปิดร้าน (ทดลองใช้)'
                    : '+ ยืนยันเปิดร้าน (ใช้งานจริง)'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* แถบค้นหา & ตัวกรองสถานะ + ประเภทบัญชี */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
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
                  aria-label="ล้างคำค้นหา"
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

          {/* ตัวกรองประเภทลูกค้า: ทั้งหมด / ทดลองใช้ / ใช้งานจริง / ใกล้หมดอายุ */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-100">
            <span className="text-[11px] font-bold text-gray-400 mr-1">ประเภท:</span>
            <button
              type="button"
              onClick={() => setPlanFilter('all')}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer border ${
                planFilter === 'all'
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'
              }`}
            >
              ทุกประเภท ({tenants.length})
            </button>
            <button
              type="button"
              onClick={() => setPlanFilter('trial')}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer border flex items-center space-x-1 ${
                planFilter === 'trial'
                  ? 'bg-violet-600 text-white border-violet-600'
                  : 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100'
              }`}
            >
              <Sparkles size={11} />
              <span>ทดลองใช้ ({trialCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setPlanFilter('paid')}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer border flex items-center space-x-1 ${
                planFilter === 'paid'
                  ? 'bg-[#15803d] text-white border-[#15803d]'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <Crown size={11} />
              <span>ใช้งานจริง ({paidCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setPlanFilter('expiring')}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer border flex items-center space-x-1 ${
                planFilter === 'expiring'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              <AlertCircle size={11} />
              <span>ใกล้หมด/หมดอายุ ({expiringSoonCount})</span>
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
                const isTrial = shop.plan_type === 'trial';
                const isSubBranch = !shop.admin_id;
                const isDeletingThis = deletingShopId === shop.shop_id;
                const isTogglingThis = togglingShopId === shop.shop_id;
                const isRowBusy = Boolean(deletingShopId || togglingShopId);
                const daysLeft = getDaysRemaining(shop.expire_date);
                const isExpired = daysLeft !== null && daysLeft < 0;
                const isDueToday = daysLeft === 0;
                const isExpiringSoon = daysLeft !== null && daysLeft > 0 && daysLeft <= 3;

                return (
                  <div
                    key={shop.shop_id}
                    className={`bg-white p-4 sm:p-5 rounded-3xl border shadow-xs flex flex-col justify-between gap-3.5 transition ${
                      !isActive
                        ? 'border-red-200 bg-red-50/30'
                        : isTrial
                        ? 'border-violet-200 hover:border-violet-300'
                        : 'border-gray-100 hover:border-emerald-200'
                    }`}
                  >
                    <div className="space-y-2">
                      {/* ชื่อร้าน & ป้ายประเภท / สถานะ */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center space-x-2 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              !isActive
                                ? 'bg-red-100 text-red-600'
                                : isTrial
                                ? 'bg-violet-100 text-violet-700'
                                : 'bg-emerald-50 text-[#15803d]'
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

                        <div className="flex flex-wrap items-center justify-end gap-1 shrink-0 max-w-[55%]">
                          {isTrial ? (
                            <span className="text-[10px] px-2.5 py-0.5 rounded-full font-bold bg-violet-100 text-violet-800 border border-violet-200 inline-flex items-center space-x-1">
                              <Sparkles size={10} />
                              <span>ทดลองใช้</span>
                            </span>
                          ) : (
                            <span className="text-[10px] px-2.5 py-0.5 rounded-full font-bold bg-[#15803d] text-white inline-flex items-center space-x-1">
                              <Crown size={10} />
                              <span>ใช้งานจริง</span>
                            </span>
                          )}

                          <span
                            className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold border ${
                              isActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-red-100 text-red-700 border-red-200'
                            }`}
                          >
                            {isActive ? 'ใช้งานปกติ' : 'ระงับ'}
                          </span>

                          {isSubBranch && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              สาขาย่อย
                            </span>
                          )}
                        </div>
                      </div>

                      {/* ข้อมูลแอดมิน & สถิติร้าน */}
                      <div className="bg-gray-50/90 p-3 rounded-2xl border border-gray-100 text-xs text-gray-600 space-y-1.5">
                        {!isSubBranch ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              แอดมิน: <strong className="text-gray-800">{shop.admin_name || '-'}</strong>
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
                            <span>พนักงาน {Number(shop.employee_count) || 0} คน</span>
                          </span>
                          {shop.expire_date ? (
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <span className="flex items-center space-x-1 text-gray-700 font-bold">
                                <Calendar size={12} className="text-gray-400" />
                                <span>{formatDateThai(shop.expire_date)}</span>
                              </span>
                              {daysLeft === null ? null : isExpired ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700">
                                  หมดอายุแล้ว {Math.abs(daysLeft)} วัน
                                </span>
                              ) : isDueToday ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-600 text-white animate-pulse">
                                  หมดอายุวันนี้
                                </span>
                              ) : isExpiringSoon ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                  เหลือ {daysLeft} วัน
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-200/70 text-gray-600">
                                  เหลือ {daysLeft} วัน
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-400">ไม่กำหนดวันหมดอายุ</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* ปุ่มอัปเกรด (แสดงเฉพาะร้านทดลองใช้) + ปุ่มคัดลอกข้อมูล */}
                    <div className="space-y-2 pt-1">
                      {isTrial && (
                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => openUpgradeModal(shop)}
                          className="w-full py-2.5 px-3 bg-[#15803d] hover:bg-emerald-800 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 shadow-sm transition cursor-pointer"
                        >
                          <Crown size={14} />
                          <span>อัปเกรดเป็นใช้งานจริง</span>
                          <ArrowUpRight size={14} />
                        </button>
                      )}

                      <button
                        type="button"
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
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => openAddBranchModal(shop)}
                          className="py-2 px-1.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed text-emerald-700 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate"
                        >
                          <Plus size={13} className="shrink-0" />
                          <span>เพิ่มสาขา</span>
                        </button>

                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => openEditModal(shop)}
                          className="py-2 px-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed text-amber-800 border border-amber-200 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate"
                        >
                          <Pencil size={12} className="shrink-0" />
                          <span>แก้ไข</span>
                        </button>

                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => handleToggleStatus(shop)}
                          className={`py-2 px-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate disabled:opacity-60 disabled:cursor-not-allowed ${
                            isActive
                              ? 'bg-orange-100 hover:bg-orange-200 text-orange-800'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {isActive ? <Lock size={12} className="shrink-0" /> : <Unlock size={12} className="shrink-0" />}
                          <span>{isTogglingThis ? 'รอ...' : isActive ? 'ระงับ' : 'ปลดล็อก'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => handleDeleteShop(shop)}
                          className="py-2 px-1.5 bg-red-50 hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed text-red-600 border border-red-200 rounded-xl text-[11px] font-bold flex items-center justify-center space-x-1 transition cursor-pointer truncate"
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

      {/* Modal อัปเกรดจากทดลองใช้ -> ใช้งานจริง */}
      {upgradeModalShop && (
        <div
          onClick={() => !upgrading && setUpgradeModalShop(null)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-gray-800 text-base flex items-center space-x-2">
                <Crown size={18} className="text-[#15803d] shrink-0" />
                <span>อัปเกรดเป็นใช้งานจริง</span>
              </h3>
              <button
                type="button"
                disabled={upgrading}
                onClick={() => setUpgradeModalShop(null)}
                aria-label="ปิดหน้าต่าง"
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-xs text-emerald-900 space-y-0.5">
              <p>ร้านค้า: <strong>{upgradeModalShop.shop_name}</strong></p>
              <p className="text-emerald-700">ระบบจะเปลี่ยนประเภทเป็น "ใช้งานจริง" และเปิดสถานะใช้งานปกติให้อัตโนมัติ</p>
            </div>

            <form onSubmit={handleConfirmUpgrade} className="space-y-4 text-xs sm:text-sm">
              <div>
                <label className="font-bold text-gray-700 block mb-1.5">เลือกรอบบิลใหม่</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectUpgradeMode('monthly')}
                    className={`py-2.5 px-2 rounded-xl border font-bold text-xs cursor-pointer transition ${
                      upgradePlanMode === 'monthly'
                        ? 'bg-[#15803d] text-white border-[#15803d]'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    รายเดือน (+30 วัน)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectUpgradeMode('yearly')}
                    className={`py-2.5 px-2 rounded-xl border font-bold text-xs cursor-pointer transition ${
                      upgradePlanMode === 'yearly'
                        ? 'bg-[#15803d] text-white border-[#15803d]'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    รายปี (+1 ปี)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectUpgradeMode('lifetime')}
                    className={`py-2.5 px-2 rounded-xl border font-bold text-xs cursor-pointer transition ${
                      upgradePlanMode === 'lifetime'
                        ? 'bg-[#15803d] text-white border-[#15803d]'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    ไม่กำหนดวัน
                  </button>
                </div>
              </div>

              {upgradePlanMode !== 'lifetime' && (
                <div>
                  <label className="font-bold text-gray-700 block mb-1">วันหมดอายุรอบบิลใหม่ (ปรับเองได้)</label>
                  {upgradeDaysLeft !== null && upgradeDaysLeft > 0 && (
                    <p className="text-[11px] text-emerald-700 mb-1.5">
                      บวกแถมต่อจากวันหมดอายุเดิม ({formatDateThai(upgradeModalShop.expire_date)} • เหลือ {upgradeDaysLeft} วัน)
                    </p>
                  )}
                  <input
                    type="date"
                    value={upgradeExpireDate}
                    onChange={(e) => {
                      setUpgradePlanMode('custom');
                      setUpgradeExpireDate(e.target.value);
                    }}
                    className="w-full min-w-0 max-w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border appearance-none font-semibold"
                    required
                  />
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={upgrading}
                  onClick={() => setUpgradeModalShop(null)}
                  className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 disabled:opacity-60 text-gray-700 font-bold rounded-2xl transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={upgrading}
                  className="flex-1 py-3 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 disabled:cursor-not-allowed text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
                >
                  {upgrading ? 'กำลังอัปเกรด...' : 'ยืนยันอัปเกรด'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal เพิ่มสาขาใหม่ให้ลูกค้าเดิม */}
      {branchModalShop && (
        <div
          onClick={() => !addingBranch && setBranchModalShop(null)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-gray-800 text-base flex items-center space-x-2">
                <Store size={18} className="text-emerald-600 shrink-0" />
                <span>เพิ่มสาขาใหม่ให้ลูกค้า</span>
              </h3>
              <button
                type="button"
                disabled={addingBranch}
                onClick={() => setBranchModalShop(null)}
                aria-label="ปิดหน้าต่าง"
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-xs text-emerald-800 space-y-1">
              <p>ร้านต้นทาง: <strong>{branchModalShop.shop_name}</strong></p>
              <p>
                ประเภทบัญชีที่ผูกให้:{' '}
                <strong>{branchModalShop.plan_type === 'trial' ? 'ทดลองใช้' : 'ใช้งานจริง'}</strong>
              </p>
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
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 disabled:cursor-not-allowed text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
              >
                {addingBranch ? 'กำลังสร้างสาขา...' : 'ยืนยันเปิดสาขาใหม่'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal แก้ไขข้อมูลร้านค้า/สาขา */}
      {editModalShop && (
        <div
          onClick={() => !savingEdit && setEditModalShop(null)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-gray-800 text-base flex items-center space-x-2">
                <Pencil size={17} className="text-amber-600 shrink-0" />
                <span>แก้ไขข้อมูลร้านค้า / สาขา</span>
              </h3>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditModalShop(null)}
                aria-label="ปิดหน้าต่าง"
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 rounded-full flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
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
                  onChange={(e) => setEditForm((prev) => ({ ...prev, shop_name: e.target.value }))}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-semibold box-border"
                  required
                />
              </div>

              {editModalShop.admin_id && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">ชื่อแอดมิน *</label>
                    <input
                      type="text"
                      value={editForm.admin_name}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, admin_name: e.target.value }))}
                      className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">รหัสผ่าน (6 ตัวขึ้นไป) *</label>
                    <input
                      type="text"
                      value={editForm.admin_pin}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, admin_pin: e.target.value }))}
                      className="w-full p-3 border rounded-xl bg-gray-50 font-mono font-bold focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="font-bold text-gray-700 block mb-1">ประเภทบัญชี</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditForm((prev) => ({ ...prev, plan_type: 'trial' }))}
                    className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center space-x-1.5 cursor-pointer transition ${
                      editForm.plan_type === 'trial'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    <Sparkles size={13} />
                    <span>ทดลองใช้</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditForm((prev) => ({ ...prev, plan_type: 'paid' }))}
                    className={`py-2.5 px-3 rounded-xl border font-bold text-xs flex items-center justify-center space-x-1.5 cursor-pointer transition ${
                      editForm.plan_type === 'paid'
                        ? 'bg-[#15803d] text-white border-[#15803d]'
                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                    }`}
                  >
                    <Crown size={13} />
                    <span>ใช้งานจริง</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="font-bold text-gray-700">วันหมดอายุรอบบิล</label>
                  <div className="flex items-center space-x-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditForm((prev) => ({ ...prev, expire_date: addDaysFromBase(prev.expire_date, 7) }))
                      }
                      className="text-[10px] px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md font-bold cursor-pointer"
                    >
                      +7 วัน
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditForm((prev) => ({ ...prev, expire_date: addDaysFromBase(prev.expire_date, 30) }))
                      }
                      className="text-[10px] px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md font-bold cursor-pointer"
                    >
                      +30 วัน
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditForm((prev) => ({ ...prev, expire_date: addDaysFromBase(prev.expire_date, 365) }))
                      }
                      className="text-[10px] px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md font-bold cursor-pointer"
                    >
                      +1 ปี
                    </button>
                    {editForm.expire_date && (
                      <button
                        type="button"
                        onClick={() => setEditForm((prev) => ({ ...prev, expire_date: '' }))}
                        className="text-[11px] text-red-500 hover:underline cursor-pointer ml-1"
                      >
                        ล้าง
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="date"
                  value={editForm.expire_date}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, expire_date: e.target.value }))}
                  className="w-full min-w-0 max-w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border appearance-none"
                />
              </div>

              <div>
                <label className="font-bold text-gray-700 block mb-1">สถานะการใช้งาน</label>
                <select
                  value={editForm.subscription_status}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, subscription_status: e.target.value }))}
                  className="w-full p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-semibold box-border"
                >
                  <option value="active">ใช้งานปกติ (Active)</option>
                  <option value="suspended">ระงับการใช้งาน (Suspended)</option>
                </select>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditModalShop(null)}
                  className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 disabled:opacity-60 text-gray-700 font-bold rounded-2xl transition cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 py-3 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 disabled:cursor-not-allowed text-white font-bold rounded-2xl shadow-md transition cursor-pointer"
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