import React, { useState, useEffect } from 'react';
import { supabase } from '../../services/supabaseClient';
import EmployeePayroll from './EmployeePayroll';
import EmployeeProfile from './EmployeeProfile';
import { Home, Wallet, User } from 'lucide-react';

import EmployeeHomeTab from './dashboard/EmployeeHomeTab';
import EmployeeScheduleModal from './dashboard/EmployeeScheduleModal';
import EmployeeActionModals from './dashboard/EmployeeActionModals';
import CheckInCameraModal from './dashboard/CheckInCameraModal';
import { toLocalDateStr } from '../admin/payroll/payrollHelpers';

export default function EmployeeDashboard({ currentUser, onLogout }) {
  const [activeTab, setActiveTab] = useState('home');
  const [currentTime, setCurrentTime] = useState(new Date());
  const [todayEntry, setTodayEntry] = useState(null);
  const [shopInfo, setShopInfo] = useState(currentUser?.shops || null);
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

  // สถานะป้องกันการกดปุ่มส่งคำขอซ้ำ (ใบลา / เบิกเงิน)
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // Custom Alert Modal State
  const [alertModal, setAlertModal] = useState({
    show: false,
    type: 'success',
    title: '',
    message: ''
  });

  const getLocalTodayStr = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().split('T')[0];
  };

  const todayDateStr = getLocalTodayStr();

  // Modal States
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [selectedAttendanceMonth, setSelectedAttendanceMonth] = useState(todayDateStr.slice(0, 7));
  const [attendanceHistory, setAttendanceHistory] = useState([]);
  const [attendanceSchedulesMap, setAttendanceSchedulesMap] = useState({});
  const [loadingAttendanceHistory, setLoadingAttendanceHistory] = useState(false);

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

  // ดึงประวัติการลงเวลาของพนักงานตามเดือนที่เลือก
  const fetchEmployeeAttendanceHistory = async (monthStr) => {
    if (!currentUser?.id || !monthStr) return;
    setLoadingAttendanceHistory(true);
    try {
      const targetShopId = userProfile?.shop_id || currentUser?.shop_id || shopInfo?.id;
      const [y, m] = monthStr.split('-').map(Number);
      const startOfMonth = new Date(y, m - 1, 1, 0, 0, 0, 0);
      const endOfMonth = new Date(y, m, 0, 23, 59, 59, 999);

      let schedQuery = supabase
        .from('employee_schedules')
        .select('work_date, start_time, end_time')
        .eq('employee_id', currentUser.id)
        .gte('work_date', toLocalDateStr(startOfMonth.toISOString()))
        .lte('work_date', toLocalDateStr(endOfMonth.toISOString()));
      if (targetShopId) schedQuery = schedQuery.eq('shop_id', targetShopId);

      let timeQuery = supabase
        .from('time_entries')
        .select('*')
        .eq('user_id', currentUser.id)
        .gte('created_at', startOfMonth.toISOString())
        .lte('created_at', endOfMonth.toISOString())
        .order('created_at', { ascending: false });
      if (targetShopId) timeQuery = timeQuery.eq('shop_id', targetShopId);

      const [{ data: scheds }, { data: entries }] = await Promise.all([schedQuery, timeQuery]);

      const sMap = {};
      (scheds || []).forEach((s) => {
        sMap[s.work_date] = s;
      });
      setAttendanceSchedulesMap(sMap);
      setAttendanceHistory(entries || []);
    } catch (err) {
      console.error('Error fetching attendance history:', err);
    } finally {
      setLoadingAttendanceHistory(false);
    }
  };

  useEffect(() => {
    if (showAttendanceModal) {
      fetchEmployeeAttendanceHistory(selectedAttendanceMonth);
    }
  }, [showAttendanceModal, selectedAttendanceMonth]);

  // ดึงประวัติใบลาและประวัติการเบิกเงินของพนักงาน
  const fetchMyLeavesAndAdvances = async (empId) => {
    if (!empId) return;
    try {
      const [{ data: leavesData }, { data: advancesData }] = await Promise.all([
        supabase
          .from('leaves')
          .select('*')
          .eq('user_id', empId)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('advances')
          .select('*')
          .eq('user_id', empId)
          .order('created_at', { ascending: false })
          .limit(50)
      ]);

      setMyLeaves(leavesData || []);
      setMyAdvances(advancesData || []);
    } catch (err) {
      console.error('Error fetching leaves/advances history:', err);
    }
  };

  useEffect(() => {
    const fetchAllInitialData = async () => {
      const targetShopId = currentUser?.shop_id || currentUser?.shops?.id;
      if (!targetShopId || !currentUser?.id) return;

      try {
        const { data: shopData } = await supabase
          .from('shops')
          .select('*')
          .eq('id', targetShopId)
          .single();
        if (shopData) setShopInfo(shopData);

        const { data: freshUser } = await supabase
          .from('users')
          .select('*')
          .eq('id', currentUser.id)
          .single();
        if (freshUser) setUserProfile(freshUser);

        const activeShopId = freshUser?.shop_id || targetShopId;

        const { data: teamData } = await supabase
          .from('users')
          .select('id, name, position')
          .eq('shop_id', activeShopId)
          .eq('role', 'employee')
          .eq('status', 'approved')
          .neq('id', currentUser.id)
          .order('name', { ascending: true });
        setCoworkers(teamData || []);

        await Promise.all([
          fetchScheduleAndTransfers(activeShopId, currentUser.id),
          fetchMyLeavesAndAdvances(currentUser.id)
        ]);
      } catch (err) {
        console.error('Error fetching initial employee data:', err);
      }
    };

    fetchAllInitialData();
  }, [currentUser]);

  const fetchScheduleAndTransfers = async (shopId, empId) => {
    try {
      const curStr = getLocalTodayStr();
      const monthPrefix = curStr.slice(0, 7);
      const [y, m] = monthPrefix.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();

      const { data: schedData } = await supabase
        .from('employee_schedules')
        .select('*')
        .eq('shop_id', shopId)
        .eq('employee_id', empId)
        .gte('work_date', `${monthPrefix}-01`)
        .lte('work_date', `${monthPrefix}-${String(lastDay).padStart(2, '0')}`)
        .order('work_date', { ascending: true });

      const list = schedData || [];
      setMonthSchedules(list);
      const todayItem = list.find((item) => item.work_date === curStr) || null;
      setTodaySchedule(todayItem);

      const { data: transferData } = await supabase
        .from('shift_transfers')
        .select('*')
        .eq('shop_id', shopId)
        .or(`requester_id.eq.${empId},target_employee_id.eq.${empId}`)
        .order('created_at', { ascending: false })
        .limit(15);
      setMyTransfers(transferData || []);
    } catch (err) {
      console.error('Error fetching schedules:', err);
    }
  };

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

  const showAlert = (title, message, type = 'success') => {
    setAlertModal({ show: true, type, title, message });
  };

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (currentUser?.id) {
      fetchTodayAttendance();
    }
  }, [currentUser]);

  useEffect(() => {
    if (!shopInfo) return;

    if (!navigator.geolocation) {
      setLocationStatus('อุปกรณ์ไม่รองรับระบบ GPS');
      setIsInRange(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;

        const shopLat = shopInfo.latitude || 13.7563;
        const shopLng = shopInfo.longitude || 100.5018;
        const allowedRadius = shopInfo.radius_meters || 100;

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
        setIsInRange(false);
        setLocationStatus('กรุณาเปิด GPS และอนุญาตสิทธิ์ Location');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [shopInfo]);

  const fetchTodayAttendance = async () => {
    try {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);

      const { data, error } = await supabase
        .from('time_entries')
        .select('*')
        .eq('user_id', currentUser.id)
        .gte('created_at', startOfDay.toISOString())
        .order('created_at', { ascending: false })
        .limit(1);

      if (error) throw error;
      setTodayEntry(data && data.length > 0 ? data[0] : null);
    } catch (err) {
      console.error('Error fetching today entry:', err);
    }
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

  const uploadCheckinPhoto = async (dataUrl) => {
    const res = await fetch(dataUrl);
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
          user_id: currentUser.id,
          created_at: now,
          clock_in: now,
          status: clockStatus
        };
        if (photoUrl) payload.check_in_photo = photoUrl;

        const shopId = userProfile?.shop_id || currentUser?.shop_id || shopInfo?.id;
        if (shopId) payload.shop_id = shopId;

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
          .select('id, clock_out');
        if (error) throw error;
        if (!updatedRows || updatedRows.length === 0) {
          throw new Error('ไม่สามารถอัปเดตเวลาออกงานได้ (ไม่พบรายการหรือติดสิทธิ์ RLS)');
        }

        showAlert('ลงเวลาออกงานสำเร็จ', 'ระบบได้บันทึกเวลาออกงานเรียบร้อยแล้ว ขอบคุณสำหรับวันนี้ครับ!', 'success');
      } else {
        showAlert('แจ้งเตือน', 'คุณได้ลงเวลาออกงานของวันนี้ไปเรียบร้อยแล้ว', 'warning');
      }

      await fetchTodayAttendance();
    } catch (err) {
      showAlert('เกิดข้อผิดพลาดในการลงเวลา', err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleClockAction = async () => {
    if (isOffDay) {
      showAlert('วันนี้เป็นวันหยุด', 'วันนี้เป็นวันหยุดของคุณ ไม่จำเป็นต้องลงเวลาเข้างานครับ', 'warning');
      return;
    }

    const allowedRadius = shopInfo?.radius_meters || 100;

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

    await executeClockRecord(null);
  };

  const handleConfirmCameraPhoto = async (capturedDataUrl) => {
    try {
      const uploadedUrl = await uploadCheckinPhoto(capturedDataUrl);
      setShowCameraModal(false);
      await executeClockRecord(uploadedUrl);
    } catch (err) {
      setShowCameraModal(false);
      showAlert('เกิดข้อผิดพลาดในการบันทึกรูป', err.message, 'error');
    }
  };

  const handleSubmitLeave = async (e) => {
    e.preventDefault();
    if (submittingRequest) return;

    setSubmittingRequest(true);
    try {
      const shopId = userProfile?.shop_id || currentUser?.shop_id || shopInfo?.id;
      const submittedMonth = (leaveForm.start_date || todayDateStr).slice(0, 7);
      const payload = {
        user_id: currentUser.id,
        leave_type: leaveForm.leave_type,
        start_date: leaveForm.start_date,
        end_date: leaveForm.end_date,
        reason: leaveForm.reason.trim(),
        status: 'pending'
      };
      if (shopId) payload.shop_id = shopId;

      const { error } = await supabase.from('leaves').insert([payload]);
      if (error) throw error;

      setLeaveForm({ leave_type: 'ลากิจ', start_date: todayDateStr, end_date: todayDateStr, reason: '' });
      await fetchMyLeavesAndAdvances(currentUser.id);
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
    if (!parsedAmount || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      showAlert('จำนวนเงินไม่ถูกต้อง', 'กรุณาระบุจำนวนเงินขอเบิกให้มากกว่า 0 บาท', 'warning');
      return;
    }

    setSubmittingRequest(true);
    try {
      const shopId = userProfile?.shop_id || currentUser?.shop_id || shopInfo?.id;
      const payload = {
        user_id: currentUser.id,
        amount: parsedAmount,
        reason: advanceForm.reason.trim(),
        status: 'pending'
      };
      if (shopId) payload.shop_id = shopId;

      const { error } = await supabase.from('advances').insert([payload]);
      if (error) throw error;

      setAdvanceForm({ amount: '', reason: '' });
      await fetchMyLeavesAndAdvances(currentUser.id);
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
    if (!swapForm.target_employee_id) {
      showAlert('ข้อมูลไม่ครบ', 'กรุณาเลือกเพื่อนร่วมงานที่ต้องการโอนกะหรือสลับกะด้วยครับ', 'warning');
      return;
    }

    setSubmittingSwap(true);
    try {
      const shopId = userProfile?.shop_id || currentUser?.shop_id || shopInfo?.id;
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
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} น.`;
  };

  const isCheckedIn = !!todayEntry;
  const isCheckedOut = !!todayEntry?.clock_out;
  const displayShopName = shopInfo?.shop_name || 'กำลังโหลดชื่อร้าน...';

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
            onOpenAttendanceHistory={() => {
              setSelectedAttendanceMonth(todayDateStr.slice(0, 7));
              setShowAttendanceModal(true);
            }}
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

      {/* Modal ประวัติลงเวลา, ยื่นใบลา, ขอเบิกเงิน และ Alert */}
      <EmployeeActionModals
        alertModal={alertModal}
        onCloseAlert={() => setAlertModal({ ...alertModal, show: false })}
        showAttendanceModal={showAttendanceModal}
        onCloseAttendanceModal={() => setShowAttendanceModal(false)}
        selectedAttendanceMonth={selectedAttendanceMonth}
        setSelectedAttendanceMonth={setSelectedAttendanceMonth}
        attendanceHistory={attendanceHistory}
        attendanceSchedulesMap={attendanceSchedulesMap}
        loadingAttendanceHistory={loadingAttendanceHistory}
        userProfile={userProfile || currentUser}
        shopInfo={shopInfo}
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
          onClick={() => setActiveTab('home')}
          className={`flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition cursor-pointer ${
            activeTab === 'home' ? 'bg-emerald-50 text-[#15803d] font-bold' : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Home size={22} className={activeTab === 'home' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] sm:text-xs mt-0.5">หน้าแรก</span>
        </button>

        <button
          onClick={() => setActiveTab('payroll')}
          className={`flex-1 flex flex-col items-center py-1.5 px-4 rounded-2xl transition cursor-pointer ${
            activeTab === 'payroll' ? 'bg-emerald-50 text-[#15803d] font-bold' : 'text-gray-400 hover:text-gray-600'
          }`}
        >
          <Wallet size={22} className={activeTab === 'payroll' ? 'text-[#15803d]' : 'text-gray-400'} />
          <span className="text-[10px] sm:text-xs mt-0.5">เงินเดือน</span>
        </button>

        <button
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