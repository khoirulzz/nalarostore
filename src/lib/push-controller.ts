import { type PushInstallation, validVapidKey } from "./push-contract";

export interface PushAdapter {
  uid(): string | null;
  support(): Promise<boolean>;
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  read(): Promise<PushInstallation | null>;
  write(state: PushInstallation): Promise<void>;
  changed(): void;
  registerToken(vapidKey: string): Promise<string>;
  registerRemote(installationId: string, token: string): Promise<void>;
  removeRemote(installationId: string): Promise<void>;
  deleteToken(): Promise<void>;
  closeNotifications(): Promise<void>;
  withLock<T>(fn: () => Promise<T>): Promise<T>;
  uuid(): string;
  now(): number;
}
export class PushController {
  constructor(readonly adapter: PushAdapter) {}
  async current(): Promise<PushInstallation | null> { return this.adapter.read(); }

  /** Call directly from a genuine click; request the browser prompt before awaiting other work. */
  async enable(vapidKey: string): Promise<void> {
    const a = this.adapter, uid = a.uid();
    if (!uid || !validVapidKey(vapidKey)) throw new Error("Notifikasi belum tersedia.");
    if (a.permission() === "default" && await a.requestPermission() !== "granted")
      throw new Error("Izin notifikasi belum diberikan.");
    if (a.permission() !== "granted")
      throw new Error("Izinkan notifikasi di pengaturan situs pada browser terlebih dahulu.");
    await a.withLock(async () => {
      if (a.uid() !== uid || !await a.support()) throw new Error("Notifikasi tidak dapat diaktifkan.");
      const existing = await a.read();
      // Never silently move a device subscription to another account.
      if (existing?.enabled && existing.uid === uid) return;
      if (existing) await this.disableInside(existing);
      const install: PushInstallation = { uid, installationId: a.uuid(), enabled: false, lastSync: 0 };
      await a.write(install);
      a.changed();
      try {
        const token = await a.registerToken(vapidKey);
        if (a.uid() !== uid || a.permission() !== "granted") throw new Error("Akun atau izin berubah.");
        await a.registerRemote(install.installationId, token);
        if (a.uid() !== uid || a.permission() !== "granted") throw new Error("Akun atau izin berubah.");
        await a.write({ ...install, enabled: true, lastSync: a.now() });
      } catch (error) {
        // A lost registration response may conceal success; suppress locally and
        // try both server and Firebase revocation before surfacing the error.
        await this.disableInside(install);
        throw error;
      } finally { a.changed(); }
    });
  }

  async disable(): Promise<void> {
    await this.adapter.withLock(async () => {
      const install = await this.adapter.read();
      if (install) await this.disableInside(install);
    });
  }

  // Local gate must close first. Server revocation uses the logged-in identity,
  // and Firebase revocation is a secondary safeguard if network/API fails.
  private async disableInside(install: PushInstallation) {
    const a = this.adapter;
    await a.write({ ...install, enabled: false });
    a.changed();
    const jobs: Promise<unknown>[] = [a.closeNotifications(), a.deleteToken()];
    if (install.uid === a.uid()) jobs.push(a.removeRemote(install.installationId));
    await Promise.allSettled(jobs);
  }

  async reconcileIdentity(uid: string | null): Promise<void> {
    const a = this.adapter;
    await a.withLock(async () => {
      const state = await a.read();
      if (state?.enabled && (state.uid !== uid || a.permission() !== "granted"))
        await this.disableInside(state);
    });
  }

  /** Recover rotated tokens on later visits; never request permission or opt in implicitly. */
  async refresh(vapidKey: string): Promise<void> {
    const a = this.adapter;
    if (!validVapidKey(vapidKey) || a.permission() !== "granted") return;
    await a.withLock(async () => {
      const state = await a.read(), uid = a.uid();
      if (!state?.enabled || !uid || state.uid !== uid ||
          a.now() - state.lastSync < 24 * 60 * 60 * 1000) return;
      const token = await a.registerToken(vapidKey);
      if (a.uid() !== uid || a.permission() !== "granted") {
        await this.disableInside(state); return;
      }
      await a.registerRemote(state.installationId, token);
      if (a.uid() !== uid || a.permission() !== "granted") {
        await this.disableInside(state); return;
      }
      await a.write({ ...state, lastSync: a.now() });
      a.changed();
    });
  }
}
