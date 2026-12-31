const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("hiveDeck", {
  isElectron: true,
  platform: process.platform,
  opencodeStatus: () => ipcRenderer.invoke("opencode:status"),
  opencodeModels: () => ipcRenderer.invoke("opencode:models"),
  opencodeModelCatalog: () => ipcRenderer.invoke("opencode:modelCatalog"),
  opencodeSessions: () => ipcRenderer.invoke("opencode:sessions"),
  runOpencode: (req) => ipcRenderer.invoke("opencode:run", req),
  hostInfo: () => ipcRenderer.invoke("host:info"),
  hostOpenPath: (p) => ipcRenderer.invoke("host:openPath", p),
  gitDiffstat: (cwd) => ipcRenderer.invoke("git:diffstat", cwd),
  abortOpencode: (runId) => ipcRenderer.invoke("opencode:abort", runId),
  questionReply: (req) => ipcRenderer.invoke("opencode:questionReply", req),
  questionReject: (req) => ipcRenderer.invoke("opencode:questionReject", req),
  getPathForFile: (file) => webUtils.getPathForFile(file),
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
  browserExtractPrime: () => ipcRenderer.invoke("browser:extractPrime"),
  ensureNerveServer: () => ipcRenderer.invoke("nerve:ensure"),
  onBrowserState: (cb) => {
    const listener = (_e, state) => cb(state);
    ipcRenderer.on("browser:state", listener);
    return () => ipcRenderer.removeListener("browser:state", listener);
  },
});
