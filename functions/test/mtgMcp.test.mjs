import test from 'node:test'
import assert from 'node:assert/strict'
import {createMtgMcpHandler, readMcpDecks, digest, pkce, RESOURCE} from '../src/mtgMcp.ts'
const host = 'https://mtg-cards-56fbc.web.app'
const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
const raw = 'mtg_' + 'a'.repeat(43)
const raw2 = 'mtg_' + 'b'.repeat(43)

function fixture(uris=[redirect]) {
  const docs=new Map(), parents=new Map([[digest(raw),{uid:'a',enabled:true}],[digest(raw2),{uid:'b',enabled:true}]])
  let time=1000000
  const cards={a:[{id:'1',data:{name:'Edgar Markov',quantity:1,binderName:'Vampires'}},{id:'2',data:{name:'Elvish Mystic',quantity:2,binderName:'Green'}}],b:[{id:'1',data:{name:'Black Lotus',quantity:1}}]}
  const decks={a:[{id:'1',data:{name:'Vampires',cards:[{name:'Edgar Markov',quantity:1,board:'commander',setCode:'INR',collectorNumber:'428'}]}}],b:[{id:'2',data:{name:'Other',cards:[]}}]}
  const cardReads = { searches: 0, pages: [] }
  const store={
    async put(kind,key,data){docs.set(kind+':'+key,structuredClone(data))},
    async get(kind,key){return docs.get(kind+':'+key)??null},
    async take(kind,key,valid){const k=kind+':'+key;const d=docs.get(k);if(!d||!valid(d))return null;docs.delete(k);return d},
    async parent(key){return parents.get(key)??null},
    async cards(uid){cardReads.searches++;return cards[uid]??[]},
    async cardPage(uid, { cursor, offset, limit }) {
      cardReads.pages.push({ uid, cursor, offset, limit })
      const all = cards[uid] ?? []
      return {
        documents: all.filter(doc => doc.id > cursor).slice(offset, offset + limit),
        totalRows: all.length,
        totalCopies: all.reduce((sum, doc) => sum + (doc.data.quantity ?? 0), 0),
      }
    },
    async decks(uid){return decks[uid]??[]},
    async deck(uid,id){return (decks[uid]??[]).find(d=>d.id===id)??null}
  }
  const handler=createMtgMcpHandler(store,{now:()=>time,fetchClient:async(id)=>({client_id:id,redirect_uris:uris,token_endpoint_auth_methods_supported:['none']})})
  async function request(method,path,{query={},body={},headers={}}={}) {
    const out={code:200,headers:{}}
    const res={set:(k,v)=>out.headers[k]=v,status(n){out.code=n;return this},json(v){out.body=v},send(v){out.body=v},redirect(n,url){out.code=n;out.location=url}}
    await handler({method,path,query,body,header:k=>headers[k.toLowerCase()]},res)
    return out
  }
  const rpc=(method,params={},token)=>request('POST','/mtg-mcp',{body:{jsonrpc:'2.0',id:1,method,params},headers:token?{authorization:'Bearer '+token}:{}})
  async function register() {
    const r=await request('POST','/mtg-oauth/register',{body:{redirect_uris:[redirect],token_endpoint_auth_method:'none'}})
    assert.equal(r.code,201)
    return r.body.client_id
  }
  async function start(clientId,overrides={}) {
    const verifier='v'.repeat(43)
    const query={client_id:clientId,redirect_uri:redirect,state:'test-state',code_challenge:pkce(verifier),code_challenge_method:'S256',response_type:'code',resource:RESOURCE,scope:'collection:read',...overrides}
    const form=await request('GET','/mtg-oauth/authorize',{query})
    const nonce=typeof form.body==='string'?form.body.match(/name="request" value="([^"]+)"/)?.[1]:undefined
    return {verifier,nonce,form}
  }
  async function authorize(nonce,token=raw,headers={origin:host}) {
    return request('POST','/mtg-oauth/authorize',{body:{request:nonce,token},headers})
  }
  async function exchange(clientId,code,verifier,overrides={}) {
    return request('POST','/mtg-oauth/token',{body:{grant_type:'authorization_code',client_id:clientId,code,code_verifier:verifier,redirect_uri:redirect,resource:RESOURCE,...overrides}})
  }
  return {request,rpc,register,start,authorize,exchange,docs,parents,cardReads,advance:ms=>time+=ms}
}
test('anonymous discovery lists read-only tools; data calls require scoped auth',async()=>{
  const f=fixture()
  const meta=await f.request('GET','/.well-known/oauth-protected-resource/mtg-mcp')
  assert.equal(meta.body.resource,RESOURCE)
  const auth=await f.request('GET','/.well-known/oauth-authorization-server')
  assert.ok(auth.body.code_challenge_methods_supported.includes('S256'))
  const init=await f.rpc('initialize',{protocolVersion:'2025-06-18'})
  assert.equal(init.body.result.protocolVersion,'2025-06-18')
  const tools=await f.rpc('tools/list')
  assert.equal(tools.body.result.tools.length,3)
  assert.ok(tools.body.result.tools.every(t=>t.annotations.readOnlyHint&&t.securitySchemes[0].type==='oauth2'))
  for(const token of [undefined,raw,'not-a-token']){
    const r=await f.rpc('tools/call',{name:'search_collection',arguments:{search:'Edgar'}},token)
    assert.equal(r.body.result.isError,true)
    assert.ok(r.body.result._meta['mcp/www_authenticate'])
    assert.ok(!JSON.stringify(r.body).includes('Edgar Markov'))
  }
})
test('valid bearer token authorizes OAuth; reads only that account and paginates',async()=>{
  const f=fixture(), client=await f.register(), {nonce,verifier,form}=await f.start(client)
  assert.equal(form.code,200);assert.ok(nonce);assert.equal(form.headers['Cache-Control'],'no-store')
  assert.ok(!form.body.includes(raw))
  assert.equal(form.headers['Referrer-Policy'],'strict-origin')
  assert.equal((await f.authorize(nonce,raw,{origin:'null'})).code,403)
  assert.equal((await f.authorize(nonce,raw,{origin:'https://evil.example'})).code,403)
  const retry=await f.authorize(nonce,'invalid')
  assert.equal(retry.code,401)
  assert.equal(retry.headers['Referrer-Policy'],'strict-origin')
  const auth=await f.authorize(nonce)
  assert.equal(auth.code,303)
  const url=new URL(auth.location)
  assert.equal(url.origin,'https://chatgpt.com');assert.equal(url.searchParams.get('state'),'test-state');assert.equal(url.searchParams.get('iss'),host)
  assert.equal((await f.authorize(nonce)).code,400)
  const code=url.searchParams.get('code')
  assert.equal((await f.exchange(client,code,'w'.repeat(43))).body.error,'invalid_grant')
  assert.equal((await f.exchange(client,code,verifier,{resource:host+'/wrong'})).body.error,'invalid_request')
  const tokens=await f.exchange(client,code,verifier)
  assert.equal(tokens.code,200);const access=tokens.body.access_token
  assert.equal((await f.exchange(client,code,verifier)).body.error,'invalid_grant')
  const r=await f.rpc('tools/call',{name:'search_collection',arguments:{search:'edgar'}},access)
  assert.equal(r.body.result.structuredContent.totalCopies,1)
  assert.equal(r.body.result.structuredContent.cards[0].binderName,'Vampires')
  const page=await f.rpc('tools/call',{name:'search_collection',arguments:{limit:1}},access)
  assert.equal(page.body.result.structuredContent.nextOffset,1)
  assert.equal(page.body.result.structuredContent.totalCopies,3)
  const cursor = page.body.result.structuredContent.nextCursor
  assert.equal(cursor, '1')
  const next = await f.rpc('tools/call', { name: 'search_collection', arguments: { limit: 1, cursor } }, access)
  assert.equal(next.body.result.structuredContent.cards[0].name, 'Elvish Mystic')
  assert.equal(next.body.result.structuredContent.nextCursor, null)
  const offsetPage = await f.rpc('tools/call', { name: 'search_collection', arguments: { limit: 1, offset: 1 } }, access)
  assert.equal(offsetPage.body.result.structuredContent.cards[0].name, 'Elvish Mystic')
  assert.deepEqual(f.cardReads, {
    searches: 1,
    pages: [
      { uid: 'a', cursor: '', offset: 0, limit: 2 },
      { uid: 'a', cursor: '1', offset: 0, limit: 2 },
      { uid: 'a', cursor: '', offset: 1, limit: 2 },
    ],
  })
  const invalid = await f.rpc('tools/call', { name: 'search_collection', arguments: { cursor, search: 'Edgar' } }, access)
  assert.equal(invalid.body.result.isError, true)
  const absent=await f.rpc('tools/call',{name:'search_collection',arguments:{search:'Black Lotus'}},access)
  assert.equal(absent.body.result.structuredContent.totalRows,0)
  const d=await f.rpc('tools/call',{name:'get_deck',arguments:{deckId:'1'}},access)
  assert.equal(d.body.result.structuredContent.deck.cards[0].name,'Edgar Markov')
  assert.equal(d.body.result.structuredContent.deck.cards[0].collectorNumber,'428')
  const listed=await f.rpc('tools/call',{name:'list_decks',arguments:{search:'edgar'}},access)
  assert.deepEqual(listed.body.result.structuredContent.decks.map(d=>[d.id,d.commanders]),[['1',['Edgar Markov']]])
  assert.equal((await f.rpc('tools/call',{name:'get_deck',arguments:{deckId:'2'}},access)).body.result.isError,true)
  const refresh=await f.request('POST','/mtg-oauth/token',{body:{grant_type:'refresh_token',client_id:client,resource:RESOURCE,refresh_token:tokens.body.refresh_token}})
  assert.equal(refresh.code,200)
  assert.notEqual(refresh.body.refresh_token,tokens.body.refresh_token)
  assert.equal((await f.request('POST','/mtg-oauth/token',{body:{grant_type:'refresh_token',client_id:client,resource:RESOURCE,refresh_token:tokens.body.refresh_token}})).body.error,'invalid_grant')
  assert.ok([...f.docs.values()].every(d=>!JSON.stringify(d).includes(raw)&&!JSON.stringify(d).includes(access)))
  f.parents.delete(digest(raw))
  assert.equal((await f.rpc('tools/call',{name:'list_decks'},refresh.body.access_token)).body.result.isError,true)
  assert.equal((await f.request('POST','/mtg-oauth/token',{body:{grant_type:'refresh_token',client_id:client,resource:RESOURCE,refresh_token:refresh.body.refresh_token}})).body.error,'invalid_grant')
})
test('reject invalid client, redirect, expired request, revoked proof and cross-client code',async()=>{
  const f=fixture(), client=await f.register(), other=await f.register()
  assert.equal((await f.request('POST','/mtg-oauth/register',{body:{redirect_uris:['https://evil.example/']}})).code,400)
  assert.equal((await f.start(client,{redirect_uri:'https://evil.example/'})).form.code,400)
  assert.equal((await f.start('https://evil.example/client.json')).form.code,400)
  assert.equal((await f.start(client,{code_challenge_method:'plain'})).form.code,400)
  assert.equal((await f.start(client,{scope:'collection:write'})).form.code,400)
  const {nonce,verifier}=await f.start(client)
  const a=await f.authorize(nonce)
  const code=new URL(a.location).searchParams.get('code')
  assert.equal((await f.exchange(other,code,verifier)).body.error,'invalid_grant')
  f.advance(2*60_000+1)
  assert.equal((await f.exchange(client,code,verifier)).body.error,'invalid_grant')
  const p=await f.start(client)
  f.advance(5*60_000+1)
  assert.equal((await f.authorize(p.nonce)).code,400)
})
test('CIMD accepts only verified ChatGPT metadata and access expires', async()=>{
  const f=fixture(),client='https://chatgpt.com/oauth/client.json'
  const {nonce,verifier}=await f.start(client)
  const a=await f.authorize(nonce,raw2)
  const t=await f.exchange(client,new URL(a.location).searchParams.get('code'),verifier)
  const r=await f.rpc('tools/call',{name:'search_collection',arguments:{}},t.body.access_token)
  assert.equal(r.body.result.structuredContent.cards[0].name,'Black Lotus')
  f.advance(60*60_000+1)
  assert.equal((await f.rpc('tools/call',{name:'search_collection'},t.body.access_token)).body.result.isError,true)
})

