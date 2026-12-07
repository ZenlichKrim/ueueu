const path = require('node:path');
module.exports = async () => {
  const {default: chromium, inflate}=require('@sparticuz/chromium');
  await chromium.executablePath();
  const main = require.resolve('@sparticuz/chromium');
  await inflate(path.resolve(path.dirname(main),'../bin/al2023.tar.br'));
};
