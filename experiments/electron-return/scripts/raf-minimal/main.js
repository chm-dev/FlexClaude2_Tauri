const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 800, height: 600, show: true });
  await w.loadURL('data:text/html,<body style="background:%23222">hello</body>');
  const r = await w.webContents.executeJavaScript(`new Promise((res)=>{let n=0,start=performance.now();function f(t){n++; if(t-start>3000) res({frames:n, elapsed:t-start, hidden:document.hidden}); else requestAnimationFrame(f);} requestAnimationFrame(f);})`);
  console.log('RAF_RESULT', JSON.stringify(r));
  app.quit();
});
