import React, { useRef, useState, useEffect } from 'react';
import { Camera, RotateCcw, CheckCircle2, X, RefreshCw } from 'lucide-react';

export default function CheckInCameraModal({
  isOpen,
  actionType, // 'in' | 'out'
  shopName,
  employeeName,
  onClose,
  onConfirmPhoto
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const cameraRequestIdRef = useRef(0);
  const isOpenRef = useRef(isOpen);

  const [capturedDataUrl, setCapturedDataUrl] = useState(null);
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState('user'); // 'user' กล้องหน้า | 'environment' กล้องหลัง
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  const stopCamera = () => {
    cameraRequestIdRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  const startCamera = async (mode = facingMode) => {
    stopCamera();
    const reqId = ++cameraRequestIdRef.current;
    setCameraError('');
    setCapturedDataUrl(null);
    setCameraReady(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('เบราว์เซอร์ไม่รองรับการเปิดกล้อง หรือไม่ได้เชื่อมต่อผ่าน HTTPS');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 720 }, height: { ideal: 960 } },
        audio: false
      });

      // ถ้า Modal ถูกปิดหรือมีการสลับกล้องใหม่ไปแล้วระหว่างรอ ให้ปิด stream นี้ทิ้งทันที
      if (!isOpenRef.current || reqId !== cameraRequestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play?.().catch(() => {});
      }
    } catch (err) {
      if (reqId !== cameraRequestIdRef.current) return;
      console.error('Camera error:', err);
      setCameraError('ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตสิทธิ์การใช้กล้องบนเบราว์เซอร์');
    }
  };

  useEffect(() => {
    if (isOpen) {
      startCamera(facingMode);
    } else {
      stopCamera();
      setCapturedDataUrl(null);
      setUploading(false);
    }
    return () => stopCamera();
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  const handleCapture = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !cameraReady || !video.videoWidth || !video.videoHeight) return;

    const w = video.videoWidth;
    const h = video.videoHeight;
    canvas.width = w;
    canvas.height = h;

    const ctx = canvas.getContext('2d');
    if (facingMode === 'user') {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, w, h);

    // คืนค่า transform เพื่อเขียนลายน้ำวัน-เวลา
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const nowStr = new Date().toLocaleString('th-TH');
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, h - 54, w, 54);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`${employeeName || 'พนักงาน'} • ${shopName || 'ร้านค้า'}`, 14, h - 30);
    ctx.font = '13px monospace';
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText(`เวลาบันทึก: ${nowStr}`, 14, h - 10);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setCapturedDataUrl(dataUrl);
    stopCamera();
  };

  const handleConfirm = async () => {
    if (!capturedDataUrl || uploading) return;
    setUploading(true);
    try {
      await onConfirmPhoto(capturedDataUrl);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
      <div className="bg-white w-full max-w-md sm:max-w-lg rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[95dvh]">
        {/* Header */}
        <div className="bg-[#15803d] text-white px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0">
            <Camera size={20} className="shrink-0" />
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm sm:text-base truncate">
                {actionType === 'out' ? 'ถ่ายรูปยืนยันเวลาออกงาน' : 'ถ่ายรูปยืนยันเวลาเข้างาน'}
              </h3>
              <p className="text-[11px] sm:text-xs text-emerald-100 truncate">กรุณาถ่ายให้เห็นใบหน้าชัดเจน</p>
            </div>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="w-8 h-8 bg-white/15 hover:bg-white/25 disabled:opacity-50 rounded-full flex items-center justify-center cursor-pointer shrink-0 transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* กรอบแสดงกล้อง / รูปที่ถ่ายแล้ว */}
        <div className="relative bg-black aspect-3/4 sm:aspect-4/3 max-h-[56dvh] w-full flex items-center justify-center overflow-hidden">
          {cameraError ? (
            <div className="p-6 text-center text-white text-xs sm:text-sm space-y-3">
              <p className="text-red-300 font-bold">{cameraError}</p>
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 rounded-xl font-bold text-xs cursor-pointer transition"
              >
                ลองเปิดกล้องอีกครั้ง
              </button>
            </div>
          ) : capturedDataUrl ? (
            <img src={capturedDataUrl} alt="Captured" className="w-full h-full object-cover" />
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={(e) => {
                  if (e.currentTarget.videoWidth > 0) setCameraReady(true);
                }}
                onCanPlay={(e) => {
                  if (e.currentTarget.videoWidth > 0) setCameraReady(true);
                }}
                className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
              />
              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white text-xs font-semibold">
                  กำลังเปิดกล้อง...
                </div>
              )}
              <button
                type="button"
                onClick={() => setFacingMode(facingMode === 'user' ? 'environment' : 'user')}
                title="สลับกล้องหน้า/หลัง"
                className="absolute top-3 right-3 p-2.5 bg-black/50 hover:bg-black/70 text-white rounded-full backdrop-blur-xs cursor-pointer transition"
              >
                <RefreshCw size={18} />
              </button>
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* ปุ่มควบคุมด้านล่าง */}
        <div className="p-4 sm:p-5 bg-white space-y-2.5 shrink-0">
          {!capturedDataUrl ? (
            <button
              type="button"
              onClick={handleCapture}
              disabled={!!cameraError || !cameraReady}
              className="w-full py-3.5 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-300 text-white font-bold rounded-2xl shadow-lg flex items-center justify-center space-x-2 text-sm cursor-pointer active:scale-95 transition"
            >
              <Camera size={18} className="shrink-0" />
              <span>{cameraReady ? 'กดถ่ายรูป' : 'กำลังเตรียมกล้อง...'}</span>
            </button>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                disabled={uploading}
                className="py-3 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 text-gray-700 font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 cursor-pointer transition"
              >
                <RotateCcw size={16} className="shrink-0" />
                <span>ถ่ายใหม่</span>
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={uploading}
                className="py-3 bg-[#15803d] hover:bg-emerald-800 disabled:bg-gray-400 text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-1.5 shadow-md cursor-pointer transition"
              >
                <CheckCircle2 size={16} className="shrink-0" />
                <span>{uploading ? 'กำลังบันทึก...' : 'ใช้รูปนี้ & ลงเวลา'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}