// Fejlesztői indító (npm start). Az ELECTRON_RUN_AS_NODE változót törölni kell: ha pl. a VS Code-ból
// öröklődik, az Electron sima Node.js-ként futna, ablak nélkül.
const { spawn } = require('child_process');
const electron = require('electron'); // sima Node alatt az electron.exe útvonala

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electron, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 0));
