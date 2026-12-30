export type Send=(a:any)=>Promise<any>;
export function el<K extends keyof HTMLElementTagNameMap>(tag:K,text=''){
  const n=document.createElement(tag);n.textContent=text;return n;
}
function pageDialog(message:string,question:boolean){
  const dialog=el('dialog'),ok=el('button',question?'确认':'知道了');
  dialog.className='city-page-dialog';
  dialog.setAttribute('aria-label',question?'请确认':'提示');
  dialog.append(el('p',message));
  if(question){
    const cancel=el('button','取消');
    cancel.onclick=()=>dialog.close();
    dialog.append(cancel);
  }
  ok.onclick=()=>dialog.close('yes');
  dialog.append(ok);
  document.body.append(dialog);
  return new Promise<boolean>(resolve=>{
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='yes')};
    dialog.showModal();
  });
}
export const askPage=(message:string)=>pageDialog(message,true);
export const notifyPage=(message:string)=>pageDialog(message,false);
export function button(label:string,fn:()=>unknown,primary=false){
  const b=el('button',label);b.type='button';
  if(primary)b.className='dv-primary';
  b.onclick=async()=>{
    b.disabled=true;
    try{await fn()}catch(e){await notifyPage(e instanceof Error?e.message:String(e))}finally{b.disabled=false}
  };
  return b;
}
export function field(name:string,input:HTMLElement){
  const row=el('label',name);row.append(input);return row;
}
export function input(value:string|number='',min=0,max?:number,step=1){
  const n=el('input');
  if(typeof value==='number'){
    n.type='number';n.step=String(step);n.min=String(min);
    if(max!==undefined)n.max=String(max);
  }
  n.value=String(value);return n;
}
export function select(options:Record<string,string>,value=''){
  const n=el('select');
  for(const [key,label] of Object.entries(options))n.add(new Option(label,key));
  if(Object.hasOwn(options,value))n.value=value;
  return n;
}
export function group(name:string,open=false){
  const n=el('details');n.open=open;n.append(el('summary',name));return n;
}
export function fold(text:HTMLElement){
  text.classList.add('dv-body');text.tabIndex=0;
  const b=button('收起正文',()=>{text.hidden=!text.hidden;sync()});
  function sync(){
    b.textContent=text.hidden?'展开正文':'收起正文';
    b.setAttribute('aria-expanded',String(!text.hidden));
  }
  sync();return b;
}
export function panel(root:HTMLElement,send:Send,paint:(s:any,call:Send)=>void){
  let version=0;
  return async()=>{
    const id=++version;
    root.replaceChildren(el('p','正在打开…'));
    try{
      const s=await send({action:'state'});
      if(id!==version)return;
      const call:Send=async a=>{
        const value=await send({...a,owner:s.owner});
        if(id!==version)throw Error('页面已切换，请刷新');
        return value;
      };
      paint(s,call);
    }catch(e){if(id===version)root.textContent=String(e)}
  };
}
