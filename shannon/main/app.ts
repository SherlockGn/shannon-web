declare const __SHANNON_VERSION__: string

export const app = {
    getVersion: (): string => __SHANNON_VERSION__,
    // The bundle's own folder: dist/ holds server.js, public/ and resources/.
    getAppPath: (): string => __dirname,
    isPackaged: false
}
