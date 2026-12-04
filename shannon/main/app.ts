export const app = {
    getName: (): string => 'Shannon',
    getVersion: (): string => process.env.SHANNON_VERSION ?? '0.0.0',
    getAppPath: (): string => process.env.SHANNON_APP_ROOT ?? process.cwd(),
    isPackaged: false
}
