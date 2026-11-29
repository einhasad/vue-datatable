import { defineConfig } from 'vite'
import { resolve } from 'path'

export default defineConfig({
  publicDir: false,
  build: {
    lib: {
      entry: resolve(__dirname, 'src/testing/index.ts'),
      fileName: (format) => format === 'es' ? 'testing.js' : 'testing.cjs',
      formats: ['es', 'cjs']
    },
    rollupOptions: {
      external: ['vue'],
      output: { exports: 'named' }
    },
    sourcemap: true,
    target: 'es2020',
    emptyOutDir: false
  }
})
