/** /hud.html: the vehicle in a browser, live over /websocket/server. TP's page of this name needs scripts from other sites, and files that don't come with it. */
export const hudPage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Titan Planner HUD</title>
<style>body{margin:0;background:#101316;color:#fff;font:16px system-ui,sans-serif;height:100vh;display:grid;grid-template-rows:1fr auto}canvas{width:100%;height:100%;display:block;min-height:0}
dl{display:flex;flex-wrap:wrap;gap:8px 28px;margin:0;padding:12px 18px}dt{color:#b2b8bf;font-size:12px}dd{margin:0;font-size:20px;font-variant-numeric:tabular-nums}</style>
<canvas id="c" role="img" aria-label="Artificial horizon"></canvas><dl id="d"></dl><script>
const c=document.getElementById('c'),d=document.getElementById('d'),g=c.getContext('2d');let s;
const n=(v,p)=>Number(v||0).toFixed(p);
function draw(){const w=c.width=c.clientWidth*devicePixelRatio,h=c.height=c.clientHeight*devicePixelRatio,k=h/60;
g.fillStyle='#3a7bbf';g.fillRect(0,0,w,h);if(!s)return;
g.save();g.translate(w/2,h/2);g.rotate(-s.roll*Math.PI/180);g.translate(0,s.pitch*k);g.fillStyle='#6b4f2a';g.fillRect(-w*2,0,w*4,h*4);
g.strokeStyle='#fff';g.fillStyle='#fff';g.lineWidth=2;g.font=14*devicePixelRatio+'px system-ui';g.beginPath();g.moveTo(-w*2,0);g.lineTo(w*2,0);
for(let p=-90;p<=90;p+=10)if(p){const l=w/14;g.moveTo(-l,-p*k);g.lineTo(l,-p*k);g.fillText(p,l+6,-p*k+5)}g.stroke();g.restore();
g.strokeStyle='#ff4b3e';g.lineWidth=4;g.beginPath();g.moveTo(w/2-w/10,h/2);g.lineTo(w/2,h/2+8);g.lineTo(w/2+w/10,h/2);g.stroke()}
function show(){d.replaceChildren();for(const [t,v] of [['Mode',s.mode],['State',s.armed?'Armed':'Disarmed'],['Altitude',n(s.alt,1)+' m'],['Ground speed',n(s.groundspeed,1)+' m/s'],['Air speed',n(s.airspeed,1)+' m/s'],
['Heading',n(s.yaw,0)+'\\u00b0'],['Battery',n(s.battery_voltage,2)+' V, '+n(s.battery_remaining,0)+' %'],['Satellites',n(s.satcount,0)],['Position',n(s.lat,7)+', '+n(s.lng,7)],['Message',s.messageHigh||'']]){
const b=document.createElement('div'),x=document.createElement('dt'),y=document.createElement('dd');x.textContent=t;y.textContent=v;b.append(x,y);d.append(b)}}
function go(){const w=new WebSocket('ws://'+location.host+'/websocket/server');w.onmessage=e=>{const m=JSON.parse(e.data);if(!Array.isArray(m)){s=m;draw();show()}};w.onclose=()=>setTimeout(go,2000)}
addEventListener('resize',draw);draw();go()</script></html>`
