// The app's version, from package.json. Vite writes it in when the pages are built (vite.config.ts),
// so it is part of the app's own code: nothing is asked for or read while the app runs.
declare const __APP_VERSION__: string;

export const APP_VERSION: string = __APP_VERSION__;
