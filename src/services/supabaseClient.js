import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://qhaijldijqberjtqqeha.supabase.co';
const supabaseAnonKey = 'sb_publishable_dQGbIPxI3zwDbIYkE4_C6A_Lvg1h7pB';

// ฟังก์ชันตั้งค่า/ล้างรหัสร้านปัจจุบันสำหรับส่งยืนยันตัวตนกับ RLS
export const setActiveShopId = (shopId) => {
  const cleanId = shopId ? String(shopId).trim() : '';
  if (cleanId) {
    sessionStorage.setItem('active_shop_id', cleanId);
    localStorage.setItem('active_shop_id', cleanId);
  } else {
    sessionStorage.removeItem('active_shop_id');
    localStorage.removeItem('active_shop_id');
  }
};

export const getActiveShopId = () => {
  // 1. ดึงจาก sessionStorage หรือ localStorage
  const storedId =
    sessionStorage.getItem('active_shop_id') ||
    localStorage.getItem('active_shop_id');
  if (storedId) return storedId;

  // 2. สำรอง: ดึงจาก URL (?shop=...) ทันทีกรณีเปิดลิงก์สมัครพนักงานครั้งแรก
  if (typeof window !== 'undefined') {
    const urlShopId = new URLSearchParams(window.location.search).get('shop');
    if (urlShopId) {
      setActiveShopId(urlShopId);
      return urlShopId.trim();
    }
  }

  return '';
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false, // ปิดการเช็ก Auth Session ซ้ำซ้อนเพราะระบบใช้ PIN/เบอร์โทรล็อกอินเอง
    autoRefreshToken: false,
  },
  global: {
    fetch: (url, options = {}) => {
      const headers = new Headers(options.headers || {});
      const shopId = getActiveShopId();
      if (shopId) {
        headers.set('x-shop-id', shopId);
      }

      // ป้องกันค้างนานเกิน 12 วินาทีเวลาเน็ตสะดุด
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);

      // เชื่อม signal เดิมถ้ามีส่งเข้ามา (รองรับการยกเลิกเมื่อเปลี่ยนหน้าเร็วๆ)
      if (options.signal) {
        if (options.signal.aborted) {
          controller.abort();
        } else {
          options.signal.addEventListener('abort', () => controller.abort(), {
            once: true,
          });
        }
      }

      return fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      }).finally(() => clearTimeout(timeoutId));
    },
  },
});