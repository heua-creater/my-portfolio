import {generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse} from '@simplewebauthn/server';
import {isoBase64URL} from '@simplewebauthn/server/helpers';
import {portfolio,client} from './assets.mjs';

const encoder = new TextEncoder();
const random = () => isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
const hash = async token => isoBase64URL.fromBuffer(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(token))));
const origin = 'https://aleph-portfolio-passkey.pipedcress32.chatgpt.site';
const cookies = {browser:'__Host-passkey-flow',session:'__Host-passkey-session'};
const ttl = 8*3600;
const common = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
const json = (body,status=200) => Response.json(body,{status,headers:common});
const setCookie = (name,value,age) => name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
const withCookie = (response,...values) => {
  for(const value of values) response.headers.append('Set-Cookie',value);
  return response;
};
const cookie = (request,name) => request.headers.get('Cookie')?.match(new RegExp('(?:^|;\\s*)'+name+'=([A-Za-z0-9_-]{43})(?:;|$)'))?.[1];
class AppError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
function fail(status,message){throw new AppError(status,message);}
const unauthorized = () => fail(401,'패스키 로그인이 필요합니다.');
const missing = () => fail(404,'자료를 찾을 수 없습니다.');
const badAssertion = () => fail(400,'패스키 응답을 확인할 수 없습니다.');
const bind = (db,sql,...args) => db.prepare(sql).bind(...args);

async function getSession(db,request){
  const token=cookie(request,cookies.session);
  if(!token) return null;
  return bind(db,'SELECT s.hash,s.owner,a.label FROM sessions s JOIN accounts a ON a.id=s.owner WHERE s.hash=? AND s.expires>?',await hash(token),Date.now()).first();
}

async function challenge(db,request,purpose,options,owner=null,label=null){
  const token=cookie(request,cookies.browser)??random();
  const id=random();
  await db.batch([
    bind(db,'DELETE FROM challenges WHERE expires<=?',Date.now()),
    bind(db,'INSERT INTO challenges VALUES (?,?,?,?,?,?,?)',id,await hash(token),purpose,options.challenge,owner,label,Date.now()+300000)
  ]);
  return withCookie(json({id,options}),setCookie(cookies.browser,token,600));
}

async function consume(db,request,id,purpose){
  const token=cookie(request,cookies.browser);
  if(!token || typeof id!=='string') fail(409,'등록 또는 로그인 요청을 다시 시작해 주세요.');
  const row=await bind(db,'DELETE FROM challenges WHERE id=? AND binding=? AND purpose=? AND expires>? RETURNING challenge,owner,label',id,await hash(token),purpose,Date.now()).first();
  if(!row) fail(409,'챌린지가 만료됐거나 이미 사용되었습니다.');
  return row;
}
function name(input,max){
  if(typeof input!=='string'||!input.trim()||input.length>max) fail(400,'표시 이름을 확인해 주세요.');
  return input.trim();
}
function sampleNotes(label){
  return [
    ['프로젝트 초안',label+'의 가상 실습 노트 · 모형 검사 장치의 알림 흐름을 그린다.'],
    ['학습 체크리스트',label+'의 가상 실습 노트 · 샘플 로그 세 종류를 비교한다.'],
    ['회고 메모',label+'의 가상 실습 노트 · 다음 실습에서 측정 기준을 먼저 적는다.']
  ];
}

async function registerOptions(db,request,body,current,rpID){
  const owner=current?.owner??crypto.randomUUID();
  const label=current?.label??name(body.label,32);
  const existing=current?await bind(db,'SELECT id FROM passkeys WHERE owner=?',owner).all():{results:[]};
  if(existing.results.length>=10) fail(409,'패스키는 최대 10개까지 등록할 수 있습니다.');
  const options=await generateRegistrationOptions({
    rpName:'ALEPH 포트폴리오',rpID,userID:encoder.encode(owner),userName:owner,userDisplayName:label,
    timeout:120000,attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},
    excludeCredentials:existing.results.map(k=>({id:k.id})),supportedAlgorithmIDs:[-7,-257]
  });
  return challenge(db,request,current?'add':'register',options,owner,label);
}

async function registerVerify(db,request,body,current,rpID,expectedOrigin){
  const pending=await consume(db,request,body.id,current?'add':'register');
  if(current && current.owner!==pending.owner) missing();
  const keyName=name(body.name,40);
  let verification;
  try{
    verification=await verifyRegistrationResponse({response:body.response,expectedChallenge:pending.challenge,expectedRPID:rpID,expectedOrigin,requireUserVerification:true});
  }catch{badAssertion();}
  if(!verification.verified || !verification.registrationInfo) badAssertion();
  const {credential}=verification.registrationInfo;
  const entries=[];
  if(!current){
    entries.push(bind(db,'INSERT INTO accounts VALUES (?,?)',pending.owner,pending.label));
    for(const [topic,text] of sampleNotes(pending.label)) entries.push(bind(db,'INSERT INTO notes VALUES (?,?,?)',pending.owner,topic,text));
  }
  entries.push(bind(db,'INSERT INTO passkeys VALUES (?,?,?,?,?,?,?)',credential.id,pending.owner,isoBase64URL.fromBuffer(credential.publicKey),credential.counter,JSON.stringify(credential.transports??[]),keyName,Date.now()));
  await db.batch(entries);
  return json({ok:true});
}

