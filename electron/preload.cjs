const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("hiveDeck", {
  isElectron: true,
  platform: process.platform,
  opencodeStatus: () => ipcRenderer.invoke("opencode:status"),
  opencodeModels: () => ipcRenderer.invoke("opencode:models"),
  opencodeSessions: () => ipcRenderer.invoke("opencode:sessions"),
  runOpencode: (req) => ipcRenderer.invoke("opencode:run", req),
  abortOpencode: (runId) => ipcRenderer.invoke("opencode:abort", runId),
  onOpencodeEvent: (cb) => {
    const listener = (_e, payload) => cb(payload);
    ipcRenderer.on("opencode:event", listener);
    return () => ipcRenderer.removeListener("opencode:event", listener);
  },
  browserShow: (bounds) => ipcRenderer.invoke("browser:show", bounds),
  browserHide: () => ipcRenderer.invoke("browser:hide"),
  browserNavigate: (url) => ipcRenderer.invoke("browser:navigate", url),
  browserBack: () => ipcRenderer.invoke("browser:back"),
  browserForward: () => ipcRenderer.invoke("browser:forward"),
  browserReload: () => ipcRenderer.invoke("browser:reload"),
  browserToggleInspect: () => ipcRenderer.invoke("browser:toggleInspect"),
  browserGetPicked: () => ipcRenderer.invoke("browser:getPicked"),
  onBrowserState: (cb) => {
    const listener = (_e, state) => cb(state);
    ipcRenderer.on("browser:state", listener);
    return () => ipcRenderer.removeListener("browser:state", listener);
  },
});
