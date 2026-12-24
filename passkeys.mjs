import {startRegistration,startAuthentication} from '@simplewebauthn/browser';

const ui=id=>document.getElementById('passkey-'+id);
let busy=false;
async function api(path,body){
  const response=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const value=await response.json();
  if(!response.ok) throw new Error(value.error);
  return value;
}
function listItem(text){
  const item=document.createElement('li');
  item.textContent=text;
  return item;
}
async function update(){
  const {account}=await api('session');
  ui('account').hidden=!account;
  ui('label-field').hidden=!!account;
  ui('register').elements.label.required=!account;
  ui('register-button').textContent=account?'추가 패스키 등록':'첫 패스키 등록';
  ui('login').hidden=!!account;
  ui('logout').hidden=!account;
  ui('list').replaceChildren();
  ui('notes').replaceChildren();
  if(!account) return;
  ui('account-title').textContent=account.label+' 계정';
  const [{keys},{notes}]=await Promise.all([api('passkeys'),api('private')]);
  for(const key of keys){
    const date=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium'}).format(key.created);
    const item=listItem(key.name+' · '+date+' ');
    const button=document.createElement('button');
    button.className='btn';button.type='button';button.textContent='삭제';
    button.disabled=keys.length<2;
    button.setAttribute('aria-label',key.name+' 삭제');
    button.onclick=()=>perform(async()=>{
      if(!confirm(key.name+' 패스키를 이 사이트에서 삭제할까요?')) return;
      await api('passkeys/delete',{id:key.id});
      await update();
      ui('status').textContent='패스키를 삭제했어요.';
    });
    item.append(button);ui('list').append(item);
  }
  for(const note of notes) ui('notes').append(listItem(note.topic+' · '+note.body));
}
async function perform(action){
  if(busy) return;
  busy=true;ui('status').textContent='';
  try{await action();}
  catch(error){
    ui('status').textContent=error.name==='NotAllowedError'||error.name==='AbortError'
      ?'패스키 요청을 취소했거나 인증 시간이 지났어요. 다시 시도할 수 있어요.'
      :error.message;
  }finally{busy=false;}
}
ui('register').onsubmit=event=>{
  event.preventDefault();
  const {label,keyName}=Object.fromEntries(new FormData(event.currentTarget));
  perform(async()=>{
    const {id,options}=await api('register/options',{label});
    const response=await startRegistration({optionsJSON:options});
    await api('register/verify',{id,name:keyName,response});
    ui('register').elements.keyName.value='';
    await update();
    ui('status').textContent=ui('account').hidden?'등록했어요. 패스키 로그인으로 들어가세요.':'추가 패스키를 등록했어요.';
  });
};
ui('login').onclick=()=>perform(async()=>{
  const {id,options}=await api('login/options',{});
  const response=await startAuthentication({optionsJSON:options});
  await api('login/verify',{id,response});
  await update();
  ui('status').textContent='패스키로 로그인했어요.';
});
ui('logout').onclick=()=>perform(async()=>{
  await api('logout',{});
  await update();
  ui('status').textContent='로그아웃했어요.';
});
perform(update);
