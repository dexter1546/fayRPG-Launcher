const fs = require('fs');
const path = require('path');
const { release } = require('../../package.json');

function identity(channel, packaged) {
    if (!['stable', 'beta', 'dev'].includes(channel)) throw new Error('Invalid release channel');
    const name = `fayRPG-${channel}${packaged ? '' : '-local'}`;
    return { channel, name, appId: `com.fayrpg.launcher.${channel}${packaged ? '' : '.local'}` };
}

// A telepítési mappa: C:\ProgramData\fayRPG (stable) / C:\ProgramData\fayRPG-<csatorna> (beta, dev).
// UGYANEZ legyen a native/bootstrap/fayrpg.cpp → g_installDir-ben!
function installRoot(channel = release.channel) {
    return path.join(process.env.ProgramData || 'C:\\ProgramData', channel === 'stable' ? 'fayRPG' : `fayRPG-${channel}`);
}

let paths = null;

function configure(app) {
    const details = identity(release.channel, app.isPackaged);
    const root = installRoot();
    // Kiadott build: minden a ProgramData-ban (beállítások, napló, képek). Fejlesztéskor marad az AppData,
    // hogy a dev futtatás ne keveredjen a telepített launcherrel.
    const profile = app.isPackaged ? path.join(root, 'data') : path.join(app.getPath('appData'), details.name);
    fs.mkdirSync(path.join(profile, 'chromium'), { recursive: true });
    app.setName(details.name);
    app.setPath('userData', profile);
    app.setPath('sessionData', path.join(profile, 'chromium'));
    paths = { root, profile, screenshots: app.isPackaged ? path.join(root, 'screenshots') : path.join(profile, 'screenshots') };
    return { ...details, profile, root, screenshots: paths.screenshots, bootstrapper: path.join(root, 'fayRPG.exe') };
}

module.exports = { configure, identity, installRoot, paths: () => paths };
