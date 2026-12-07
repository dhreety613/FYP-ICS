import { newRun, resetBuffers, useStore } from "./store";
const sid = () => useStore.getState().sid;
const post = (url: string, body?: any) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sid: sid(), ...body }) }).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText); return r.json(); });
export const sim = {
  run: () => post("/api/sim/run"), pause: () => post("/api/sim/pause"), step: () => post("/api/sim/step"),
  speed: (v: number) => post("/api/sim/speed", { value: v }),
  reset: async (seed?: number) => { await post("/api/sim/reset", { seed: seed ?? Math.floor(Math.random() * 1000) }); resetBuffers(); newRun(); },
};
export const attacks = {
  trigger: (b: any) => post("/api/attacks", b), stop: (id: number) => fetch(`/api/attacks/${id}?sid=${sid()}`, { method: "DELETE" }).then((r) => r.json()),
  clear: () => post(`/api/attacks/clear?sid=${sid()}`),
};
export const layersApi = { set: (enabled: number[]) => post("/api/layers", { enabled }) };
export const ledgerApi = { act: (a: "tamper" | "repair" | "verify") => fetch(`/api/ledger/${a}?sid=${sid()}`, { method: "POST" }).then((r) => r.json()) };
