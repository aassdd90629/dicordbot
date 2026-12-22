const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('botApi', {
    getStatus: () => ipcRenderer.invoke('bot:getStatus'),
    getLogs: () => ipcRenderer.invoke('bot:getLogs'),
    clearLogs: () => ipcRenderer.invoke('bot:clearLogs'),
    openLogsFolder: () => ipcRenderer.invoke('logs:openFolder'),
    startBot: () => ipcRenderer.invoke('bot:start'),
    stopBot: () => ipcRenderer.invoke('bot:stop'),
    restartBot: () => ipcRenderer.invoke('bot:restart'),
    deployCommands: () => ipcRenderer.invoke('bot:deploy'),
    testNotify: payload => ipcRenderer.invoke('bot:testNotify', payload),
    testGas: () => ipcRenderer.invoke('bot:testGas'),
    fetchSchedule: () => ipcRenderer.invoke('schedule:fetch'),
    getScheduleNotes: () => ipcRenderer.invoke('schedule:getNotes'),
    saveScheduleNote: payload => ipcRenderer.invoke('schedule:saveNote', payload),
    getConfig: () => ipcRenderer.invoke('config:get'),
    importEnvFile: () => ipcRenderer.invoke('config:importEnvFile'),
    saveConfig: payload => ipcRenderer.invoke('config:save', payload),
    openExternal: url => ipcRenderer.invoke('shell:openExternal', url),
    onStatus: callback => subscribe('bot:status', callback),
    onLog: callback => subscribe('bot:log', callback),
    onLogsCleared: callback => subscribe('bot:logs-cleared', callback),
});
