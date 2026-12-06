const { verifyRuntimeBundle } = require('./verify-runtime-bundle.cjs');
const { verifyWindowsBundle } = require('./verify-windows-bundle.cjs');
const { verifyMacBundle } = require('./verify-mac-bundle.cjs');
module.exports = async context => {
  verifyRuntimeBundle(context);
  if (context.electronPlatformName === 'win32') verifyWindowsBundle(context.appOutDir);
  if (context.electronPlatformName === 'darwin') verifyMacBundle(context.appOutDir);
};
