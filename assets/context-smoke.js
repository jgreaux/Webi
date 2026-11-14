(function(){
 const d=document.querySelector('#context');
 const sidebar=document.querySelector('#sidebar');
 if(document.body.classList.contains('hidden')||getComputedStyle(sidebar).display==='none')return false;
 const fits=()=>{const r=d.getBoundingClientRect(),s=sidebar.getBoundingClientRect();const b=d.querySelector('button'),p=b.getBoundingClientRect();return d.open&&r.left>=s.left&&r.right<=s.right&&r.top>=0&&r.bottom<=innerHeight&&document.elementFromPoint(p.left+5,p.top+5)===b;};
 try{
  document.querySelector('#apps .row').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:16,clientY:120}));
  if(!fits()||Math.abs(d.getBoundingClientRect().top-120)>1)return false;
  sidebar.dispatchEvent(new MouseEvent('mouseleave'));
  window.render(state);
  if(document.body.classList.contains('hidden')||!fits())return false;
  d.close();
  document.querySelector('#apps .row').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:250,clientY:innerHeight-2}));
  if(!fits())return false;
  d.close();
  document.querySelector('#apps .entry').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'F10',shiftKey:true}));
  return fits();
 }finally{if(d.open)d.close();}
})()
