const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("outreachForge", {
  getSessionConfig: () => ipcRenderer.invoke("session:getConfig"),
  copyToClipboard: (text) => ipcRenderer.invoke("clipboard:writeText", text),
  openExternal: (url) => ipcRenderer.invoke("shell:openExternal", url),
  saveSecret: (key, value) => ipcRenderer.invoke("secrets:save", { key, value }),
  getSecretKeys: () => ipcRenderer.invoke("secrets:listKeys"),
});
