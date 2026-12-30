import {crc32} from 'node:zlib';

export const manifest={
  manifest_version:3,name:'城市生活 · 复制送读',version:'1.0.0',incognito:'not_allowed',
  permissions:['activeTab','scripting'],action:{default_popup:'popup.html'}
};
const files={
  'manifest.json':JSON.stringify(manifest,null,2),
  'popup.html':'<!doctype html><meta charset="utf-8"><body style="width:240px"><button>复制当前页面网址</button><p>粘贴到虚拟手机的「开放阅读」送读。请勿分享私密页面。</p><script src="popup.js"></script>',
  'popup.js':String.raw`document.querySelector('button').onclick=async()=>{
    const p=document.querySelector('p');
    try{
      const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
      if(tab.incognito||!tab.url.startsWith('https://'))throw Error();
      const url=new URL(tab.url);
      if(url.username||url.password)throw Error();
      url.hash='';
      await navigator.clipboard.writeText(url.href);
      p.textContent='已复制。请在开放阅读中粘贴网址。';
    }catch{p.textContent='无法复制，请确认是普通 HTTPS 页面。'}
  };`
};

// ZIP store method, three static ASCII file names. No listener or pairing secret.
export function edgeZip(){
  const local:Buffer[]=[],central:Buffer[]=[];
  let offset=0;
  for(const [key,content] of Object.entries(files)){
    const name=Buffer.from(key),body=Buffer.from(content);
    const h=Buffer.alloc(30),c=Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(33,12);
    h.writeUInt32LE(crc32(body),14);h.writeUInt32LE(body.length,18);h.writeUInt32LE(body.length,22);
    h.writeUInt16LE(name.length,26);
    c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);h.copy(c,6,4);c.writeUInt32LE(offset,42);
    local.push(h,name,body);central.push(c,name);
    offset+=h.length+name.length+body.length;
  }
  const end=Buffer.alloc(22),index=Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);
  for(const at of [8,10])end.writeUInt16LE(Object.keys(files).length,at);
  end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,index,end]).toString('base64');
}
