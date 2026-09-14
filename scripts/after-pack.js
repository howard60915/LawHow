// Ad-hoc codesign so the arm64 binary launches without a certificate.
const { execFileSync } = require('child_process');
const path = require('path');
module.exports = async ({ appOutDir, packager }) => {
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
