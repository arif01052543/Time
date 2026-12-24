import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import {
  ArrowLeft, UserPlus, Briefcase, Clock,
  Edit3, Trash2, X, Save, CreditCard,
  UserCheck, UserX, Image, Link2, Check,
  Home, Users, Calculator, Settings, CalendarClock,
  Ban, RotateCcw, ShieldAlert, CheckCircle2, AlertTriangle
} from 'lucide-react';

// แคชข้อมูลรายชื่อพนักงานชั่วคราวตามรหัสร้าน เพื่อให้สลับแท็บกลับมาแสดงผลทันที
const employeesCache = {};

const THAI_WEEKDAYS = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];

// users.off_day เก็บแบบไม่มีคำว่า "วัน" นำหน้า (เช่น "อังคาร" หรือ "ไม่มีวันหยุด")
const normalizeOffDayShort = (val) => {
  if (!val || val === 'ไม่มีวันหยุด' || val === 'ตามตารางกะ') return 'ไม่มีวันหยุด';
  const clean = String(val).trim().replace(/^วัน/, '');
  return THAI_WEEKDAYS.includes(clean) ? clean : 'ไม่มีวันหยุด';
};

// ตัดเวลาให้อยู่ในรูปแบบ HH:mm (รองรับกรณีฐานข้อมูลส่ง HH:mm:ss)
const normalizeTimeHHmm = (val, fallback) => {
  if (typeof val !== 'string' || !val.includes(':')) return fallback;
  return val.trim().slice(0, 5);
};

