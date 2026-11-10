import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

/**
 * Tauri 2 前端构建。
 *
 * - 入口是工程根 index.html（官方布局），源码在 src/（整体复刻 megalith renderer）
 * - dev server 固定 1420 / 127.0.0.1，与 tauri.conf.json > build.devUrl 一致；
 *   用显式 IPv4 避免 localhost 被解析成 ::1 时连不上
 * - build 产出隔离的 dist/，frontendDist 指向它（不能指向工程根，否则会递归嵌入 target/）
 * - clearScreen: false：Tauri CLI 会把 Rust 编译日志混在同一个终端里
 */
export default defineConfig({
  plugins: [solid()],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: {
      // src-tauri/target 下的 DLL/PDB 会被 cargo 锁定（Windows 上 watch 报 EBUSY 刷屏），
      // 且它们本就不是前端热更新的输入，直接不监视
      ignored: ['**/src-tauri/target/**', '**/dist/**']
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false
  }
})
