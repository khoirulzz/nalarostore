import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { PushSettings } from "../../../src/live/PushSettings";
import { PushController, type PushAdapter } from "../../../src/lib/push-controller";
import type { PushInstallation } from "../../../src/lib/push-contract";
import "../../../src/styles.css";
import "../../../src/live/live.css";

let state:PushInstallation|null=null;
let owner="fake-user";
let permission:NotificationPermission="default";
let support=true, fail=false;
const actions:string[]=[];
let generation=0;
const adapter:PushAdapter={
  uid:()=>owner, support:async()=>support, permission:()=>permission,
  requestPermission:async()=>{actions.push("permission");permission="granted";return permission;},
  read:async()=>state, write:async s=>{state=s;actions.push("gate:"+s.enabled);},
  changed:()=>window.dispatchEvent(new Event("nalaro-web-push-state")),
  registerToken:async()=>{actions.push("token");return "test-token".repeat(4);},
  registerRemote:async()=>{actions.push("register");if(fail)throw Error("network");},
  removeRemote:async()=>{actions.push("revoke");},
  deleteToken:async()=>{actions.push("delete");},
  closeNotifications:async()=>{actions.push("close");},
  withLock:async fn=>fn(),
  uuid:()=>`123e4567-e89b-42d3-a456-4266141740${String(++generation).padStart(2,"0")}`,
  now:Date.now,
};
const ctrl=new PushController(adapter);
Object.assign(window,{pushTest:{
  actions:()=>[...actions], state:()=>state,
  async switchAccount() { owner="fake-other";await ctrl.reconcileIdentity(owner); },
  setFail(value:boolean){fail=value;}, deny(){permission="denied";window.dispatchEvent(new Event("focus"));},
  setSupport(value:boolean){support=value;window.dispatchEvent(new Event("focus"));},
}});
function Fixture(){
  const [cap,setCap]=useState(true);
  return <main className="workspace-content"><button onClick={()=>setCap(v=>!v)}>Ubah ketersediaan server</button>
    <PushSettings controller={ctrl} capabilities={cap?{pushNotifications:true,pushVapidKey:"A".repeat(87)}:{pushNotifications:false}}/>
  </main>;
}
createRoot(document.querySelector("#root")!).render(<React.StrictMode><Fixture/></React.StrictMode>);
