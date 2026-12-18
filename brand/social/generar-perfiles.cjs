(async()=>{
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const R=require('node:path').resolve(__dirname,'../..')+'/', OUT=process.argv[2];
const b64=p=>'data:image/png;base64,'+readFileSync(R+p).toString('base64');
const seal=readFileSync(R+'public/favicon.svg','utf8').replace('<svg ','<svg width="100%" height="100%" ');
const carto=(img,bg,s,cx,cy,extra='')=>`<div style="position:absolute;inset:0;background:${bg}">${extra}
 <img src="${b64('brand/carto-chan/'+img+'.png')}" style="position:absolute;width:${1024*s}px;left:${512-cx*s}px;top:${430-cy*s}px"></div>`;
const opts={
 'nipomapa-perfil-1-sello': `<div style="position:absolute;inset:0;background:#f4efe6;display:grid;place-items:center"><div style="width:560px;height:560px">${seal}</div></div>`,
 'nipomapa-perfil-2-carto-washi': carto('neutral','#f4efe6',1.1,520,350,
   `<div style="position:absolute;left:112px;top:112px;width:800px;height:800px;border-radius:50%;background:#fbf8f2;box-shadow:0 0 0 14px #c8102e"></div>`),
 'nipomapa-perfil-3-carto-indigo': carto('happy','radial-gradient(circle at 50% 42%,#2b6396 0%,#1f4e79 55%,#163a5b 100%)',1.02,529,350),
};
const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1024,height:1024},deviceScaleFactor:1});
for(const [n,h] of Object.entries(opts)){
 await p.setContent(`<html><body style="margin:0">${`<div style="position:relative;width:1024px;height:1024px;overflow:hidden">${h}</div>`}</body></html>`);
 await p.waitForTimeout(200);
 await p.screenshot({path:`${OUT}/${n}.png`,clip:{x:0,y:0,width:1024,height:1024}});
}
await b.close();
})();