// ช่วยยิงคำสั่ง Supabase ซ้ำอัตโนมัติกรณีสัญญาณเน็ตบนมือถือ/iOS สะดุดชั่วขณะ (TypeError: Load failed)
const runWithRetry = async (fn, retries = 2, delayMs = 600) => {
  let lastError;
  for (let i = 0; i <= retries; i++) {
    try {
      const result = await fn();
      if (result?.error) {
        const msg = String(result.error.message || '');
        if ((msg.includes('Load failed') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) && i < retries) {
          await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
          continue;
        }
      }
      return result;
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || err || '');
      if ((msg.includes('Load failed') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) && i < retries) {
        await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
};

// ย่อขนาดรูปภาพก่อนแปลงเป็น Base64 ป้องกัน Payload ใหญ่เกินจน iOS ตัดการเชื่อมต่อ
const compressImageFile = (file, maxWidth = 480, quality = 0.8) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

const formatFriendlyError = (err) => {
  const msg = String(err?.message || err || '');
  if (msg.includes('Load failed') || msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
    return 'การเชื่อมต่ออินเทอร์เน็ตขัดข้อง กรุณาตรวจสอบสัญญาณแล้วลองกดใหม่อีกครั้ง';
  }
  return `เกิดข้อผิดพลาด: ${msg}`;
};

export default function AdminEmployees({ selectedBranch, onBack, onTabChange, onOpenSchedules }) {
  const [employees, setEmployees] = useState([]);
  const [filterType, setFilterType] = useState('full_time'); // 'full_time' | 'part_time' | 'pending' | 'inactive'
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  // Toast แจ้งเตือน
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  // Modal ยืนยันการเปลี่ยนสถานะ (ระงับสิทธิ์ / เปิดใช้งาน / ลบถาวร / ปฏิเสธ)
  const [confirmAction, setConfirmAction] = useState(null);
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  // Refs กัน Race Condition เวลาสลับสาขา/สลับคนแก้ไข และกันเขียนทับรูปเดิมเป็น null
  const fetchReqIdRef = useRef(0);
  const editingEmpIdRef = useRef(null);
  const dirtyImagesRef = useRef({ avatar: false, qr: false });

  const showToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast({ show: false, message: '', type: 'success' }), 3500);
  };

  const emptyForm = {
    name: '',
    pin_code: '',
    position: 'พนักงานเสิร์ฟ',
    employment_type: 'full_time',
    salary_rate: '',
    late_penalty_rate: '0',
    bank_name: 'กสิกรไทย',
    bank_account_no: '',
    bank_account_name: '',
    qr_code_url: '',
    avatar_url: '',
    status: 'approved'
  };

  const [formData, setFormData] = useState(emptyForm);

  useEffect(() => {
    if (selectedBranch?.id) {
      setActiveShopId(selectedBranch.id);
    }
    fetchEmployees();
  }, [selectedBranch?.id]);

  const fetchEmployees = async (forceRefresh = false) => {
    if (!selectedBranch?.id) {
      setEmployees([]);
      setLoading(false);
      return;
    }

    const reqId = ++fetchReqIdRef.current;
    const shopId = selectedBranch.id;
    setActiveShopId(shopId);

    if (!forceRefresh && employeesCache[shopId]) {
      setEmployees(employeesCache[shopId]);
      setLoading(false);
    } else {
      setLoading(true);
    }

    try {
      // จังหวะที่ 1: ดึงเฉพาะข้อมูลตัวหนังสือ (ตัดทั้ง qr_code_url และ avatar_url ออก) เพื่อให้หน้าเว็บขึ้นทันที
      const { data, error } = await runWithRetry(() =>
        supabase
          .from('users')
          .select('id, name, pin_code, position, employment_type, salary_rate, late_penalty_rate, bank_name, bank_account_no, bank_account_name, status, created_at')
          .eq('role', 'employee')
          .eq('shop_id', shopId)
          .order('created_at', { ascending: false })
      );

      if (reqId !== fetchReqIdRef.current) return;
      if (error) throw error;

      // เก็บ avatar_url เดิมจาก Cache ไว้ก่อน (ถ้ามี) รูปจะได้ไม่กะพริบ
      const prevMap = new Map((employeesCache[shopId] || []).map((e) => [e.id, e.avatar_url]));
      const list = (data || []).map((emp) => ({
        ...emp,
        avatar_url: prevMap.get(emp.id) || ''
      }));

      employeesCache[shopId] = list;
      setEmployees(list);
      setLoading(false); // ปิดหน้าโหลดทันทีไม่ต้องรอรูป!

      // จังหวะที่ 2: แอบดึง avatar_url เบื้องหลังแล้วค่อยๆ เติมลงการ์ด
      supabase
        .from('users')
        .select('id, avatar_url')
        .eq('role', 'employee')
        .eq('shop_id', shopId)
        .not('avatar_url', 'is', null)
        .then(({ data: avatarRows }) => {
          if (reqId !== fetchReqIdRef.current) return;
          if (!avatarRows || avatarRows.length === 0) return;
          const avatarMap = new Map(avatarRows.map((r) => [r.id, r.avatar_url]));
          setEmployees((prev) => {
            const merged = prev.map((emp) =>
              avatarMap.has(emp.id) ? { ...emp, avatar_url: avatarMap.get(emp.id) } : emp
            );
            employeesCache[shopId] = merged;
            return merged;
          });
        })
        .catch(() => {});
    } catch (err) {
      console.error('Error fetching employees:', err);
      if (reqId === fetchReqIdRef.current) {
        showToast(formatFriendlyError(err), 'error');
        setLoading(false);
      }
    }
  };

  const handleCopyInviteLink = async () => {
    if (!selectedBranch?.id) return;
    const inviteUrl = `${window.location.origin}/?shop=${selectedBranch.id}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      showToast('ไม่สามารถคัดลอกลิงก์อัตโนมัติได้ กรุณาคัดลอกด้วยตนเอง', 'error');
    }
  };

  const handleCloseModal = () => {
    editingEmpIdRef.current = null;
    dirtyImagesRef.current = { avatar: false, qr: false };
    setShowModal(false);
  };

  const handleOpenAddModal = () => {
    editingEmpIdRef.current = null;
    dirtyImagesRef.current = { avatar: false, qr: false };
    setEditingEmp(null);
    setFormData(emptyForm);
    setShowModal(true);
  };

  const handleOpenEditModal = async (emp) => {
    editingEmpIdRef.current = emp.id;
    dirtyImagesRef.current = { avatar: false, qr: false };
    setEditingEmp(emp);
    setFormData({
      name: emp.name || '',
      pin_code: emp.pin_code || '',
      position: emp.position || 'พนักงานเสิร์ฟ',
      employment_type: emp.employment_type === 'part_time' ? 'part_time' : 'full_time',
      salary_rate: emp.salary_rate ?? '',
      late_penalty_rate: emp.late_penalty_rate ?? '0',
      bank_name: emp.bank_name || 'กสิกรไทย',
      bank_account_no: emp.bank_account_no || '',
      bank_account_name: emp.bank_account_name || '',
      qr_code_url: emp.qr_code_url || '',
      avatar_url: emp.avatar_url || '',
      status: emp.status || 'approved'
    });
    setShowModal(true);

    // ดึงรูป avatar_url และ qr_code_url เดิมมาแสดงตัวอย่าง (กันการสลับแก้ไขหลายคนแล้วข้อมูลทับกัน)
    if ((!emp.qr_code_url || !emp.avatar_url) && emp.id) {
      try {
        const { data } = await supabase
          .from('users')
          .select('qr_code_url, avatar_url')
          .eq('id', emp.id)
          .single();

        if (data && editingEmpIdRef.current === emp.id) {
          setFormData((prev) => ({
            ...prev,
            qr_code_url: dirtyImagesRef.current.qr
              ? prev.qr_code_url
              : (prev.qr_code_url || data.qr_code_url || ''),
            avatar_url: dirtyImagesRef.current.avatar
              ? prev.avatar_url
              : (prev.avatar_url || data.avatar_url || '')
          }));
        }
      } catch (err) {
        console.error('Error fetching employee images:', err);
      }
    }
  };

  const handleFileUpload = async (e, fieldName) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const targetEmpId = editingEmpIdRef.current;

    const markDirty = () => {
      if (fieldName === 'avatar_url') dirtyImagesRef.current.avatar = true;
      if (fieldName === 'qr_code_url') dirtyImagesRef.current.qr = true;
    };

    try {
      // รูปโปรไฟล์ใช้แค่ 200px ก็คมชัดแล้ว (ลดขนาดไฟล์ Base64 ลงมหาศาล)
      const maxWidth = fieldName === 'avatar_url' ? 200 : 480;
      const quality = fieldName === 'avatar_url' ? 0.7 : 0.8;
      const compressedDataUrl = await compressImageFile(file, maxWidth, quality);
      if (editingEmpIdRef.current !== targetEmpId) return;
      markDirty();
      setFormData((prev) => ({ ...prev, [fieldName]: compressedDataUrl }));
    } catch {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (editingEmpIdRef.current !== targetEmpId) return;
        markDirty();
        setFormData((prev) => ({ ...prev, [fieldName]: reader.result }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    if (!selectedBranch?.id) {
      showToast('ไม่พบข้อมูลสาขา กรุณารีเฟรชหน้าจอ', 'error');
      return;
    }

    setIsSaving(true);
    setActiveShopId(selectedBranch.id);

    try {
      const cleanPhone = formData.pin_code.replace(/\D/g, '');
      if (cleanPhone.length < 9 || cleanPhone.length > 10) {
        showToast('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (9-10 หลัก)', 'error');
        setIsSaving(false);
        return;
      }

      const { data: duplicateUsers, error: pinErr } = await runWithRetry(() => {
        let query = supabase
          .from('users')
          .select('id')
          .eq('pin_code', cleanPhone);

        if (editingEmp?.id) {
          query = query.neq('id', editingEmp.id);
        }
        return query;
      });

      if (pinErr) throw pinErr;

      if (duplicateUsers && duplicateUsers.length > 0) {
        showToast(`เบอร์โทรศัพท์ "${cleanPhone}" ถูกใช้งานในระบบแล้ว`, 'error');
        setIsSaving(false);
        return;
      }

      // ถ้าเป็นการเพิ่มใหม่ หรืออนุมัติพนักงาน pending ให้ดึงค่าตั้งต้นล่าสุดจากตาราง shops เสมอ
      const isNewOrPending = !editingEmp || editingEmp?.status === 'pending';
      let defaultShiftFields = {};

      if (isNewOrPending) {
        let shopDefaults = {
          default_flexible_shift: selectedBranch?.default_flexible_shift === true,
          default_work_start: normalizeTimeHHmm(selectedBranch?.default_work_start, '16:00'),
          default_work_end: normalizeTimeHHmm(selectedBranch?.default_work_end, '00:00'),
          default_off_day: selectedBranch?.default_off_day
        };

        try {
          const { data: latestShop } = await runWithRetry(() =>
            supabase
              .from('shops')
              .select('default_flexible_shift, default_work_start, default_work_end, default_off_day')
              .eq('id', selectedBranch.id)
              .maybeSingle()
          );
          if (latestShop) {
            shopDefaults = {
              default_flexible_shift: latestShop.default_flexible_shift === true,
              default_work_start: normalizeTimeHHmm(latestShop.default_work_start, '16:00'),
              default_work_end: normalizeTimeHHmm(latestShop.default_work_end, '00:00'),
              default_off_day: latestShop.default_off_day
            };
          }
        } catch {
          // ใช้ค่าจาก selectedBranch เป็น fallback หากดึงตาราง shops ไม่สำเร็จ
        }

        defaultShiftFields = {
          is_flexible_shift: shopDefaults.default_flexible_shift,
          work_start: shopDefaults.default_work_start,
          work_end: shopDefaults.default_work_end,
          off_day: shopDefaults.default_flexible_shift
            ? 'ตามตารางกะ'
            : normalizeOffDayShort(shopDefaults.default_off_day)
        };
      }

      const payload = {
        name: formData.name.trim(),
        pin_code: cleanPhone,
        position: formData.position.trim() || 'พนักงานเสิร์ฟ',
        employment_type: formData.employment_type,
        salary_rate: parseFloat(formData.salary_rate) || 0,
        late_penalty_rate: parseFloat(formData.late_penalty_rate) || 0,
        bank_name: formData.bank_name,
        bank_account_no: formData.bank_account_no,
        bank_account_name: formData.bank_account_name,
        id_card_last4: cleanPhone.slice(-4) || '0000',
        shop_id: selectedBranch.id,
        role: 'employee',
        status: !editingEmp
          ? 'approved'
          : editingEmp.status === 'pending'
          ? 'approved'
          : (editingEmp.status || 'approved'),
        ...defaultShiftFields
      };

      // ส่งอัปเดตรูปเฉพาะตอนเพิ่มใหม่ หรือตอนที่มีการเลือกรูปใหม่จริง (กันเขียนทับรูปเดิมเป็น null)
      if (!editingEmp) {
        payload.qr_code_url = formData.qr_code_url || null;
        payload.avatar_url = formData.avatar_url || null;
      } else {
        if (dirtyImagesRef.current.qr) {
          payload.qr_code_url = formData.qr_code_url || null;
        }
        if (dirtyImagesRef.current.avatar) {
          payload.avatar_url = formData.avatar_url || null;
        }
      }

      if (editingEmp) {
        const { error } = await runWithRetry(() =>
          supabase
            .from('users')
            .update(payload)
            .eq('id', editingEmp.id)
            .eq('shop_id', selectedBranch.id)
        );
        if (error) throw error;

        // อัปเดตรูปใน Cache ทันทีถ้าเปลี่ยนรูปใหม่ จะได้ไม่กะพริบรูปเก่า
        if (dirtyImagesRef.current.avatar && employeesCache[selectedBranch.id]) {
          employeesCache[selectedBranch.id] = employeesCache[selectedBranch.id].map((item) =>
            item.id === editingEmp.id ? { ...item, avatar_url: payload.avatar_url || '' } : item
          );
        }

        showToast(editingEmp.status === 'pending' ? 'อนุมัติพนักงานใหม่เรียบร้อย' : 'บันทึกข้อมูลพนักงานเรียบร้อย');
      } else {
        const { error } = await runWithRetry(() =>
          supabase
            .from('users')
            .insert([payload])
        );
        if (error) throw error;
        showToast('เพิ่มพนักงานใหม่เรียบร้อย');
      }

      handleCloseModal();
      fetchEmployees(true);
    } catch (err) {
      showToast(formatFriendlyError(err), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ดำเนินการตามปุ่มยืนยันใน Modal (ระงับสิทธิ์ / เปิดใช้งานใหม่ / ปฏิเสธ / ลบถาวร)
  const executeConfirmAction = async () => {
    if (!confirmAction || !selectedBranch?.id) return;
    setIsProcessingAction(true);
    setActiveShopId(selectedBranch.id);

    try {
      if (confirmAction.type === 'deactivate') {
        const { error } = await runWithRetry(() =>
          supabase
            .from('users')
            .update({ status: 'inactive' })
            .eq('id', confirmAction.id)
            .eq('shop_id', selectedBranch.id)
        );
        if (error) throw error;
        showToast(`ระงับสิทธิ์ "${confirmAction.name}" แล้ว (ประวัติเดิมยังอยู่ครบ)`);
      } else if (confirmAction.type === 'reactivate') {
        const { error } = await runWithRetry(() =>
          supabase
            .from('users')
            .update({ status: 'approved' })
            .eq('id', confirmAction.id)
            .eq('shop_id', selectedBranch.id)
        );
        if (error) throw error;
        showToast(`เปิดใช้งาน "${confirmAction.name}" อีกครั้งเรียบร้อย`);
      } else if (confirmAction.type === 'reject') {
        const { error } = await runWithRetry(() =>
          supabase
            .from('users')
            .update({ status: 'rejected' })
            .eq('id', confirmAction.id)
            .eq('shop_id', selectedBranch.id)
        );
        if (error) throw error;
        showToast(`ปฏิเสธคำขอของ "${confirmAction.name}" แล้ว`);
      } else if (confirmAction.type === 'delete') {
        const { error } = await runWithRetry(() =>
          supabase
            .from('users')
            .delete()
            .eq('id', confirmAction.id)
            .eq('shop_id', selectedBranch.id)
        );
        if (error) throw error;
        showToast(`ลบข้อมูล "${confirmAction.name}" ออกจากระบบถาวรแล้ว`);
      }

      setConfirmAction(null);
      fetchEmployees(true);
    } catch (err) {
      showToast(formatFriendlyError(err), 'error');
    } finally {
      setIsProcessingAction(false);
    }
  };

  const pendingEmps = employees.filter(e => e.status === 'pending');
  const inactiveEmps = employees.filter(e => e.status === 'inactive' || e.status === 'rejected');
  const activeEmps = employees.filter(e => e.status === 'approved');
  const fullTimeEmps = activeEmps.filter(e => e.employment_type === 'full_time' || e.employment_type === 'monthly' || e.employment_type === 'daily');
  const partTimeEmps = activeEmps.filter(e => e.employment_type === 'part_time');

  const displayedEmps =
    filterType === 'pending' ? pendingEmps :
    filterType === 'inactive' ? inactiveEmps :
    filterType === 'full_time' ? fullTimeEmps : partTimeEmps;

  const isPartTime = formData.employment_type === 'part_time';

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      {/* Toast Notification */}
      {toast.show && (
        <div
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs sm:text-sm font-bold flex items-center space-x-2 max-w-[92vw] animate-in fade-in zoom-in duration-150 ${
            toast.type === 'success' ? 'bg-emerald-800 text-white' : 'bg-red-600 text-white'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertTriangle size={16} className="shrink-0" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* MODAL ยืนยันการจัดการพนักงาน (พ้นสภาพ / เปิดใช้งาน / ลบถาวร) */}
      {confirmAction && (
        <div
          onClick={() => !isProcessingAction && setConfirmAction(null)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center"
          >
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                confirmAction.type === 'reactivate'
                  ? 'bg-emerald-100 text-[#15803d]'
                  : confirmAction.type === 'deactivate'
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-red-100 text-red-600'
              }`}
            >
              {confirmAction.type === 'reactivate' ? (
                <RotateCcw size={24} />
              ) : confirmAction.type === 'deactivate' ? (
                <Ban size={24} />
              ) : (
                <ShieldAlert size={24} />
              )}
            </div>

            <div className="space-y-1.5">
              <h3 className="font-extrabold text-gray-800 text-base">{confirmAction.title}</h3>
              <p className="text-xs text-gray-500 leading-relaxed">{confirmAction.description}</p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={isProcessingAction}
                onClick={() => setConfirmAction(null)}
                className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl text-xs cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isProcessingAction}
                onClick={executeConfirmAction}
                className={`flex-1 py-2.5 text-white font-bold rounded-2xl text-xs shadow-sm cursor-pointer disabled:bg-gray-400 ${
                  confirmAction.type === 'reactivate'
                    ? 'bg-[#15803d] hover:bg-emerald-800'
                    : confirmAction.type === 'deactivate'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {isProcessingAction ? 'กำลังดำเนินการ...' : confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 pb-24 w-full">
        {/* Header เต็มจอ 100% ไม่ซ้อนทับทุกขนาดหน้าจอ */}
        <div className="bg-[#15803d] px-4 py-4 sm:px-6 sm:py-5 lg:px-8 text-white rounded-b-[28px] sm:rounded-b-[36px] shadow-md sticky top-0 z-20 w-full box-border">
          <div className="w-full max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            {/* ฝั่งซ้าย: ปุ่มย้อนกลับ + ชื่อหน้า & ชื่อร้าน */}
            <div className="flex items-center space-x-3 min-w-0 flex-1 text-left">
              <button
                type="button"
                onClick={onBack}
                className="w-10 h-10 bg-white/15 hover:bg-white/25 rounded-2xl flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <ArrowLeft size={20} />
              </button>

              <div className="min-w-0 flex-1 text-left">
                <h1 className="font-extrabold text-base sm:text-lg lg:text-xl leading-snug text-white whitespace-nowrap text-left">
                  จัดการพนักงาน
                </h1>
                <p className="text-xs text-emerald-100 font-light truncate mt-0.5 text-left">
                  ร้าน : {selectedBranch?.shop_name || 'สาขาหลัก'}
                </p>
              </div>
            </div>

            {/* ฝั่งขวา / แถวล่างบนมือถือ: ปุ่มตั้งค่ากะงาน & เพิ่มพนักงาน */}
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0">
              {onOpenSchedules && (
                <button
                  type="button"
                  onClick={onOpenSchedules}
                  className="flex-1 sm:flex-initial bg-emerald-900/60 hover:bg-emerald-900/80 text-white border border-white/30 text-xs sm:text-sm font-bold px-3.5 py-2.5 rounded-2xl flex items-center justify-center space-x-1.5 transition active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  <CalendarClock size={15} className="shrink-0" />
                  <span>ตั้งค่ากะงาน</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenAddModal}
                className="flex-1 sm:flex-initial bg-white text-[#15803d] hover:bg-emerald-50 text-xs sm:text-sm font-bold px-3.5 py-2.5 rounded-2xl flex items-center justify-center space-x-1.5 shadow-md transition active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <UserPlus size={16} className="shrink-0" />
                <span>เพิ่มพนักงาน</span>
              </button>
            </div>
          </div>
        </div>

        {/* รายชื่อพนักงาน และ ฟิลเตอร์ (เต็มพื้นที่ Responsive) */}
        <div className="w-full max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4">
          {selectedBranch?.id && (
            <div className="bg-emerald-50/90 border border-emerald-200 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
              <div className="min-w-0 text-left">
                <p className="text-xs sm:text-sm font-bold text-emerald-900">
                  ลิงก์ลงทะเบียนพนักงานใหม่
                </p>
                <p className="text-[11px] text-emerald-700 truncate font-mono mt-0.5">
                  รหัสร้าน: {selectedBranch.id}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 shrink-0 transition active:scale-95 cursor-pointer shadow-sm ${
                  copiedLink
                    ? 'bg-emerald-700 text-white'
                    : 'bg-[#15803d] hover:bg-emerald-800 text-white'
                }`}
              >
                {copiedLink ? <Check size={15} /> : <Link2 size={15} />}
                <span>{copiedLink ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์ส่งพนักงาน'}</span>
              </button>
            </div>
          )}

          {/* Filter Tabs (4 หมวด: ประจำ / พาร์ทไทม์ / รออนุมัติ / พ้นสภาพ) */}
          <div className="grid grid-cols-4 gap-1.5 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm text-center">
            <button
              onClick={() => setFilterType('full_time')}
              className={`py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                filterType === 'full_time'
                  ? 'bg-emerald-50 text-[#15803d] border border-emerald-200'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <Briefcase size={14} className="shrink-0 hidden sm:inline" />
              <span className="truncate">ประจำ ({fullTimeEmps.length})</span>
            </button>

            <button
              onClick={() => setFilterType('part_time')}
              className={`py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                filterType === 'part_time'
                  ? 'bg-emerald-50 text-[#15803d] border border-emerald-200'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <Clock size={14} className="shrink-0 hidden sm:inline" />
              <span className="truncate">พาร์ทไทม์ ({partTimeEmps.length})</span>
            </button>

            <button
              onClick={() => setFilterType('pending')}
              className={`py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                filterType === 'pending'
                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <span className="truncate">รออนุมัติ ({pendingEmps.length})</span>
            </button>

            <button
              onClick={() => setFilterType('inactive')}
              className={`py-2.5 px-1.5 rounded-xl text-[11px] sm:text-xs lg:text-sm font-bold flex items-center justify-center space-x-1.5 transition cursor-pointer ${
                filterType === 'inactive'
                  ? 'bg-gray-200 text-gray-800 border border-gray-300'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              <span className="truncate">พ้นสภาพ ({inactiveEmps.length})</span>
            </button>
          </div>

          {/* การ์ดรายการพนักงาน (1 คอลัมน์บนมือถือ / 2 คอลัมน์บนแท็บเล็ตและคอม) */}
          <div className="pt-1">
            {loading ? (
              <div className="text-center py-12 text-xs sm:text-sm text-gray-400">กำลังโหลดข้อมูล...</div>
            ) : displayedEmps.length === 0 ? (
              <div className="text-center py-16 text-xs sm:text-sm text-gray-400 bg-white rounded-3xl border border-gray-100 p-8 shadow-sm">
                ไม่พบรายชื่อพนักงานในหมวดนี้
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
                {displayedEmps.map((emp) => {
                  const isInactive = emp.status === 'inactive' || emp.status === 'rejected';
                  return (
                    <div
                      key={emp.id}
                      className={`bg-white rounded-3xl p-4 sm:p-5 shadow-sm border transition relative overflow-hidden flex flex-col justify-between space-y-3 text-left ${
                        emp.status === 'pending'
                          ? 'border-amber-300 ring-1 ring-amber-300/40'
                          : isInactive
                          ? 'border-gray-200 opacity-85'
                          : 'border-gray-100'
                      }`}
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div className="flex items-center space-x-3.5 min-w-0">
                          <div className="w-12 h-12 sm:w-14 sm:h-14 bg-gray-100 text-gray-400 rounded-full flex items-center justify-center font-bold text-base sm:text-lg border overflow-hidden shrink-0">
                            {emp.avatar_url ? (
                              <img src={emp.avatar_url} alt={emp.name} className="w-full h-full object-cover" />
                            ) : (
                              <span>{emp.name ? emp.name.charAt(0) : 'U'}</span>
                            )}
                          </div>

                          <div className="space-y-1 min-w-0 text-left">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="font-bold text-gray-800 text-sm sm:text-base leading-none truncate">
                                {emp.name}
                              </h3>
                              <span className="text-[10px] sm:text-xs font-mono text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md">
                                {emp.pin_code || '-'}
                              </span>
                              {isInactive && (
                                <span className="text-[10px] font-bold text-gray-600 bg-gray-200 px-2 py-0.5 rounded-md">
                                  พ้นสภาพ/ระงับสิทธิ์
                                </span>
                              )}
                            </div>

                            <p className="text-xs sm:text-sm font-bold text-emerald-600">
                              {emp.position || 'พนักงานเสิร์ฟ'}
                            </p>

                            {emp.status !== 'pending' && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <span className="text-[10px] sm:text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-lg">
                                  ฿{emp.salary_rate} /{emp.employment_type === 'part_time' ? 'ชม.' : 'วัน'}
                                </span>

                                {Number(emp.late_penalty_rate) > 0 && (
                                  <span className="text-[10px] sm:text-xs font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg">
                                    หักสาย ฿{emp.late_penalty_rate}/นาที
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {emp.status !== 'pending' && (
                          <div className="flex items-center space-x-1.5 shrink-0">
                            <button
                              onClick={() => handleOpenEditModal(emp)}
                              title="แก้ไขข้อมูล / เปลี่ยนเบอร์เข้าระบบ"
                              className="w-9 h-9 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center transition cursor-pointer"
                            >
                              <Edit3 size={15} />
                            </button>

                            {isInactive ? (
                              <button
                                onClick={() =>
                                  setConfirmAction({
                                    type: 'reactivate',
                                    id: emp.id,
                                    name: emp.name,
                                    title: `เปิดใช้งาน "${emp.name}" อีกครั้ง?`,
                                    description: 'พนักงานจะสามารถใช้เบอร์โทรศัพท์ล็อกอินเข้าแอปและลงเวลาทำงานได้ตามปกติ',
                                    confirmLabel: 'เปิดใช้งานอีกครั้ง'
                                  })
                                }
                                title="เปิดใช้งานพนักงานอีกครั้ง"
                                className="w-9 h-9 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-full flex items-center justify-center transition cursor-pointer"
                              >
                                <RotateCcw size={15} />
                              </button>
                            ) : (
                              <button
                                onClick={() =>
                                  setConfirmAction({
                                    type: 'deactivate',
                                    id: emp.id,
                                    name: emp.name,
                                    title: `ปรับสถานะ "${emp.name}" เป็นพ้นสภาพ?`,
                                    description: 'พนักงานจะไม่สามารถล็อกอินเข้าใช้งานได้อีก แต่ประวัติลงเวลาและสลิปเงินเดือนเก่าจะยังคงอยู่ครบ',
                                    confirmLabel: 'ยืนยันพ้นสภาพ'
                                  })
                                }
                                title="ระงับสิทธิ์ / พ้นสภาพ (เก็บประวัติเดิมไว้)"
                                className="w-9 h-9 bg-amber-50 hover:bg-amber-100 text-amber-600 rounded-full flex items-center justify-center transition cursor-pointer"
                              >
                                <Ban size={15} />
                              </button>
                            )}

                            <button
                              onClick={() =>
                                setConfirmAction({
                                  type: 'delete',
                                  id: emp.id,
                                  name: emp.name,
                                  title: `ลบ "${emp.name}" ถาวรออกจากระบบ?`,
                                  description: 'คำเตือน: ประวัติลงเวลา ตารางกะ ใบลา และสลิปเงินเดือนทั้งหมดของพนักงานคนนี้จะถูกลบถาวร (หากพนักงานลาออก แนะนำให้ใช้ปุ่มพ้นสภาพแทน)',
                                  confirmLabel: 'ลบข้อมูลถาวร'
                                })
                              }
                              title="ลบข้อมูลพนักงานถาวร"
                              className="w-9 h-9 bg-red-50 hover:bg-red-100 text-red-500 rounded-full flex items-center justify-center transition cursor-pointer"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </div>

                      {emp.bank_name && (
                        <div className="bg-gray-50 p-2.5 sm:p-3 rounded-2xl border border-gray-100 text-[11px] sm:text-xs text-gray-600 flex justify-between items-center">
                          <span>รับเงินผ่าน: <strong className="font-bold text-emerald-800">{emp.bank_name}</strong></span>
                          <span className="font-mono text-gray-500">{emp.bank_account_no}</span>
                        </div>
                      )}

                      {emp.status === 'pending' && (
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-gray-100">
                          <button
                            onClick={() =>
                              setConfirmAction({
                                type: 'reject',
                                id: emp.id,
                                name: emp.name,
                                title: `ปฏิเสธคำขอลงทะเบียน?`,
                                description: `คุณต้องการปฏิเสธคำขอของ "${emp.name}" ใช่หรือไม่?`,
                                confirmLabel: 'ปฏิเสธคำขอ'
                              })
                            }
                            className="py-2.5 bg-red-50 hover:bg-red-100 text-red-600 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1 border border-red-200 transition cursor-pointer"
                          >
                            <UserX size={15} />
                            <span>ปฏิเสธคำขอ</span>
                          </button>

                          <button
                            onClick={() => handleOpenEditModal(emp)}
                            className="py-2.5 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1 shadow-md transition active:scale-95 cursor-pointer"
                          >
                            <UserCheck size={15} />
                            <span>ตรวจข้อมูล & อนุมัติ</span>
                          </button>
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

      {/* POPUP MODAL (อนุมัติ / แก้ไขข้อมูลพนักงาน) */}
      {showModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-end sm:items-center p-0 sm:p-4 z-50 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-md rounded-t-[32px] sm:rounded-[32px] shadow-2xl flex flex-col max-h-[88vh] sm:max-h-[90vh] overflow-hidden text-left">

            <div className="p-4 px-5 border-b flex justify-between items-center bg-white shrink-0">
              <h3 className="font-bold text-gray-800 text-base">
                {editingEmp?.status === 'pending' ? 'ตรวจข้อมูล & อนุมัติพนักงานใหม่' : editingEmp ? 'แก้ไขข้อมูลพนักงาน' : 'เพิ่มพนักงานใหม่'}
              </h3>
              <button
                onClick={handleCloseModal}
                className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form id="emp-form" onSubmit={handleSave} className="p-4 sm:p-5 overflow-y-auto space-y-3.5 text-xs sm:text-sm flex-1 text-left">

              {/* รูปโปรไฟล์ */}
              <div>
                <label className="font-bold text-gray-700 block mb-1">รูปโปรไฟล์</label>
                <div className="flex items-center space-x-3">
                  <div className="w-12 h-12 bg-gray-100 rounded-full border flex items-center justify-center overflow-hidden shrink-0">
                    {formData.avatar_url ? (
                      <img src={formData.avatar_url} alt="Avatar Preview" className="w-full h-full object-cover" />
                    ) : (
                      <Image size={20} className="text-gray-400" />
                    )}
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileUpload(e, 'avatar_url')}
                    className="text-xs text-gray-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100 cursor-pointer w-full min-w-0"
                  />
                </div>
              </div>

              {/* ชื่อ - นามสกุล */}
              <div>
                <label className="font-bold text-gray-700 block mb-1">ชื่อ - นามสกุล</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full min-w-0 p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm"
                  required
                />
              </div>

              {/* เบอร์โทรศัพท์ & ตำแหน่งงาน */}
              <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">เบอร์โทรศัพท์ (ใช้เข้าระบบ)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={formData.pin_code}
                    onChange={(e) => setFormData({ ...formData, pin_code: e.target.value.replace(/\D/g, '') })}
                    placeholder="08XXXXXXXX"
                    className="w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 text-center font-mono focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-bold"
                    required
                  />
                </div>
                <div className="min-w-0">
                  <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">ตำแหน่งงาน</label>
                  <input
                    type="text"
                    value={formData.position}
                    onChange={(e) => setFormData({ ...formData, position: e.target.value })}
                    className="w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm"
                    required
                  />
                </div>
              </div>

              {/* ประเภทการจ้าง & อัตราค่าจ้าง */}
              <div
                className={`grid grid-cols-2 gap-2 p-3 rounded-2xl border w-full box-border transition-colors ${
                  isPartTime
                    ? 'bg-blue-50/70 border-blue-200'
                    : 'bg-emerald-50/70 border-emerald-200'
                }`}
              >
                <div className="min-w-0 overflow-hidden">
                  <label
                    className={`font-bold block mb-1 truncate text-xs ${
                      isPartTime ? 'text-blue-900' : 'text-emerald-800'
                    }`}
                  >
                    ประเภทการจ้าง
                  </label>
                  <select
                    value={formData.employment_type}
                    onChange={(e) => setFormData({ ...formData, employment_type: e.target.value })}
                    className={`w-full min-w-0 block px-2 py-2 border rounded-xl bg-white focus:outline-none font-bold text-xs cursor-pointer box-border ${
                      isPartTime
                        ? 'text-blue-800 border-blue-200 focus:border-blue-600'
                        : 'text-emerald-800 border-emerald-200 focus:border-emerald-600'
                    }`}
                  >
                    <option value="full_time">ประจำ (รายวัน)</option>
                    <option value="part_time">พาร์ทไทม์ (รายชม.)</option>
                  </select>
                </div>

                <div className="min-w-0 overflow-hidden">
                  <label
                    className={`font-bold block mb-1 truncate text-xs ${
                      isPartTime ? 'text-blue-900' : 'text-emerald-800'
                    }`}
                  >
                    อัตราค่าจ้าง ({isPartTime ? 'บาท/ชม.' : 'บาท/วัน'})
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      step="any"
                      value={formData.salary_rate}
                      onChange={(e) => setFormData({ ...formData, salary_rate: e.target.value })}
                      placeholder={isPartTime ? 'เช่น 45' : 'เช่น 350'}
                      className={`w-full min-w-0 block pl-2.5 pr-14 py-2 border rounded-xl bg-white font-mono focus:outline-none text-xs font-bold box-border ${
                        isPartTime
                          ? 'border-blue-200 focus:border-blue-600 text-blue-900'
                          : 'border-emerald-200 focus:border-emerald-600 text-emerald-900'
                      }`}
                      required
                    />
                    <span
                      className={`absolute right-2 text-[10px] font-bold px-1.5 py-0.5 rounded-md pointer-events-none ${
                        isPartTime
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {isPartTime ? 'บาท/ชม.' : 'บาท/วัน'}
                    </span>
                  </div>
                </div>
              </div>

              {/* หักมาสาย */}
              <div>
                <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">หักมาสาย (บาท/นาที)</label>
                <input
                  type="number"
                  step="any"
                  value={formData.late_penalty_rate}
                  onChange={(e) => setFormData({ ...formData, late_penalty_rate: e.target.value })}
                  placeholder="0"
                  className="w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono"
                />
              </div>

              {/* ข้อมูลธนาคาร */}
              <div className="border-t pt-3 space-y-3">
                <div className="flex items-center space-x-1.5 text-gray-800 font-bold text-xs sm:text-sm">
                  <CreditCard size={15} className="text-emerald-600 shrink-0" />
                  <span>ข้อมูลบัญชีรับเงิน</span>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">ธนาคาร</label>
                    <select
                      value={formData.bank_name}
                      onChange={(e) => setFormData({ ...formData, bank_name: e.target.value })}
                      className="w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 font-medium text-xs sm:text-sm cursor-pointer"
                    >
                      <option value="กสิกรไทย">กสิกรไทย (KBANK)</option>
                      <option value="ไทยพาณิชย์">ไทยพาณิชย์ (SCB)</option>
                      <option value="กรุงเทพ">กรุงเทพ (BBL)</option>
                      <option value="กรุงไทย">กรุงไทย (KTB)</option>
                      <option value="กรุงศรี">กรุงศรี (BAY)</option>
                      <option value="ออมสิน">ออมสิน (GSB)</option>
                      <option value="พร้อมเพย์">พร้อมเพย์ (PromptPay)</option>
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className="font-bold text-gray-700 block mb-1 truncate text-xs sm:text-sm">เลขที่บัญชี / พร้อมเพย์</label>
                    <input
                      type="text"
                      value={formData.bank_account_no}
                      onChange={(e) => setFormData({ ...formData, bank_account_no: e.target.value })}
                      className="w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-gray-700 block mb-1">ชื่อบัญชี</label>
                  <input
                    type="text"
                    value={formData.bank_account_name}
                    onChange={(e) => setFormData({ ...formData, bank_account_name: e.target.value })}
                    className="w-full min-w-0 p-2.5 sm:p-3 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 text-xs sm:text-sm"
                  />
                </div>
              </div>

            </form>

            <div className="p-4 bg-gray-50 border-t shrink-0">
              <button
                type="submit"
                form="emp-form"
                disabled={isSaving}
                className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl shadow-lg transition text-xs sm:text-sm flex items-center justify-center space-x-1.5 active:scale-[0.98] cursor-pointer"
              >
                <Save size={18} />
                <span>
                  {isSaving
                    ? 'กำลังบันทึก...'
                    : editingEmp?.status === 'pending'
                    ? 'ยืนยันอนุมัติพนักงาน'
                    : 'บันทึกข้อมูลพนักงาน'}
                </span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Bottom Navigation Bar */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md bg-white/95 backdrop-blur-md rounded-[28px] shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          onClick={() => onTabChange ? onTabChange('home') : onBack()}
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition text-gray-400 hover:text-gray-600 cursor-pointer"
        >
          <Home size={20} className="text-gray-400" />
          <span className="text-[10px] mt-0.5">หน้าแรก</span>
        </button>

        <button
          className="flex flex-col items-center py-1.5 px-3 rounded-2xl transition bg-emerald-50 text-[#15803d] font-bold cursor-pointer"
        >
          <Users size={20} className="text-[#15803d]" />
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