import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Model } from 'mongoose';
import { InjectConfig } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { sha256 } from '../common/hash.js';
import { Device } from '../database/schemas/device.schema.js';

export interface AuthenticatedDevice {
  id: string;
  name: string;
}

/**
 * Device tokens: a device pairs once with PAIRING_SECRET and gets a random
 * token. Only the SHA-256 of the token is stored.
 */
@Injectable()
export class AuthService {
  private readonly lastSeenWrites = new Map<string, number>();

  constructor(
    @InjectModel(Device.name) private readonly devices: Model<Device>,
    @InjectConfig() private readonly config: AppConfig,
  ) {}

  verifyPairingSecret(secret: string): boolean {
    const a = Buffer.from(sha256(secret), 'hex');
    const b = Buffer.from(sha256(this.config.pairingSecret), 'hex');
    return timingSafeEqual(a, b);
  }

  async pair(secret: string, name: string): Promise<{ token: string; device: AuthenticatedDevice }> {
    if (!this.verifyPairingSecret(secret)) throw new UnauthorizedException('Invalid pairing secret');
    return this.createDevice(name);
  }

  async createDevice(name: string): Promise<{ token: string; device: AuthenticatedDevice }> {
    const token = randomBytes(32).toString('base64url');
    const doc = await this.devices.create({ name: name.trim() || 'Device', tokenHash: sha256(token), lastSeenAt: new Date() });
    return { token, device: { id: String(doc._id), name: doc.name } };
  }

  async authenticate(token: string): Promise<AuthenticatedDevice | null> {
    if (!token) return null;
    const doc = await this.devices.findOne({ tokenHash: sha256(token) }, { name: 1 }).lean();
    if (!doc) return null;
    const id = String(doc._id);
    const now = Date.now();
    if (now - (this.lastSeenWrites.get(id) ?? 0) > 5 * 60_000) {
      this.lastSeenWrites.set(id, now);
      void this.devices.updateOne({ _id: doc._id }, { $set: { lastSeenAt: new Date() } }).exec();
    }
    return { id, name: doc.name };
  }

  async list() {
    const docs = await this.devices.find({}, { tokenHash: 0 }).sort({ createdAt: -1 }).lean();
    return docs.map((d) => ({ id: String(d._id), name: d.name, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt }));
  }

  async revoke(id: string): Promise<void> {
    const result = await this.devices.deleteOne({ _id: id });
    if (!result.deletedCount) throw new NotFoundException('Device not found');
  }
}
