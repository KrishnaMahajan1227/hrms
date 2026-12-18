const test = require('node:test');
const assert = require('node:assert/strict');

const response = n => ({status:200, data:JSON.stringify({n}), headers:{'content-type':'application/json'}});
async function fixture(transport) {
  const {createReadCache} = await import('../../frontend/src/readCache.mjs');
  let user='user-1', time=0, count=0;
  const {adapter,reset} = createReadCache({
    base:'', token:()=>user, now:()=>time, cancel:()=>new Error('cancelled'),
    transport:async c=>{count++; return transport ? transport(c,count) : response(count);},
    uri:c=>c.url,
  });
  return {
    read:(url='/api/attendance',other={})=>adapter({method:'get',url,headers:{Authorization:'Bearer '+user},...other}),
    setUser:id=>{user=id;},advance:n=>{time+=n;},count:()=>count,reset,
  };
}

test('cache respects params, force reload, expiry, reset and identity',async()=>{
  const f=await fixture();
  await f.read();await f.read();assert.equal(f.count(),1);
  await f.read('/api/attendance?page=2');assert.equal(f.count(),2);
  await f.read(undefined,{fresh:true});assert.equal(f.count(),3);
  f.advance(8001);await f.read();assert.equal(f.count(),4);
  f.setUser('user-2');await f.read();assert.equal(f.count(),5);
  f.reset();await f.read();assert.equal(f.count(),6);
});

test('each consumer can cancel a shared read independently',async()=>{
  const latch=Promise.withResolvers();
  const f=await fixture(async c=>{await latch.promise;assert(!c.signal.aborted);return response(1)});
  const c=new AbortController();
  const first=f.read(undefined,{signal:c.signal});
  const second=f.read();
  c.abort();
  await assert.rejects(first,/cancelled/);
  latch.resolve();
  assert.equal((await second).data,response(1).data);
  assert.equal(f.count(),1);
});

test('a late response from a different session cannot be delivered',async()=>{
  const latch=Promise.withResolvers();
  const f=await fixture(async()=>{await latch.promise;return response(1)});
  const pending=f.read();
  f.setUser('user-2');
  latch.resolve();
  await assert.rejects(pending,/cancelled/);
});

test('writes invalidate other screens and a pre-write read cannot refill their cache',async()=>{
  const latch=Promise.withResolvers();
  const f=await fixture(async (config,n)=>{if(n===1)await latch.promise;return response(n)});
  const before=f.read();
  await f.read('/api/attendance/punch-in',{method:'post'});
  await f.read();
  latch.resolve();await before;
  assert.equal((await f.read()).data,response(3).data);
  assert.equal(f.count(),3);
  await f.read('/api/workplace/requests/1',{method:'put'});
  await f.read();assert.equal(f.count(),5);
});

test('auth, payroll, platform, downloads, unauthenticated and failed responses are never reused',async()=>{
  const f=await fixture(async (c,n)=>{
    if(c.url.endsWith('error'))throw new Error('offline');
    return response(n);
  });
  for(let i=0;i<2;i++){
    await f.read('/api/auth/me');await f.read('/api/payroll/my');await f.read('/api/platform/companies');
    await f.read(undefined,{responseType:'blob'});await f.read(undefined,{headers:{}});
    await assert.rejects(f.read('/api/error'),/offline/);
  }
  assert.equal(f.count(),12);
});
