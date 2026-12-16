import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
const parameters = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 ** 2 };
const keyLength = 64;
export const dummyHash = [Buffer.alloc(16).toString('hex'), Buffer.alloc(keyLength).toString('hex')].join(':');

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, parameters, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return [salt.toString('hex'), key.toString('hex')].join(':');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  const actual = await derive(password, Buffer.from(salt, 'hex'));
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
}
