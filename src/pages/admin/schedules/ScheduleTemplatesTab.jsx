import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../../services/supabaseClient';
import { SHIFT_COLOR_PALETTE } from './scheduleHelpers';

export default function ScheduleTemplatesTab({
  selectedBranch,
  shiftTemplates,
  onReload
}) {
  const [newShift, setNewShift] = useState({
    shift_name: '',
    start_time: '08:00',
    end_time: '16:00'
  });
  const [savingShift, setSavingShift] = useState(false);

  const handleAddShiftTemplate = async (e) => {
    e.preventDefault();
    if (!newShift.shift_name.trim()) return;
    setSavingShift(true);
    try {
      const { error } = await supabase
        .from('shop_shifts')
        .insert([{
          shop_id: selectedBranch.id,
          shift_name: newShift.shift_name.trim(),
          start_time: newShift.start_time,
          end_time: newShift.end_time
        }]);
      if (error) throw error;

      setNewShift({ shift_name: '', start_time: '08:00', end_time: '16:00' });
      onReload();
    } catch (err) {
      alert('เพิ่มกะไม่สำเร็จ: ' + err.message);
    } finally {
      setSavingShift(false);
    }
  };

  const handleDeleteShiftTemplate = async (id, name) => {
    if (!window.confirm(`ต้องการลบแม่แบบกะ "${name}" ใช่หรือไม่?`)) return;
    try {
      const { error } = await supabase.from('shop_shifts').delete().eq('id', id);
      if (error) throw error;
      onReload();
    } catch (err) {
      alert('ลบไม่สำเร็จ: ' + err.message);
    }
  };

  return (
    <div className="w-full space-y-4 text-left">
      <div className="bg-white p-4 sm:p-6 rounded-3xl border border-gray-100 shadow-sm space-y-3.5">
        <h3 className="font-extrabold text-gray-800 text-sm sm:text-base flex items-center space-x-2">
          <Plus size={18} className="text-[#15803d] shrink-0" />
          <span>เพิ่มแม่แบบกะของร้าน</span>
        </h3>

        <form onSubmit={handleAddShiftTemplate} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs sm:text-sm">
          <div className="min-w-0">
            <label className="font-bold text-gray-700 block mb-1">ชื่อกะ *</label>
            <input
              type="text"
              placeholder="เช่น กะเช้า"
              value={newShift.shift_name}
              onChange={(e) => setNewShift({ ...newShift, shift_name: e.target.value })}
              className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:border-emerald-600 box-border"
              required
            />
          </div>
          <div className="min-w-0">
            <label className="font-bold text-gray-700 block mb-1">เวลาเข้างาน *</label>
            <input
              type="time"
              value={newShift.start_time}
              onChange={(e) => setNewShift({ ...newShift, start_time: e.target.value })}
              className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 font-mono font-bold text-center box-border appearance-none"
              required
            />
          </div>
          <div className="min-w-0">
            <label className="font-bold text-gray-700 block mb-1">เวลาออกงาน *</label>
            <input
              type="time"
              value={newShift.end_time}
              onChange={(e) => setNewShift({ ...newShift, end_time: e.target.value })}
              className="w-full max-w-full min-w-0 p-2.5 border rounded-xl bg-gray-50 font-mono font-bold text-center box-border appearance-none"
              required
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={savingShift}
              className="w-full py-3 bg-[#15803d] hover:bg-emerald-800 text-white font-bold rounded-2xl shadow-sm transition cursor-pointer"
            >
              {savingShift ? 'กำลังบันทึก...' : '+ เพิ่มแม่แบบกะ'}
            </button>
          </div>
        </form>
      </div>

      {shiftTemplates.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-3xl border border-gray-100 text-xs sm:text-sm text-gray-400">
          ยังไม่มีแม่แบบกะของร้าน เพิ่มแม่แบบกะด้านบนเพื่อเริ่มใช้งาน
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {shiftTemplates.map((st, idx) => {
            const pal = SHIFT_COLOR_PALETTE[idx % SHIFT_COLOR_PALETTE.length];
            return (
              <div
                key={st.id}
                className={`p-4 rounded-2xl border shadow-sm flex items-center justify-between gap-2 text-left ${pal.bgClass} ${pal.borderClass}`}
              >
                <div className="flex items-center space-x-3 min-w-0">
                  <span className={`w-3.5 h-3.5 rounded-full shrink-0 ${pal.dotClass}`} />
                  <div className="min-w-0">
                    <p className={`font-extrabold text-sm truncate ${pal.textClass}`}>{st.shift_name}</p>
                    <p className={`text-xs font-mono font-bold mt-0.5 ${pal.subTextClass}`}>
                      เวลา {st.start_time} - {st.end_time} น.
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => handleDeleteShiftTemplate(st.id, st.shift_name)}
                  title="ลบแม่แบบกะ"
                  className="w-9 h-9 bg-white/80 hover:bg-red-100 text-red-500 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}