async function loginVerify(db,request,body,rpID,expectedOrigin){
  const {challenge:expectedChallenge}=await consume(db,request,body.id,'login');
  const assertion=body.response;
  if(typeof assertion?.id!=='string') badAssertion();
  const key=await bind(db,'SELECT * FROM passkeys WHERE id=?',assertion.id).first();
  if(!key) fail(401,'등록된 패스키를 확인할 수 없습니다.');
  if(assertion.response?.userHandle!==isoBase64URL.fromBuffer(encoder.encode(key.owner))) badAssertion();
  let result;
  try{
    result=await verifyAuthenticationResponse({response:assertion,expectedChallenge,expectedRPID:rpID,expectedOrigin,requireUserVerification:true,credential:{id:key.id,publicKey:isoBase64URL.toBuffer(key.public_key),counter:key.counter,transports:JSON.parse(key.transports)}});
  }catch{badAssertion();}
  if(!result.verified) badAssertion();
  const token=random();
  const sessionHash=await hash(token);
  const now=Date.now();
  const previous=cookie(request,cookies.session);
  const operations=[
    bind(db,'UPDATE passkeys SET counter=? WHERE id=? AND counter=?',result.authenticationInfo.newCounter,key.id,key.counter),
    bind(db,'INSERT INTO sessions SELECT ?,owner,id,? FROM passkeys WHERE id=? AND changes()=1',sessionHash,now+ttl*1000,key.id),
    bind(db,'DELETE FROM sessions WHERE expires<=?',now)
  ];
  if(previous) operations.push(bind(db,'DELETE FROM sessions WHERE hash=?',await hash(previous)));
  const [,created]=await db.batch(operations);
  if(!created.meta.changes) fail(409,'패스키 상태가 바뀌었습니다. 다시 로그인해 주세요.');
  return withCookie(json({ok:true}),setCookie(cookies.session,token,ttl));
}

async function privateNotes(db,current,requestedOwner){
  if(!current) unauthorized();
  if(requestedOwner && requestedOwner!==current.owner) missing();
  const {results}=await bind(db,'SELECT topic,body FROM notes WHERE owner=? ORDER BY topic',current.owner).all();
  return json({owner:current.owner,notes:results});
}

async function deleteKey(db,current,id){
  if(!current) unauthorized();
  if(typeof id!=='string') missing();
  const key=await bind(db,'SELECT id FROM passkeys WHERE id=? AND owner=?',id,current.owner).first();
  if(!key) missing();
  const deleted=await bind(db,'DELETE FROM passkeys WHERE id=? AND owner=? AND (SELECT count(*) FROM passkeys WHERE owner=?)>1',id,current.owner,current.owner).run();
  if(!deleted.meta.changes) fail(409,'마지막 패스키는 삭제할 수 없습니다. 다른 패스키를 먼저 등록하세요.');
  return json({ok:true});
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    const expectedOrigin=env.RP_ORIGIN??origin;
    const rpID=new URL(expectedOrigin).hostname;
    const path=url.pathname;
    if(url.origin!==expectedOrigin) return json({error:'등록된 사이트 주소에서 열어 주세요.'},421);
    if(request.method==='GET' && path==='/') return new Response(portfolio,{headers:{...common,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"}});
    if(request.method==='GET' && path==='/passkeys.js') return new Response(client,{headers:{...common,'Content-Type':'text/javascript; charset=utf-8'}});
    try{
      const db=env.DB;
      const current=await getSession(db,request);
      if(request.method==='GET'){
        if(path==='/api/session') return json({account:current?{id:current.owner,label:current.label}:null});
        if(path==='/api/private') return await privateNotes(db,current,url.searchParams.get('owner'));
        if(path==='/api/passkeys'){
          if(!current) unauthorized();
          const {results}=await bind(db,'SELECT id,name,created FROM passkeys WHERE owner=? ORDER BY created,id',current.owner).all();
          return json({keys:results});
        }
        missing();
      }
      if(request.method!=='POST') return json({error:'지원하지 않는 요청입니다.'},405);
      if(request.headers.get('Origin')!==expectedOrigin || !request.headers.get('Content-Type')?.startsWith('application/json')) fail(403,'요청 출처를 확인해 주세요.');
      const raw=await request.text();
      if(raw.length>32000) fail(413,'요청이 너무 큽니다.');
      const body=JSON.parse(raw);
      if(!body || typeof body!=='object' || Array.isArray(body)) fail(400,'요청 형식을 확인해 주세요.');
      if(path==='/api/register/options') return await registerOptions(db,request,body,current,rpID);
      if(path==='/api/register/verify') return await registerVerify(db,request,body,current,rpID,expectedOrigin);
      if(path==='/api/login/options') return await challenge(db,request,'login',await generateAuthenticationOptions({rpID,timeout:120000,userVerification:'required'}));
      if(path==='/api/login/verify') return await loginVerify(db,request,body,rpID,expectedOrigin);
      if(path==='/api/passkeys/delete') return await deleteKey(db,current,body.id);
      if(path==='/api/private') return await privateNotes(db,current,body.owner||url.searchParams.get('owner'));
      if(path==='/api/logout'){
        if(current) await bind(db,'DELETE FROM sessions WHERE hash=?',current.hash).run();
        return withCookie(json({ok:true}),setCookie(cookies.session,'',0));
      }
      missing();
    }catch(error){
      if(error instanceof AppError) return json({error:error.message},error.status);
      if(error instanceof SyntaxError) return json({error:'요청 형식을 확인해 주세요.'},400);
      console.error('Passkey request failed',path,error.name);
      return json({error:'서버가 요청을 처리하지 못했습니다.'},500);
    }
  }
};
