import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService, type AuthenticatedDevice } from './auth.service.js';

export const AUTH_COOKIE = 'ng_token';
const IS_PUBLIC = 'isPublic';

/** Marks a route that does not need a device token (only pairing and health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const CurrentDevice = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<Request & { device?: AuthenticatedDevice }>().device,
);

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

export function tokenFromRequest(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
  return readCookie(req.headers.cookie, AUTH_COOKIE);
}

/** Global guard: every route needs a valid device token unless marked @Public(). */
@Injectable()
export class DeviceAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;
    const req = context.switchToHttp().getRequest<Request & { device?: AuthenticatedDevice }>();
    const device = await this.auth.authenticate(tokenFromRequest(req) ?? '');
    if (!device) throw new UnauthorizedException('Device not paired');
    req.device = device;
    return true;
  }
}
