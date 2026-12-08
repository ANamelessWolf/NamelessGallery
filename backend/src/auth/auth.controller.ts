import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AUTH_COOKIE, CurrentDevice, Public, tokenFromRequest } from './auth.guard.js';
import { AuthService, type AuthenticatedDevice } from './auth.service.js';
import { PairingRateLimiter } from './pairing-rate-limiter.js';

const pairSchema = z.object({
  secret: z.string().min(1).max(500),
  name: z.string().trim().min(1).max(100),
  /** Web clients get an HttpOnly cookie so <img> and <video> tags work. */
  cookie: z.boolean().optional(),
});
type PairBody = z.infer<typeof pairSchema>;

const createDeviceSchema = z.object({ name: z.string().trim().min(1).max(100) });
type CreateDeviceBody = z.infer<typeof createDeviceSchema>;

function setAuthCookie(req: Request, res: Response, token: string) {
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure,
    path: '/',
    maxAge: 365 * 24 * 3600 * 1000,
  });
}

@Controller('auth')
export class AuthController {
  private readonly limiter = new PairingRateLimiter();

  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('pair')
  @HttpCode(200)
  async pair(@Body({ schema: pairSchema }) body: PairBody, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.limiter.check(req.ip ?? 'unknown');
    const { token, device } = await this.auth.pair(body.secret, body.name);
    if (body.cookie) setAuthCookie(req, res, token);
    return { token, device };
  }

  @Get('me')
  me(@CurrentDevice() device: AuthenticatedDevice) {
    return device;
  }

  /** Creates a token for another device (e.g. shown as a QR code for the Android app). */
  @Post('devices')
  async createDevice(@Body({ schema: createDeviceSchema }) body: CreateDeviceBody) {
    return this.auth.createDevice(body.name);
  }

  @Get('devices')
  list() {
    return this.auth.list();
  }

  @Delete('devices/:id')
  @HttpCode(204)
  async revoke(@Param('id', { schema: z.string().regex(/^[a-f0-9]{24}$/) }) id: string) {
    await this.auth.revoke(id);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = tokenFromRequest(req);
    const device = token ? await this.auth.authenticate(token) : null;
    if (device) await this.auth.revoke(device.id);
    res.clearCookie(AUTH_COOKIE, { path: '/' });
  }
}
