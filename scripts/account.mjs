import { email } from '../server/validation.js';
import { passwordHash, randomHex } from '../server/auth.js';

try {
  const address = email(process.argv[2]);
  const password = randomHex(24);
  const salt = randomHex(16);
  const hash = await passwordHash(password, salt);
  console.log('Contraseña para ' + address + ': ' + password);
  console.log('Registro para ADMIN_ACCOUNTS: ' + JSON.stringify({ email: address, salt, hash }));
} catch (error) {
  console.error('Uso: npm run account -- correo@ejemplo.com');
  process.exitCode = 1;
}
