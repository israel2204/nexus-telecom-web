import { writeFile } from 'node:fs/promises';
import { passwordHash, randomHex } from './server/auth.js';
import { email } from './server/validation.js';

try {
  const address = email(process.argv[2] ?? 'admin@example.com');
  const password = randomHex(24);
  const salt = randomHex(16);
  const hash = await passwordHash(password, salt);
  const config = 'NEXUS_LOCAL=1\nADMIN_ACCOUNTS=\'' +
    JSON.stringify([{ email: address, salt, hash }]) + '\'\n';
  await writeFile(new URL('.dev.vars', import.meta.url), config, {
    encoding: 'utf8', flag: 'wx', mode: 0o600
  });
  console.log('Correo: ' + address);
  console.log('Contraseña: ' + password);
} catch (error) {
  if (error.code === 'EEXIST') {
    console.error('Ya existe .dev.vars. Tu cuenta sigue configurada. Si necesitas otra contraseña, consulta la guía.');
  } else {
    console.error('No se pudo crear la cuenta. Uso: node Configurar-local.mjs admin@example.com');
  }
  process.exitCode = 1;
}
