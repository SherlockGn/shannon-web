import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
    root: resolve(__dirname),
    base: './',
    resolve: {
        alias: {
            '@shared': resolve(__dirname, '..', 'shared'),
            '@renderer': resolve(__dirname, 'src')
        }
    },
    plugins: [react()],
    build: {
        outDir: resolve(__dirname, '..', 'dist', 'public'),
        emptyOutDir: true,
        chunkSizeWarningLimit: 2000
    }
})
