// Stamped by build.mjs.
declare const __SHANNON_VERSION__: string
declare const __SHANNON_COMMIT__: string
declare const __SHANNON_BUILT_AT__: number
declare const __SHANNON_REPO__: string

export const app = {
    getVersion: (): string => __SHANNON_VERSION__,
    /** The commit this build was made from; empty when it could not be told. */
    getCommit: (): string => __SHANNON_COMMIT__,
    /** When this build was made, in milliseconds since the epoch. */
    getBuiltAt: (): number => __SHANNON_BUILT_AT__,
    /** owner/name on GitHub, where the latest release is looked for. */
    getRepo: (): string => __SHANNON_REPO__,
    // The bundle's own folder: dist/ holds server.js, public/ and resources/.
    getAppPath: (): string => __dirname,
    isPackaged: false
}