test('Codex loopback callback is restricted to its published client and bound port',async()=>{
  const client='https://chatgpt.com/oauth/codex/client.json'
  const uri='http://127.0.0.1:59608/callback'
  const f=fixture(['http://127.0.0.1/callback'])
  const {nonce,verifier,form}=await f.start(client,{redirect_uri:uri})
  const retry=await f.authorize(nonce,'invalid')
  for(const response of [form,retry]){
    assert.ok(response.headers['Content-Security-Policy'].includes("form-action 'self' http://127.0.0.1:59608;"))
  }
  assert.ok(nonce)
  const result=await f.authorize(nonce)
  const code=new URL(result.location).searchParams.get('code')
  assert.equal((await f.exchange(client,code,verifier,{redirect_uri:uri.replace('59608','59609')})).body.error,'invalid_grant')
  assert.ok((await f.exchange(client,code,verifier,{redirect_uri:uri})).body.access_token)
  for(const redirect_uri of [uri+'?next=evil',uri+'x',uri.replace('59608','99999'),uri.replace('127.0.0.1','example.com')]){
    assert.equal((await f.start(client,{redirect_uri})).form.code,400)
  }
  assert.equal((await f.start(await f.register(),{redirect_uri:uri})).form.code,400)
  assert.equal((await fixture().start(client,{redirect_uri:uri})).form.code,400)
})

test('saved decks override matching legacy IDs and preserve distinct legacy imports',async()=>{
  const sources={
    decks:[{id:'1',data:{name:'Updated'}},{id:'2',data:{name:'New'}}],
    moxfieldDecks:[{id:'1',data:{name:'Old'}},{id:'3',data:{name:'Legacy'}}]
  }
  const load=id=>readMcpDecks(async key=>sources[key].filter(d=>!id||d.id===id))
  assert.deepEqual((await load()).map(d=>d.data.name),['Legacy','New','Updated'])
  assert.deepEqual(await load('1'),[sources.decks[0]])
  assert.deepEqual(await load('3'),[sources.moxfieldDecks[1]])
  assert.deepEqual(await load('4'),[])
})
