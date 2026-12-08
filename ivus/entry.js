/* Static entry only. Accounts, clinical data and annotations live on the authenticated host. */
(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else{root.IVUSEntry=api;api.start(root.document,root);}
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const SCHEMA='ivus-public-entry-v1';
  const ORIGIN=/^https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com$/;
  const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
  function validateEndpoint(raw){
    if(!raw||Array.isArray(raw)||typeof raw!=='object'||raw.schema!==SCHEMA||!['online','offline'].includes(raw.status))throw Error('Invalid connection metadata.');
    const hasUrl=raw.url!==null&&raw.url!==undefined&&raw.url!=='';
    if(hasUrl&&(typeof raw.url!=='string'||!ORIGIN.test(raw.url)))throw Error('Invalid workspace address.');
    if(raw.status==='online'&&!hasUrl)throw Error('Missing workspace address.');
    let updatedAt=null;
    if(raw.updated_at!==null&&raw.updated_at!==undefined){
      if(typeof raw.updated_at!=='string'||!ISO.test(raw.updated_at)||!Number.isFinite(Date.parse(raw.updated_at)))throw Error('Invalid update time.');
      updatedAt=new Date(raw.updated_at).toISOString();
    }else if(raw.status==='online')throw Error('Missing update time.');
    return {status:raw.status,url:raw.status==='online'?raw.url:null,updated_at:updatedAt};
  }
  function viewModel(raw){
    const endpoint=validateEndpoint(raw);
    if(endpoint.status==='online')return {state:'online',title:'Workspace link available',detail:'Continue to the study platform to sign in.',href:endpoint.url+'/login',updated_at:endpoint.updated_at};
    return {state:'offline',title:'Workspace offline',detail:'The host connection is not available. Please try again later.',href:null,updated_at:endpoint.updated_at};
  }
  function start(document,environment){
    if(!document)return;
    const link=document.getElementById('openWorkspace'),status=document.getElementById('connectionState'),detail=document.getElementById('connectionDetail'),updated=document.getElementById('updatedAt'),refresh=document.getElementById('refreshLink');
    if(!link||!status||!detail||!updated||!refresh)return;
    const panel=status.closest('.connection-panel');let sequence=0,controller=null;
    function render(model){
      if(panel)panel.dataset.state=model.state;
      status.textContent=model.title;detail.textContent=model.detail;
      link.removeAttribute('href');link.setAttribute('aria-disabled','true');link.setAttribute('tabindex','-1');
      if(model.href){link.href=model.href;link.removeAttribute('aria-disabled');link.removeAttribute('tabindex');}
      updated.textContent=model.updated_at?'Connection address updated '+new Date(model.updated_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'';
    }
    link.addEventListener('click',event=>{if(!link.hasAttribute('href'))event.preventDefault();});
    async function load(){
      const current=++sequence;if(controller)controller.abort();const activeController=new environment.AbortController();controller=activeController;
      refresh.disabled=true;
      render({state:'loading',title:'Loading workspace link…',detail:'Checking the latest published address.',href:null,updated_at:null});
      const abort=environment.setTimeout(()=>activeController.abort(),8000);
      try{
        const endpointUrl=new environment.URL('endpoint.json',document.baseURI);endpointUrl.searchParams.set('v',String(Date.now()));
        const response=await environment.fetch(endpointUrl,{cache:'no-store',credentials:'omit',redirect:'error',signal:activeController.signal});
        if(!response.ok)throw Error('Connection metadata unavailable.');
        const raw=await response.json();const model=viewModel(raw);
        if(current===sequence)render(model);
      }catch(error){
        if(current===sequence)render({state:'error',title:'Connection link unavailable',detail:'Please refresh the link. If this continues, contact your study coordinator.',href:null,updated_at:null});
      }finally{
        environment.clearTimeout(abort);if(current===sequence)refresh.disabled=false;
      }
    }
    refresh.addEventListener('click',load);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')load();});
    environment.setInterval(()=>{if(document.visibilityState==='visible')load();},60000);
    load();
  }
  return {validateEndpoint,viewModel,start};
});
