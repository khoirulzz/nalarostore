import { describe, expect, it, vi } from "vitest";
import { PushController, type PushAdapter } from "../src/lib/push-controller";
import { matchesInstallation, parsePushEvent, pushDestination, pushInvalidates, validVapidKey, type PushInstallation } from "../src/lib/push-contract";

const vapid = "A".repeat(87);
const id = (n: number) => "123e4567-e89b-42d3-a456-4266141740" + String(n).padStart(2,"0");
const push = { installationId:id(1), eventId:id(2), audience:"seller", route:"orders", storeId:id(3),resourceId:id(4),link:"https://example.invalid/customer" };
function fixture() {
  let stored: PushInstallation | null = null, owner: string | null = "firebase-A", time = 10000, i=0;
  let permission: NotificationPermission = "default";
  const log: string[] = [];
  const adapter: PushAdapter = {
    uid: () => owner,
    support: async () => true,
    permission: () => permission,
    requestPermission: vi.fn(async () => { log.push("permission"); permission = "granted"; return permission; }),
    read: async () => stored,
    write: async state => { log.push("gate:"+state.enabled); stored = state; },
    changed: () => {},
    registerToken: vi.fn(async () => { log.push("token"); return "t".repeat(32); }),
    registerRemote: vi.fn(async () => { log.push("register"); expect(stored?.enabled).toBe(false); }),
    removeRemote: vi.fn(async () => { log.push("revoke:"+owner); expect(stored?.enabled).toBe(false); }),
    deleteToken: vi.fn(async () => { log.push("delete-token"); }),
    closeNotifications: vi.fn(async () => { log.push("close"); }),
    withLock: async fn => fn(),
    uuid: () => id(++i),
    now: () => time,
  };
  return { controller:new PushController(adapter), adapter, log, state:()=>stored, owner:(uid:string|null)=>{owner=uid;},
    changeTime:(now:number)=>{time=now;}, allow:(p:NotificationPermission)=>{permission=p;} };
}
describe("web push device lifecycle", () => {
  it("never requests permission on inspection or invalid configuration; enables only after deliberate permission, token and authenticated registration", async () => {
    const f=fixture();
    expect(await f.controller.current()).toBeNull();
    expect(f.adapter.requestPermission).not.toHaveBeenCalled();
    await expect(f.controller.enable("bad")).rejects.toThrow();
    expect(f.adapter.requestPermission).not.toHaveBeenCalled();
    await f.controller.enable(vapid);
    expect(f.log).toEqual(["permission","gate:false","token","register","gate:true"]);
    expect(f.state()).toEqual({uid:"firebase-A",installationId:id(1),enabled:true,lastSync:10000});
    expect(f.adapter.registerRemote).toHaveBeenCalledWith(id(1),"t".repeat(32));
    expect(JSON.stringify(f.state())).not.toContain("t".repeat(32));
  });
  it("keeps blocked permission and failed registration disabled, attempts cleanup on lost response", async () => {
    const f=fixture();
    f.allow("denied");
    await expect(f.controller.enable(vapid)).rejects.toThrow();
    expect(f.adapter.registerToken).not.toHaveBeenCalled();
    f.allow("granted");
    vi.mocked(f.adapter.registerRemote).mockRejectedValueOnce(new Error("lost response"));
    await expect(f.controller.enable(vapid)).rejects.toThrow("lost response");
    expect(f.state()?.enabled).toBe(false);
    expect(f.adapter.removeRemote).toHaveBeenCalledWith(id(1));
    expect(f.adapter.deleteToken).toHaveBeenCalled();
  });
  it("closes the local notification gate before server revoke and logout, even offline; rotates installation on later opt-in", async () => {
    const f=fixture();
    await f.controller.enable(vapid);
    vi.mocked(f.adapter.removeRemote).mockImplementationOnce(async () => {
      f.log.push("revoke:firebase-A");
      expect(f.state()?.enabled).toBe(false);
      throw new Error("offline");
    });
    await f.controller.disable();
    expect(f.state()?.enabled).toBe(false);
    expect(f.log.indexOf("gate:false", f.log.indexOf("gate:true"))).toBeLessThan(f.log.indexOf("revoke:firebase-A"));
    expect(f.adapter.deleteToken).toHaveBeenCalled();
    f.owner(null);
    await f.controller.reconcileIdentity(null);
    f.owner("firebase-A");
    await f.controller.enable(vapid);
    expect(f.state()?.installationId).toBe(id(2));
    expect(matchesInstallation(parsePushEvent(push)!,f.state())).toBe(false);
  });
  it("does not revoke another user's installation with the new account or implicitly re-register on identity switch", async () => {
    const f=fixture();
    await f.controller.enable(vapid);
    f.owner("firebase-B");
    await f.controller.reconcileIdentity("firebase-B");
    expect(f.state()?.enabled).toBe(false);
    expect(f.adapter.removeRemote).not.toHaveBeenCalled();
    expect(f.adapter.registerRemote).toHaveBeenCalledTimes(1);
    await f.controller.refresh(vapid);
    expect(f.adapter.registerRemote).toHaveBeenCalledTimes(1);
    await f.controller.enable(vapid);
    expect(f.state()?.uid).toBe("firebase-B");
    expect(f.state()?.installationId).toBe(id(2));
  });
  it("refreshes token only on an existing enabled installation and retains its ID", async () => {
    const f=fixture();
    await f.controller.enable(vapid);
    vi.mocked(f.adapter.registerRemote).mockImplementation(async () => { f.log.push("renew"); });
    await f.controller.refresh(vapid);
    expect(f.adapter.registerRemote).toHaveBeenCalledTimes(1);
    f.changeTime(10000+86400001);
    await f.controller.refresh(vapid);
    expect(f.adapter.registerRemote).toHaveBeenCalledTimes(2);
    expect(f.state()?.installationId).toBe(id(1));
    expect(f.state()?.lastSync).toBe(86410001);
    expect(f.adapter.requestPermission).toHaveBeenCalledTimes(1);
  });
});
describe("notification routing and local session boundary", () => {
  it("ignores supplied links, never navigates arbitrary routes, and requires valid payload identifiers", () => {
    const event=parsePushEvent(push)!;
    expect(event).not.toBeNull();
    expect(parsePushEvent({...push,title:"Pesanan baru"})?.title).toBe("Pesanan baru");
    expect(parsePushEvent({...push,title:"Alice, nomor kartu 12345"})?.title).toBe("Pembaruan pesanan");
    expect(pushDestination(event)).toBe("/app/orders?store="+id(3)+"&order="+id(4));
    expect(pushDestination(parsePushEvent({...push,audience:"buyer",route:"chat"})!)).toBe("/account?tab=chat");
    expect(pushDestination(parsePushEvent({...push,audience:"buyer"})!)).toBe("/account?tab=orders&order="+id(4));
    for(const bad of [{...push,installationId:"bad"},{...push,storeId:"../../"},
      {...push,route:"https://example.invalid"},{...push,audience:"buyer",route:"billing"}])
      expect(parsePushEvent(bad)).toBeNull();
    expect(validVapidKey(vapid)).toBe(true);
    expect(validVapidKey("short")).toBe(false);
  });
  it("invalidates only authorized UI route families with matching store/buyer audience", () => {
    const event=parsePushEvent(push)!;
    expect(pushInvalidates("/api/merchant/stores/"+id(3)+"/orders?page=1",event)).toBe(true);
    expect(pushInvalidates("/api/merchant/stores/"+id(3)+"/notifications",event)).toBe(true);
    expect(pushInvalidates("/api/merchant/stores/"+id(9)+"/orders",event)).toBe(false);
    expect(pushInvalidates("/api/customer/orders",event)).toBe(false);
    const buyer=parsePushEvent({...push,audience:"buyer"})!;
    expect(pushInvalidates("/api/push/inbox",buyer)).toBe(true);
    expect(pushInvalidates("/api/customer/orders?page=1",buyer)).toBe(true);
    expect(pushInvalidates("/api/merchant/stores/"+id(3)+"/orders",buyer)).toBe(false);
  });
});
