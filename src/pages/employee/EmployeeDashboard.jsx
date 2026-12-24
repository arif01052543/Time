import React, { useState, useEffect, useRef } from 'react';
import { supabase, setActiveShopId } from '../../services/supabaseClient';
import EmployeePayroll from './EmployeePayroll';
import EmployeeProfile from './EmployeeProfile';
import { Home, Wallet, User } from 'lucide-react';

import EmployeeHomeTab from './dashboard/EmployeeHomeTab';
import EmployeeScheduleModal from './dashboard/EmployeeScheduleModal';
import EmployeeActionModals from './dashboard/EmployeeActionModals';
import CheckInCameraModal from './dashboard/CheckInCameraModal';

const getLocalTodayStr = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().split('T')[0];
};

const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

const hasValidShopCoords = (shop) => {
  if (!shop) return false;
  if (
    shop.latitude === null ||
    shop.latitude === undefined ||
    shop.latitude === '' ||
    shop.longitude === null ||
    shop.longitude === undefined ||
    shop.longitude === ''
  ) {
    return false;
  }
  const lat = Number(shop.latitude);
  const lng = Number(shop.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
};

export default function EmployeeDashboard({ currentUser, onLogout }) {
  const [activeTab, setActiveTab] = useState('home');
  const [currentTime, setCurrentTime] = useState(new Date());
  const [todayEntry, setTodayEntry] = useState(null);
  const [shopInfo, setShopInfo] = useState(currentUser?.shops || null);
  const [shopLoadFailed, setShopLoadFailed] = useState(false);
  const [userProfile, setUserProfile] = useState(currentUser);
  const [loading, setLoading] = useState(false);
  const [distance, setDistance] = useState(null);
  const [isInRange, setIsInRange] = useState(false);
  const [locationStatus, setLocationStatus] = useState('กำลังตรวจสอบตำแหน่ง GPS...');

  // ข้อมูลตารางกะของพนักงาน
  const [todaySchedule, setTodaySchedule] = useState(null);
  const [monthSchedules, setMonthSchedules] = useState([]);
  const [coworkers, setCoworkers] = useState([]);
  const [myTransfers, setMyTransfers] = useState([]);

  // ข้อมูลประวัติการลา & การขอเบิกเงินของพนักงาน
  const [myLeaves, setMyLeaves] = useState([]);
  const [myAdvances, setMyAdvances] = useState([]);

  // สถานะป้องกันการกดปุ่มส่งคำขอซ้ำ
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const clockLockRef = useRef(false);
  const logoutAfterAlertRef = useRef(false);

  // Custom Alert Modal State
  const [alertModal, setAlertModal] = useState({
    show: false,
    type: 'success',
    title: '',
    message: ''
  });

  const todayDateStr = getLocalTodayStr();

  // Modal States
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveModalTab, setLeaveModalTab] = useState('form');
  const [selectedLeaveMonth, setSelectedLeaveMonth] = useState(todayDateStr.slice(0, 7));

  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceModalTab, setAdvanceModalTab] = useState('form');
  const [selectedAdvanceMonth, setSelectedAdvanceMonth] = useState(todayDateStr.slice(0, 7));

  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduleModalTab, setScheduleModalTab] = useState('calendar');

  // Camera Modal State
  const [showCameraModal, setShowCameraModal] = useState(false);

  const [leaveForm, setLeaveForm] = useState({
    leave_type: 'ลากิจ',
    start_date: todayDateStr,
    end_date: todayDateStr,
    reason: ''
  });

  const [advanceForm, setAdvanceForm] = useState({
    amount: '',
    reason: ''
  });

  const [swapForm, setSwapForm] = useState({
    transfer_type: 'transfer',
    target_employee_id: '',
    source_date: todayDateStr,
    reason: ''
  });
  const [submittingSwap, setSubmittingSwap] = useState(false);

  const showAlert = (title, message, type = 'success') => {
    setAlertModal({ show: true, type, title, message });
  };

  const getCurrentShopId = () =>
    userProfile?.shop_id || currentUser?.shop_id || shopInfo?.id || currentUser?.shops?.id || '';

  // ดึงประวัติใบลาและประวัติการเบิกเงินของพนักงาน
  const fetchMyLeavesAndAdvances = async (shopId, empId, isCancelled = () => false) => {
    if (!shopId || !empId) return;
    try {
      setActiveShopId(shopId);
      const [
        { data: leavesData, error: leavesErr },
        { data: advancesData, error: advancesErr }
      ] = await Promise.all([
        supabase
          .from('leaves')
          .select('*')
          .eq('shop_id', shopId)
          .eq('user_id', empId)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('advances')
          .select('*')
          .eq('shop_id', shopId)
          .eq('user_id', empId)
          .order('created_at', { ascending: false })
          .limit(50)
      ]);

      if (isCancelled()) return;
      if (leavesErr) console.error('Error fetching leaves:', leavesErr);
      else setMyLeaves(leavesData || []);

      if (advancesErr) console.error('Error fetching advances:', advancesErr);
      else setMyAdvances(advancesData || []);
    } catch (err) {
      console.error('Error fetching leaves/advances history:', err);
    }
  };

  const fetchScheduleAndTransfers = async (shopId, empId, isCancelled = () => false) => {
    if (!shopId || !empId) return;
    try {
      setActiveShopId(shopId);
      const curStr = getLocalTodayStr();
      const monthPrefix = curStr.slice(0, 7);
      const [y, m] = monthPrefix.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();

      const [
        { data: schedData, error: schedErr },
        { data: transferData, error: transferErr }
      ] = await Promise.all([
        supabase
          .from('employee_schedules')
          .select('*')
          .eq('shop_id', shopId)
          .eq('employee_id', empId)
          .gte('work_date', `${monthPrefix}-01`)
          .lte('work_date', `${monthPrefix}-${String(lastDay).padStart(2, '0')}`)
          .order('work_date', { ascending: true }),
        supabase
          .from('shift_transfers')
          .select('*')
          .eq('shop_id', shopId)
          .or(`requester_id.eq.${empId},target_employee_id.eq.${empId}`)
          .order('created_at', { ascending: false })
          .limit(15)
      ]);

      if (isCancelled()) return;

      if (schedErr) {
        console.error('Error fetching schedules:', schedErr);
      } else {
        const list = schedData || [];
        setMonthSchedules(list);
        const todayItem = list.find((item) => item.work_date === curStr) || null;
        setTodaySchedule(todayItem);
      }

      if (transferErr) {
        console.error('Error fetching shift transfers:', transferErr);
      } else {
        setMyTransfers(transferData || []);
      }
    } catch (err) {
      console.error('Error fetching schedules:', err);
    }
  };

  const fetchTodayAttendance = async (shopId, empId, isCancelled = () => false) => {
    const targetShopId = shopId || getCurrentShopId();
    const targetEmpId = empId || currentUser?.id;
    if (!targetShopId || !targetEmpId) return;

    try {
      setActiveShopId(targetShopId);
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      const { data, error } = await supabase
        .from('time_entries')
        .select('*')
        .eq('shop_id', targetShopId)
        .eq('user_id', targetEmpId)
        .gte('created_at', startOfDay.toISOString())
        .order('created_at', { ascending: false })
        .limit(1);

      if (isCancelled()) return;
      if (error) throw error;
      setTodayEntry(data && data.length > 0 ? data[0] : null);
    } catch (err) {
      console.error('Error fetching today entry:', err);
    }
  };

  useEffect(() => {
    let isCancelled = false;
    const targetShopId = currentUser?.shop_id || currentUser?.shops?.id;
    if (!targetShopId || !currentUser?.id) return;

    setUserProfile(currentUser);
    setShopLoadFailed(false);
    setActiveShopId(targetShopId);

    const fetchAllInitialData = async () => {
      try {
        const [
          { data: shopData, error: shopErr },
          { data: freshUser, error: userErr }
        ] = await Promise.all([
          supabase
            .from('shops')
            .select('*')
            .eq('id', targetShopId)
            .single(),
          supabase
            .from('users')
            .select('*')
            .eq('id', currentUser.id)
            .eq('shop_id', targetShopId)
            .single()
        ]);

        if (isCancelled) return;

        if (shopErr) {
          console.error('Error fetching shop info:', shopErr);
          if (!currentUser?.shops) setShopLoadFailed(true);
        } else if (shopData) {
          setShopInfo(shopData);
          setShopLoadFailed(false);
        }

        if (userErr) {
          console.error('Error fetching fresh user profile:', userErr);
        } else if (freshUser) {
          if (freshUser.status !== 'approved') {
            logoutAfterAlertRef.current = true;
            showAlert(
              'บัญชีไม่สามารถใช้งานได้',
              'บัญชีของคุณถูกระงับหรือยังไม่ได้รับอนุมัติ กรุณาติดต่อเจ้าของร้าน',
              'error'
            );
            return;
          }
          setUserProfile(freshUser);
        }

        const resolvedShopId = freshUser?.shop_id || targetShopId;
        setActiveShopId(resolvedShopId);

        const { data: teamData, error: teamErr } = await supabase
          .from('users')
          .select('id, name, position')
          .eq('shop_id', resolvedShopId)
          .eq('role', 'employee')
          .eq('status', 'approved')
          .neq('id', currentUser.id)
          .order('name', { ascending: true });

        if (isCancelled) return;
        if (teamErr) console.error('Error fetching coworkers:', teamErr);
        else setCoworkers(teamData || []);

        await Promise.all([
          fetchScheduleAndTransfers(resolvedShopId, currentUser.id, () => isCancelled),
          fetchMyLeavesAndAdvances(resolvedShopId, currentUser.id, () => isCancelled)
        ]);
      } catch (err) {
        if (!isCancelled) {
          console.error('Error fetching initial employee data:', err);
          if (!shopInfo && !currentUser?.shops) setShopLoadFailed(true);
        }
      }
    };

    fetchAllInitialData();
    return () => {
      isCancelled = true;
    };
  }, [currentUser?.id, currentUser?.shop_id]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let isCancelled = false;
    const targetShopId = currentUser?.shop_id || currentUser?.shops?.id;
    if (currentUser?.id && targetShopId) {
      fetchTodayAttendance(targetShopId, currentUser.id, () => isCancelled);
    }
    return () => {
      isCancelled = true;
    };
  }, [currentUser?.id, currentUser?.shop_id]);

  useEffect(() => {
    if (!shopInfo) return;

    if (!hasValidShopCoords(shopInfo)) {
      setDistance(null);
      setIsInRange(false);
      setLocationStatus('ร้านยังไม่ได้ตั้งค่าพิกัด GPS กรุณาติดต่อเจ้าของร้าน');
      return;
    }

    if (!navigator.geolocation) {
      setDistance(null);
      setIsInRange(false);
      setLocationStatus('อุปกรณ์ไม่รองรับระบบ GPS');
      return;
    }

    const shopLat = Number(shopInfo.latitude);
    const shopLng = Number(shopInfo.longitude);
    const allowedRadius = Number(shopInfo.radius_meters) > 0 ? Number(shopInfo.radius_meters) : 100;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;

        const dist = calculateDistance(userLat, userLng, shopLat, shopLng);
        const roundedDist = Math.round(dist);

        setDistance(roundedDist);

        if (roundedDist <= allowedRadius) {
          setIsInRange(true);
          setLocationStatus(`อยู่ในระยะลงเวลา (${roundedDist} ม. / ไม่เกิน ${allowedRadius} ม.)`);
        } else {
          setIsInRange(false);
          setLocationStatus(`อยู่นอกระยะร้าน! (${roundedDist} ม. / ไม่เกิน ${allowedRadius} ม.)`);
        }
      },
      (err) => {
        console.error('GPS Error:', err);
        setDistance(null);
        setIsInRange(false);
        setLocationStatus('กรุณาเปิด GPS และอนุญาตสิทธิ์ Location');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [shopInfo]);

  const getTodayShiftStatus = () => {
    const activeUser = userProfile || currentUser;

    if (todaySchedule) {
      if (todaySchedule.is_off_day) {
        return {
          isOff: true,
          shiftLabel: todaySchedule.shift_name || 'วันหยุดตามตารางกะ',
          startTime: '--:--',
          endTime: '--:--',
          isCustom: true
        };
      }
      return {
        isOff: false,
        shiftLabel: todaySchedule.shift_name || 'กะงาน',
        startTime: todaySchedule.start_time || activeUser?.work_start || '16:00',
        endTime: todaySchedule.end_time || activeUser?.work_end || '00:00',
        isCustom: true
      };
    }

    if (activeUser?.is_flexible_shift) {
      return {
        isOff: false,
        shiftLabel: 'ตามตารางกะ',
        startTime: activeUser?.work_start || '16:00',
        endTime: activeUser?.work_end || '00:00',
        isCustom: false
      };
    }

    const userOffDay = activeUser?.off_day || shopInfo?.default_off_day || 'ไม่มีวันหยุด';
    const thaiDays = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
    const todayThai = thaiDays[currentTime.getDay()];
    const isWeeklyOff =
      userOffDay &&
      userOffDay !== 'ไม่มีวันหยุด' &&
      userOffDay !== 'ไม่มี' &&
      userOffDay !== 'ตามตารางกะ' &&
      userOffDay.includes(todayThai);

    return {
      isOff: isWeeklyOff,
      shiftLabel: isWeeklyOff ? `วันหยุดประจำสัปดาห์ (${todayThai})` : 'กะคงที่',
      startTime: activeUser?.work_start || shopInfo?.default_work_start || '16:00',
      endTime: activeUser?.work_end || shopInfo?.default_work_end || '00:00',
      isCustom: false
    };
  };

  const todayShiftInfo = getTodayShiftStatus();
  const isOffDay = todayShiftInfo.isOff;

  const uploadCheckinPhoto = async (dataUrl) => {
    const res = await fetch(dataUrl);
    if (!res.ok) throw new Error('ไม่สามารถเตรียมไฟล์รูปถ่ายได้');
    const blob = await res.blob();
    const fileName = `${currentUser.id}/${Date.now()}.jpg`;

    const { error: uploadErr } = await supabase.storage
      .from('checkins')
      .upload(fileName, blob, { contentType: 'image/jpeg', upsert: true });

    if (uploadErr) {
      console.warn('Storage upload fallback:', uploadErr.message);
      return dataUrl;
    }

    const { data: pubData } = supabase.storage.from('checkins').getPublicUrl(fileName);
    return pubData?.publicUrl || dataUrl;
  };

  const executeClockRecord = async (photoUrl = null) => {
    setLoading(true);
    try {
      const shopId = getCurrentShopId();
      if (!shopId) {
        throw new Error('ไม่พบรหัสร้านค้า กรุณาออกจากระบบแล้วเข้าใหม่อีกครั้ง');
      }
      setActiveShopId(shopId);

      const now = new Date().toISOString();

      if (!todayEntry) {
        let clockStatus = 'present';
        if (todayShiftInfo.startTime && todayShiftInfo.startTime.includes(':')) {
          const [sh, sm] = todayShiftInfo.startTime.split(':').map(Number);
          const shiftStartObj = new Date();
          shiftStartObj.setHours(sh, sm, 0, 0);
          const graceMinutes = Number(shopInfo?.late_grace_minutes || 0);
          shiftStartObj.setMinutes(shiftStartObj.getMinutes() + graceMinutes);
          if (new Date() > shiftStartObj) {
            clockStatus = 'late';
          }
        }

        const payload = {
          shop_id: shopId,
          user_id: currentUser.id,
          created_at: now,
          clock_in: now,
          status: clockStatus
        };
        if (photoUrl) payload.check_in_photo = photoUrl;

        const { error } = await supabase.from('time_entries').insert([payload]);
        if (error) throw error;

        showAlert(
          'ลงเวลาเข้างานสำเร็จ',
          clockStatus === 'late'
            ? 'ระบบบันทึกเวลาเข้างานเรียบร้อยแล้ว (สถานะ: มาสาย)'
            : 'ระบบได้บันทึกเวลาเข้างานของคุณเรียบร้อยแล้ว',
          'success'
        );
      } else if (!todayEntry.clock_out) {
        const updatePayload = { clock_out: now };
        if (photoUrl) updatePayload.check_out_photo = photoUrl;

        const { data: updatedRows, error } = await supabase
          .from('time_entries')
          .update(updatePayload)
          .eq('id', todayEntry.id)
          .eq('shop_id', shopId)
          .eq('user_id', currentUser.id)
          .select('id, clock_out');
        if (error) throw error;
        if (!updatedRows || updatedRows.length === 0) {
          throw new Error('ไม่สามารถอัปเดตเวลาออกงานได้ (ไม่พบรายการหรือติดสิทธิ์ RLS)');
        }

        showAlert('ลงเวลาออกงานสำเร็จ', 'ระบบได้บันทึกเวลาออกงานเรียบร้อยแล้ว ขอบคุณสำหรับวันนี้ครับ!', 'success');
      } else {
        showAlert('แจ้งเตือน', 'คุณได้ลงเวลาออกงานของวันนี้ไปเรียบร้อยแล้ว', 'warning');
      }

      await fetchTodayAttendance(shopId, currentUser.id);
    } catch (err) {
      showAlert('เกิดข้อผิดพลาดในการลงเวลา', err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleClockAction = async () => {
    if (clockLockRef.current || loading) return;

    if (isOffDay) {
      showAlert('วันนี้เป็นวันหยุด', 'วันนี้เป็นวันหยุดของคุณ ไม่จำเป็นต้องลงเวลาเข้างานครับ', 'warning');
      return;
    }

    if (!hasValidShopCoords(shopInfo)) {
      showAlert(
        'ยังไม่ได้ตั้งค่าพิกัดร้าน',
        'ร้านยังไม่ได้กำหนดพิกัด GPS กรุณาแจ้งเจ้าของร้านตั้งค่าพิกัดในหน้าตั้งค่าก่อนลงเวลาครับ',
        'warning'
      );
      return;
    }

    const allowedRadius = Number(shopInfo?.radius_meters) > 0 ? Number(shopInfo.radius_meters) : 100;

    if (distance === null) {
      showAlert('ไม่พบตำแหน่ง GPS', 'กรุณาเปิดระบบ GPS บนอุปกรณ์เพื่อระบุตำแหน่งของคุณ', 'warning');
      return;
    }

    if (distance > allowedRadius) {
      showAlert(
        'อยู่นอกพื้นที่ลงเวลา!',
        `ตำแหน่งของคุณอยู่ห่างจากร้าน ${distance} เมตร (อนุญาตไม่เกิน ${allowedRadius} เมตร) กรุณาเข้าใกล้บริเวณร้านค้าครับ`,
        'error'
      );
      return;
    }

    if (todayEntry?.clock_out) {
      showAlert('แจ้งเตือน', 'คุณได้ลงเวลาออกงานของวันนี้ไปเรียบร้อยแล้ว', 'warning');
      return;
    }

    if (shopInfo?.require_checkin_photo) {
      setShowCameraModal(true);
      return;
    }

    clockLockRef.current = true;
    try {
      await executeClockRecord(null);
    } finally {
      clockLockRef.current = false;
    }
  };

  const handleConfirmCameraPhoto = async (capturedDataUrl) => {
    if (clockLockRef.current) return;
    clockLockRef.current = true;
    setLoading(true);
    try {
      const uploadedUrl = await uploadCheckinPhoto(capturedDataUrl);
      setShowCameraModal(false);
      await executeClockRecord(uploadedUrl);
    } catch (err) {
      setShowCameraModal(false);
      setLoading(false);
      showAlert('เกิดข้อผิดพลาดในการบันทึกรูป', err.message, 'error');
    } finally {
      clockLockRef.current = false;
    }
  };

  const handleSubmitLeave = async (e) => {
    e.preventDefault();
    if (submittingRequest) return;

    if (!leaveForm.start_date || !leaveForm.end_date) {
      showAlert('ข้อมูลไม่ครบ', 'กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุดการลา', 'warning');
      return;
    }
    if (leaveForm.end_date < leaveForm.start_date) {
      showAlert('วันที่ไม่ถูกต้อง', 'วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้นการลาครับ', 'warning');
      return;
    }

    setSubmittingRequest(true);
    try {
      const shopId = getCurrentShopId();
      if (!shopId) {
        throw new Error('ไม่พบรหัสร้านค้า กรุณาออกจากระบบแล้วเข้าใหม่อีกครั้ง');
      }
      setActiveShopId(shopId);

      const submittedMonth = leaveForm.start_date.slice(0, 7);
      const payload = {
        shop_id: shopId,
        user_id: currentUser.id,
        leave_type: leaveForm.leave_type,
        start_date: leaveForm.start_date,
        end_date: leaveForm.end_date,
        reason: leaveForm.reason.trim(),
        status: 'pending'
      };

      const { error } = await supabase.from('leaves').insert([payload]);
      if (error) throw error;

      setLeaveForm({ leave_type: 'ลากิจ', start_date: todayDateStr, end_date: todayDateStr, reason: '' });
      await fetchMyLeavesAndAdvances(shopId, currentUser.id);
      setSelectedLeaveMonth(submittedMonth);
      setShowLeaveModal(false);
      showAlert('ส่งใบลาสำเร็จ', 'คำขอลางานของคุณถูกส่งไปยังผู้ดูแลเรียบร้อยแล้ว สามารถดูสถานะได้ในประวัติการลา', 'success');
    } catch (err) {
      showAlert('เกิดข้อผิดพลาดในการส่งใบลา', err.message, 'error');
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleSubmitAdvance = async (e) => {
    e.preventDefault();
    if (submittingRequest) return;

    const parsedAmount = parseFloat(advanceForm.amount);
    if (!parsedAmount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      showAlert('จำนวนเงินไม่ถูกต้อง', 'กรุณาระบุจำนวนเงินขอเบิกให้มากกว่า 0 บาท', 'warning');
      return;
    }

    setSubmittingRequest(true);
    try {
      const shopId = getCurrentShopId();
      if (!shopId) {
        throw new Error('ไม่พบรหัสร้านค้า กรุณาออกจากระบบแล้วเข้าใหม่อีกครั้ง');
      }
      setActiveShopId(shopId);

      const payload = {
        shop_id: shopId,
        user_id: currentUser.id,
        amount: parsedAmount,
        reason: advanceForm.reason.trim(),
        status: 'pending'
      };

      const { error } = await supabase.from('advances').insert([payload]);
      if (error) throw error;

      setAdvanceForm({ amount: '', reason: '' });
      await fetchMyLeavesAndAdvances(shopId, currentUser.id);
      setSelectedAdvanceMonth(todayDateStr.slice(0, 7));
      setShowAdvanceModal(false);
      showAlert('ส่งคำขอเบิกเงินสำเร็จ', 'คำขอเบิกเงินล่วงหน้าถูกส่งไปยังผู้ดูแลเรียบร้อยแล้ว สามารถดูสถานะได้ในประวัติการเบิก', 'success');
    } catch (err) {
      showAlert('เกิดข้อผิดพลาดในการขอเบิกเงิน', err.message, 'error');
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleSubmitSwapRequest = async (e) => {
    e.preventDefault();
    if (submittingSwap) return;

    if (!swapForm.target_employee_id) {
      showAlert('ข้อมูลไม่ครบ', 'กรุณาเลือกเพื่อนร่วมงานที่ต้องการโอนกะหรือสลับกะด้วยครับ', 'warning');
      return;
    }
    if (!swapForm.source_date) {
      showAlert('ข้อมูลไม่ครบ', 'กรุณาระบุวันที่ต้องการโอนหรือสลับกะครับ', 'warning');
      return;
    }

    setSubmittingSwap(true);
    try {
      const shopId = getCurrentShopId();
      if (!shopId) {
        throw new Error('ไม่พบรหัสร้านค้า กรุณาออกจากระบบแล้วเข้าใหม่อีกครั้ง');
      }
      setActiveShopId(shopId);

      const payload = {
        shop_id: shopId,
        requester_id: currentUser.id,
        target_employee_id: swapForm.target_employee_id,
        transfer_type: swapForm.transfer_type,
        source_date: swapForm.source_date,
        target_date: swapForm.source_date,
        reason: swapForm.reason.trim() || (swapForm.transfer_type === 'transfer' ? 'ขอโอนกะให้เข้างานแทน' : 'ขอสลับกะกัน'),
        status: 'pending',
        created_by_role: 'employee'
      };

      const { error } = await supabase.from('shift_transfers').insert([payload]);
      if (error) throw error;

      setSwapForm({ transfer_type: 'transfer', target_employee_id: '', source_date: todayDateStr, reason: '' });
      setShowScheduleModal(false);
      await fetchScheduleAndTransfers(shopId, currentUser.id);
      showAlert('ส่งคำขอเปลี่ยนกะสำเร็จ', 'คำขอโอน/สลับกะถูกส่งไปให้เจ้าของร้านอนุมัติเรียบร้อยแล้ว', 'success');
    } catch (err) {
      showAlert('เกิดข้อผิดพลาด', err.message, 'error');
    } finally {
      setSubmittingSwap(false);
    }
  };

  const fullThaiDate = currentTime.toLocaleDateString('th-TH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const timeStr = currentTime.toLocaleTimeString('th-TH', { hour12: false });

  const formatTimeOnly = (isoStr) => {
    if (!isoStr) return '--:--';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '--:--';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} น.`;
  };

  const isCheckedIn = !!todayEntry;
  const isCheckedOut = !!todayEntry?.clock_out;
  const displayShopName =
    shopInfo?.shop_name || (shopLoadFailed ? 'ไม่สามารถโหลดชื่อร้านได้' : 'กำลังโหลดชื่อร้าน...');

  if (activeTab === 'payroll') {
    return (
      <EmployeePayroll
        currentUser={userProfile || currentUser}
        selectedBranch={shopInfo}
        onBack={() => setActiveTab('home')}
        onTabChange={(tab) => setActiveTab(tab)}
      />
    );
  }

  if (activeTab === 'profile') {
    return (
      <EmployeeProfile
        currentUser={userProfile || currentUser}
        selectedBranch={shopInfo}
        onBack={() => setActiveTab('home')}
        onTabChange={(tab) => setActiveTab(tab)}
        onLogout={onLogout}
      />
    );
  }

  return (
    <div className="min-h-screen w-full bg-gray-50 flex flex-col relative overflow-x-hidden">
      <div className="flex-1 pb-28 w-full">
        {activeTab === 'home' && (
          <EmployeeHomeTab
            userProfile={userProfile}
            displayShopName={displayShopName}
            shopInfo={shopInfo}
            fullThaiDate={fullThaiDate}
            timeStr={timeStr}
            todayEntry={todayEntry}
            todayShiftInfo={todayShiftInfo}
            isOffDay={isOffDay}
            isCheckedIn={isCheckedIn}
            isCheckedOut={isCheckedOut}
            isInRange={isInRange}
            locationStatus={locationStatus}
            loading={loading}
            myLeaves={myLeaves}
            myAdvances={myAdvances}
            formatTimeOnly={formatTimeOnly}
            onLogout={onLogout}
            onClockAction={handleClockAction}
            onOpenScheduleModal={() => {
              setScheduleModalTab('calendar');
              setShowScheduleModal(true);
            }}
            onOpenLeaveModal={(targetMonth) => {
              setSelectedLeaveMonth(targetMonth || todayDateStr.slice(0, 7));
              setLeaveModalTab(targetMonth ? 'history' : 'form');
              setShowLeaveModal(true);
            }}
            onOpenAdvanceModal={(targetMonth) => {
              setSelectedAdvanceMonth(targetMonth || todayDateStr.slice(0, 7));
              setAdvanceModalTab(targetMonth ? 'history' : 'form');
              setShowAdvanceModal(true);
            }}
          />
        )}
      </div>

      {/* กล้องถ่ายรูปเช็คอิน */}
      <CheckInCameraModal
        isOpen={showCameraModal}
        actionType={isCheckedIn ? 'out' : 'in'}
        shopName={displayShopName}
        employeeName={userProfile?.name}
        onClose={() => setShowCameraModal(false)}
        onConfirmPhoto={handleConfirmCameraPhoto}
      />

      {/* Modal ตารางกะ & ขอโอน/สลับกะ */}
      <EmployeeScheduleModal
        isOpen={showScheduleModal}
        onClose={() => setShowScheduleModal(false)}
        scheduleModalTab={scheduleModalTab}
        setScheduleModalTab={setScheduleModalTab}
        monthSchedules={monthSchedules}
        todayDateStr={todayDateStr}
        userProfile={userProfile}
        shopInfo={shopInfo}
        myTransfers={myTransfers}
        swapForm={swapForm}
        setSwapForm={setSwapForm}
        coworkers={coworkers}
        submittingSwap={submittingSwap}
        onSubmitSwapRequest={handleSubmitSwapRequest}
      />

      {/* Modal ยื่นใบลา, ขอเบิกเงิน และ Alert */}
      <EmployeeActionModals
        alertModal={alertModal}
        onCloseAlert={() => {
          setAlertModal((prev) => ({ ...prev, show: false }));
          if (logoutAfterAlertRef.current) {
            logoutAfterAlertRef.current = false;
            onLogout();
          }
        }}
        showLeaveModal={showLeaveModal}
        onCloseLeaveModal={() => setShowLeaveModal(false)}
        leaveModalTab={leaveModalTab}
        setLeaveModalTab={setLeaveModalTab}
        selectedLeaveMonth={selectedLeaveMonth}
        setSelectedLeaveMonth={setSelectedLeaveMonth}
        myLeaves={myLeaves}
        leaveForm={leaveForm}
        setLeaveForm={setLeaveForm}
        onSubmitLeave={handleSubmitLeave}
        showAdvanceModal={showAdvanceModal}
        onCloseAdvanceModal={() => setShowAdvanceModal(false)}
        advanceModalTab={advanceModalTab}
        setAdvanceModalTab={setAdvanceModalTab}
        selectedAdvanceMonth={selectedAdvanceMonth}
        setSelectedAdvanceMonth={setSelectedAdvanceMonth}
        myAdvances={myAdvances}
        advanceForm={advanceForm}
        setAdvanceForm={setAdvanceForm}
        onSubmitAdvance={handleSubmitAdvance}
        submittingRequest={submittingRequest}
      />

      {/* BOTTOM NAVIGATION BAR */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md sm:max-w-lg bg-white/95 backdrop-blur-md rounded-3xl shadow-xl border border-gray-100 p-1.5 flex justify-around items-center z-30">
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className={`flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition cursor-pointer ${
            activeTab === 'home' ? 'bg-emerald-50 text-[#15803d] font-bold' : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Home size={22} className={activeTab === 'home' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] sm:text-xs mt-0.5">หน้าแรก</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('payroll')}
          className={`flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition cursor-pointer ${
            activeTab === 'payroll' ? 'bg-emerald-50 text-[#15803d] font-bold' : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Wallet size={22} className={activeTab === 'payroll' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] sm:text-xs mt-0.5">เงินเดือน</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition cursor-pointer ${
            activeTab === 'profile' ? 'bg-emerald-50 text-[#15803d] font-bold' : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <User size={22} className={activeTab === 'profile' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] sm:text-xs mt-0.5">ฉัน</span>
        </button>
      </div>
    </div>
  );
}