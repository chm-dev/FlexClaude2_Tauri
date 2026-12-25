const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ x: 0, y: 0, width: 2560, height: 720, show: false, frame: false, transparent: false, backgroundColor: '#1a181a', skipTaskbar: true, resizable: false, maximizable: false, fullscreenable: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  await w.loadURL('data:text/html,<body style="background:%23222">hello</body>');
  w.show(); w.focus();
  await new Promise(r => setTimeout(r, 1500));
  const r = await w.webContents.executeJavaScript(`new Promise((res)=>{let n=0,start=performance.now();function f(t){n++; if(t-start>3000) res({frames:n, elapsed:t-start, hidden:document.hidden}); else requestAnimationFrame(f);} requestAnimationFrame(f);})`);
  console.log('RAF_RESULT2', JSON.stringify(r));
  app.quit();
});
