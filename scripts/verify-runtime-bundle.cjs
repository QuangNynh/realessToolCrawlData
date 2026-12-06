const path = require('node:path');
const { execFileSync } = require('node:child_process');

// Run with packaged Electron: Node itself cannot resolve modules inside app.asar.
function verifyRuntimeBundle(context) {
  if (context.electronPlatformName !== process.platform) return;
  const name = context.packager.appInfo.productFilename;
  const mac = context.electronPlatformName === 'darwin';
  const executable = mac
    ? path.join(context.appOutDir, `${name}.app`, 'Contents', 'MacOS', name)
    : path.join(context.appOutDir, `${name}.exe`);
  const resources = mac
    ? path.join(context.appOutDir, `${name}.app`, 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources');
  const script = `const {createRequire}=require('node:module');
    const load=createRequire(${JSON.stringify(path.join(resources, 'app.asar', 'package.json'))});
    for(const name of ['express','cors','axios','multer','sharp','call-bind-apply-helpers']) load(name);
    console.log('Verified packaged backend runtime dependencies.');`;
  execFileSync(executable, ['-e', script], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit', timeout: 30_000,
  });
}
module.exports = { verifyRuntimeBundle };
