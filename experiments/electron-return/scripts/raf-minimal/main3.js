const { app, BrowserWindow } = require('electron');
const N = Number(process.env.CANVASES || '8');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ x: 0, y: 0, width: 2560, height: 720, show: true, frame: false, skipTaskbar: true, resizable: false, webPreferences: { backgroundThrottling: false } });
  await w.loadURL('data:text/html,<body style="background:%23222">' + '<canvas id="c"></canvas>'.repeat(N) + '</body>');
  await w.webContents.executeJavaScript(`(()=>{const cs=[...document.querySelectorAll('canvas')]; for(const c of cs){c.width=800;c.height=400; const gl=c.getContext('webgl2')||c.getContext('webgl'); if(gl){gl.clearColor(0.2,0.2,0.2,1);gl.clear(gl.COLOR_BUFFER_BIT);}} return cs.length;})()`);
  const r = await w.webContents.executeJavaScript(`new Promise((res)=>{let n=0,start=performance.now();function f(t){n++; if(t-start>3000) res({frames:n, elapsed:t-start, hidden:document.hidden}); else requestAnimationFrame(f);} requestAnimationFrame(f);})`);
  console.log('RAF_RESULT3 canvases=' + N, JSON.stringify(r));
  app.quit();
});
