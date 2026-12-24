import React, { useState, useEffect } from 'react';
import { X, Download, Image as ImageIcon, Loader2 } from 'lucide-react';
import { downloadDataUrl } from './payrollHelpers';

export default function PayslipImagePreviewModal({
  isOpen,
  onClose,
  imageDataUrl,
  fileName,
  empName
}) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    setDownloadError('');
    setIsDownloading(false);
  }, [isOpen, imageDataUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !isDownloading) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isDownloading, onClose]);

  if (!isOpen || !imageDataUrl) return null;

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setDownloadError('');
    try {
      await downloadDataUrl(imageDataUrl, fileName || 'Payslip.png');
    } catch (err) {
      console.error('Failed to save payslip image:', err);
      setDownloadError('บันทึกรูปภาพไม่สำเร็จ กรุณาลองใหม่อีกครั้ง หรือกดค้างที่รูปเพื่อบันทึก');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-black/75 backdrop-blur-sm flex justify-center items-center p-3 sm:p-5 z-[70] animate-in fade-in duration-200 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-md sm:max-w-lg rounded-3xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden text-left my-auto"
      >
        {/* Header */}
        <div className="p-3.5 sm:p-4 px-4 sm:px-5 border-b flex justify-between items-center gap-2 bg-white shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0 text-left">
            <div className="w-8 h-8 bg-emerald-100 text-[#15803d] rounded-xl flex items-center justify-center shrink-0">
              <ImageIcon size={17} />
            </div>
            <div className="min-w-0 text-left">
              <h3 className="font-bold text-gray-800 text-sm sm:text-base truncate">
                ตัวอย่างรูปข้อมูลเงินเดือน
              </h3>
              {empName && (
                <p className="text-[11px] text-emerald-700 font-semibold truncate">
                  พนักงาน : {empName}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="w-8 h-8 bg-gray-100 hover:bg-gray-200 text-gray-500 rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Image Preview Area */}
        <div className="p-3.5 sm:p-5 bg-slate-100 overflow-y-auto flex-1 flex flex-col items-center min-h-0">
          <div className="w-full flex flex-col items-center my-auto">
            <div className="rounded-2xl overflow-hidden shadow-lg border border-gray-200 bg-white w-full max-w-[420px] mx-auto">
              <img
                src={imageDataUrl}
                alt={empName ? `ตัวอย่างสลิปเงินเดือนของ ${empName}` : 'ตัวอย่างสลิปเงินเดือน'}
                className="w-full h-auto max-h-[60dvh] object-contain block mx-auto"
              />
            </div>
            <p className="text-[11px] text-gray-500 mt-2.5 text-center shrink-0">
              ตรวจสอบความถูกต้องก่อนกดบันทึกรูปภาพ
            </p>
            {downloadError && (
              <p className="text-[11px] text-red-600 font-semibold mt-1.5 text-center shrink-0">
                {downloadError}
              </p>
            )}
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="p-3.5 sm:p-4 bg-white border-t flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl text-xs sm:text-sm transition cursor-pointer"
          >
            ปิด
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={isDownloading}
            className="flex-[2] py-3 px-4 bg-[#15803d] hover:bg-emerald-800 disabled:bg-emerald-700/70 disabled:cursor-not-allowed text-white font-bold rounded-2xl text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-md transition active:scale-95 cursor-pointer"
          >
            {isDownloading ? (
              <>
                <Loader2 size={17} className="animate-spin" />
                <span>กำลังเตรียมรูป...</span>
              </>
            ) : (
              <>
                <Download size={17} />
                <span>บันทึกรูปสลิป</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}