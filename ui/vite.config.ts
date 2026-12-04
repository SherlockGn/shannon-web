import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * The browser UI.
 *
 * The same renderer the desktop app ships, built for a browser instead: the
 * page is served by the backend over HTTP, so the only difference is where
 * the files come from and that the base is relative.
 *
 * `@shared` is declared here because the domain types and helpers in
 * `ui/shared` are imported from the renderer as well as from the backend, and
 * without it those imports climb out of a feature folder.
 */
export default defineConfig({
    root: resolve(__dirname),
    base: './',
    resolve: {
        alias: {
            '@shared': resolve(__dirname, 'shared'),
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
