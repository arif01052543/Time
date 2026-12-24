import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://qhaijldijqberjtqqeha.supabase.co';
const supabaseAnonKey = 'sb_publishable_dQGbIPxI3zwDbIYkE4_C6A_Lvg1h7pB';

const SHOP_STORAGE_KEY = 'active_shop_id';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SESSION_KEYS = {
  admin: 'timetrack_admin_session_token',
  employee: 'timetrack_emp_session_token',
};

const LEGACY_AUTO_LOGIN_KEYS = {
  admin: 'timetrack_admin_auto_login',
  employee: 'timetrack_emp_auto_login',
};

// สำรองในหน่วยความจำกรณีเบราว์เซอร์ (เช่น Private Mode / LINE WebView) บล็อก Storage
let memoryShopId = '';
let isExplicitlyCleared = false;
const memorySessionTokens = {
  admin: '',
  employee: '',
};

const normalizeShopId = (value) => {
  const clean = value ? String(value).trim() : '';
  return clean && UUID_REGEX.test(clean) ? clean : '';
};

const safeGetStorage = (storage, key) => {
  try {
    return storage?.getItem(key) || '';
  } catch {
    return '';
  }
};

const safeSetStorage = (storage, key, value) => {
  try {
    if (!storage) return;
    if (value) storage.setItem(key, value);
    else storage.removeItem(key);
  } catch {}
};

// ฟังก์ชันตั้งค่า/ล้างรหัสร้านปัจจุบันสำหรับส่งไปกับ header x-shop-id
export const setActiveShopId = (shopId) => {
  const cleanId = normalizeShopId(shopId);
  memoryShopId = cleanId;
  isExplicitlyCleared = !cleanId;
  if (typeof window === 'undefined') return;

  safeSetStorage(window.sessionStorage, SHOP_STORAGE_KEY, cleanId);
  safeSetStorage(window.localStorage, SHOP_STORAGE_KEY, cleanId);
};

export const getActiveShopId = () => {
  // ถ้าสั่งล้างรหัสร้านไว้แล้ว (เช่น หน้า Super Admin / เลือกสาขา) ไม่ให้ดึงจาก localStorage หรือ URL กลับมาเอง
  if (isExplicitlyCleared) return '';
  if (typeof window === 'undefined') return memoryShopId;

  // 1. ดึงจาก sessionStorage -> หน่วยความจำของแท็บ -> localStorage (กันเปิดคนละร้านคนละแท็บปนกัน)
  const storedId = normalizeShopId(
    safeGetStorage(window.sessionStorage, SHOP_STORAGE_KEY) ||
      memoryShopId ||
      safeGetStorage(window.localStorage, SHOP_STORAGE_KEY)
  );
  if (storedId) return storedId;

  // 2. สำรอง: ดึงจาก URL (?shop=...) กรณีเปิดลิงก์สมัครพนักงานครั้งแรก (ยกเว้นหน้า ?super=1)
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('super') === '1') return '';
    const urlShopId = normalizeShopId(params.get('shop'));
    if (urlShopId) {
      setActiveShopId(urlShopId);
      return urlShopId;
    }
  } catch {}

  return '';
};

// ฟังก์ชันจัดการ Session Token (type: 'admin' | 'employee')
export const setSessionToken = (type, token, remember = true) => {
  const key = SESSION_KEYS[type];
  if (!key) return;
  const cleanToken = token ? String(token).trim() : '';
  memorySessionTokens[type] = cleanToken;

  if (typeof window === 'undefined') return;
  safeSetStorage(window.sessionStorage, key, cleanToken);
  if (cleanToken && remember) {
    safeSetStorage(window.localStorage, key, cleanToken);
  } else {
    safeSetStorage(window.localStorage, key, '');
  }
};

export const getSessionToken = (type) => {
  const key = SESSION_KEYS[type];
  if (!key) return '';
  if (typeof window === 'undefined') return memorySessionTokens[type] || '';

  return (
    safeGetStorage(window.sessionStorage, key) ||
    memorySessionTokens[type] ||
    safeGetStorage(window.localStorage, key) ||
    ''
  );
};

export const clearSessionToken = (type) => {
  setSessionToken(type, '', false);
  const legacyKey = LEGACY_AUTO_LOGIN_KEYS[type];
  if (typeof window !== 'undefined' && legacyKey) {
    safeSetStorage(window.localStorage, legacyKey, '');
  }
};

// ให้เวลานานขึ้นสำหรับคำสั่งเขียน/ลบ (เช่น บันทึกจ่ายเงินเดือนหรือส่งสลิป Base64) กันเน็ตช้าตัดก่อนได้รับผลตอบรับ
const getRequestTimeoutMs = (url, options = {}) => {
  const method = String(
    options.method || (typeof Request !== 'undefined' && url instanceof Request ? url.method : 'GET')
  ).toUpperCase();
  if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
    return 30000;
  }
  return 15000;
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false, // ปิดการเช็ก Auth Session ซ้ำซ้อนเพราะระบบใช้ Session Token + PIN เอง
    autoRefreshToken: false,
  },
  global: {
    fetch: (url, options = {}) => {
      const headers = new Headers(options.headers || {});
      const shopId = getActiveShopId();
      if (shopId) {
        headers.set('x-shop-id', shopId);
      }

      const controller = new AbortController();
      let onExternalAbort = null;

      // เชื่อม signal เดิมถ้ามีส่งเข้ามา (รองรับการยกเลิกเมื่อเปลี่ยนหน้าเร็วๆ)
      if (options.signal) {
        if (options.signal.aborted) {
          controller.abort();
        } else {
          onExternalAbort = () => controller.abort();
          options.signal.addEventListener('abort', onExternalAbort, { once: true });
        }
      }

      const timeoutId = !controller.signal.aborted
        ? setTimeout(() => controller.abort(), getRequestTimeoutMs(url, options))
        : null;

      const cleanup = () => {
        if (timeoutId !== null) clearTimeout(timeoutId);
        if (options.signal && onExternalAbort) {
          options.signal.removeEventListener('abort', onExternalAbort);
        }
      };

      try {
        return fetch(url, {
          ...options,
          headers,
          signal: controller.signal,
        }).finally(cleanup);
      } catch (err) {
        cleanup();
        throw err;
      }
    },
  },
});

export const revokeAndClearSession = async (type) => {
  const token = getSessionToken(type);
  clearSessionToken(type);
  if (!token) return;
  try {
    await supabase.rpc('logout_session', { p_session_token: token });
  } catch {}
};