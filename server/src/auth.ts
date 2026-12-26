import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import type { Role, User } from '../../shared/types.js';
import type { Db } from './db.js';
import { HttpError, fields, text } from './http.js';
import { RateLimiter } from './ratelimit.js';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const actual = await scryptAsync(password, Buffer.from(salt, 'hex'), 64);
  // Constant-time comparison, so response timing leaks nothing about the hash.
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
}

export interface AuthUser {
  id: number;
  name: string;
  role: Role;
}

export class Auth {
  constructor(private secret: string) {}

  sign(user: User): string {
    return jwt.sign({ name: user.name, role: user.role }, this.secret, { subject: String(user.id), expiresIn: '7d' });
  }

  /** The signed-in user, or null. The role comes from the signed token, never from the request body. */
  optional(request: FastifyRequest): AuthUser | null {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) return null;
    try {
      const claims = jwt.verify(header.slice(7), this.secret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      return { id: Number(claims.sub), name: claims.name, role: claims.role };
    } catch {
      return null;
    }
  }

  user(request: FastifyRequest): AuthUser {
    const user = this.optional(request);
    if (!user) throw new HttpError(401, 'Sign in to do this', 'UNAUTHENTICATED');
    return user;
  }

  admin(request: FastifyRequest): AuthUser {
    const user = this.user(request);
    if (user.role !== 'admin') throw new HttpError(403, 'Admins only', 'FORBIDDEN');
    return user;
  }
}

interface UserRow extends User {
  password_hash: string;
}

/** Creates the admin account from environment variables. Signup can never create one. */
export async function seedAdmin(db: Db, email: string | null, password: string | null): Promise<void> {
  if (!email || !password) return;
  await db.query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Admin', $2, 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash`,
    [email.toLowerCase(), await hashPassword(password)],
  );
}

export function authRoutes(app: FastifyInstance, db: Db, auth: Auth): void {
  // Only failed logins count, so many users behind one address are not locked out.
  const failures = new RateLimiter(10, 60_000);
  const session = ({ id, email, name, role }: User) => {
    const user = { id, email, name, role };
    return { token: auth.sign(user), user };
  };

  app.post('/api/auth/signup', async (request, reply) => {
    const body = fields(request.body);
    const email = text(body.email, 'email', 3, 254).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address');
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 6 || password.length > 200) throw new HttpError(400, 'password must be 6 to 200 characters');
    const name = text(body.name, 'name', 1, 40);

    const rows = await db.query<User>(
      `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id, email, name, role`,
      [email, name, await hashPassword(password)],
    );
    if (!rows[0]) throw new HttpError(409, 'That email is already registered', 'EMAIL_TAKEN');
    reply.code(201);
    return session(rows[0]);
  });

  app.post('/api/auth/login', async (request) => {
    const body = fields(request.body);
    const email = text(body.email, 'email', 1, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    if (failures.blocked(email)) throw new HttpError(429, 'Too many failed attempts. Try again in a minute.');

    const [row] = await db.query<UserRow>(
      'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
      [email],
    );
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      failures.hit(email);
      // Same message for both cases, so nobody can discover which emails exist.
      throw new HttpError(401, 'Wrong email or password', 'BAD_CREDENTIALS');
    }
    return session(row);
  });
}
