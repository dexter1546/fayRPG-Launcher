// Biztonságos híd a felület (renderer) és a főfolyamat között: csak ezek a függvények érhetők el.
const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('launcher', {
    init: () => ipcRenderer.invoke('app:init'),
    play: () => ipcRenderer.invoke('game:play'),
    pair: (code) => ipcRenderer.invoke('auth:pair', code),

    installFiveM: () => ipcRenderer.invoke('fivem:install'),
    browseFiveM: () => ipcRenderer.invoke('fivem:browse'),
    resetFiveM: () => ipcRenderer.invoke('fivem:reset'),
    cacheSize: () => ipcRenderer.invoke('fivem:cacheSize'),
    clearCache: () => ipcRenderer.invoke('fivem:clearCache'),

    openFolder: (which) => ipcRenderer.invoke('app:openFolder', which),
    openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
    setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),
    acceptTerms: () => ipcRenderer.invoke('terms:accept'),
    refreshStatus: () => ipcRenderer.invoke('status:refresh'),
    refreshNews: () => ipcRenderer.invoke('news:refresh'),
    checkUpdate: () => ipcRenderer.invoke('update:check'),
    installUpdate: () => ipcRenderer.invoke('update:install'),

    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close'),

    onStatus: listen('status'),
    onNews: listen('news'),
    onGame: listen('game'),
    onLaunch: listen('launch'),
    onFivem: listen('fivem'),
    onInstall: listen('install'),
    onUpdate: listen('update'),
    onSerial: listen('serial'),
    onIdentity: listen('identity'),
    onAuth: listen('auth'),
    onIntegrity: listen('integrity'),
    onGuard: listen('guard'),
    onCheck: listen('check'),
    onWindow: listen('window'),
});
