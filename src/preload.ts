import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("kavir", {
  call: (action: string, input: unknown) =>
    ipcRenderer.invoke("kavir", action, input),
});
