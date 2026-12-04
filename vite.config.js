import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        cleanupOutdatedCaches: true, // ล้างแคชเวอร์ชันเก่าทิ้งอัตโนมัติ
        skipWaiting: true,           // ข้ามการรอปิดแอป ติดตั้งเวอร์ชันใหม่ทันที
        clientsClaim: true,          // ควบคุมหน้าจอที่เปิดอยู่ทันทีหลังอัปเดต
      },
      manifest: {
        name: 'Time Track',
        short_name: 'TimeTrack',
        description: 'ระบบลงเวลาเข้า-ออกงานพนักงาน',
        theme_color: '#15803d',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ]
});