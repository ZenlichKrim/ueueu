import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApkSigner, SigningKey } from 'apk_sign_ts';

const [input, output, keyPath, certPath] = process.argv.slice(2);
if (!input || !output || !keyPath || !certPath) {
  console.error('Usage: node tools/sign_apk.mjs <unsigned.apk> <signed.apk> <private-key.pem> <certificate.pem>');
  process.exit(2);
}
if (!crypto.webcrypto?.subtle) throw new Error('Node.js WebCrypto is required');
const apk = new Uint8Array(fs.readFileSync(input));
const privateKey = fs.readFileSync(keyPath, 'utf8');
const certificate = fs.readFileSync(certPath, 'utf8');
const signer = new ApkSigner({
  signingKey: SigningKey.fromPEM(privateKey, certificate),
  digestAlgorithm: 'SHA-256',
});
const { signedApk, signatureSize } = await signer.sign(apk);
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, signedApk);
console.log(`APK подписан (v1/v2/v3), signing block ${signatureSize} bytes`);
