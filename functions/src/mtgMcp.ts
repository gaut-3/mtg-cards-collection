import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const ORIGIN = 'https://mtg-cards-56fbc.web.app'
export const RESOURCE = ORIGIN + '/mtg-mcp'
const METADATA = ORIGIN + '/.well-known/oauth-protected-resource/mtg-mcp'
const SCOPE = 'collection:read'
const ISSUER = ORIGIN
const CLIENT = 'https://chatgpt.com/oauth/client.json'
const PENDING_TTL = 5 * 60_000
const CODE_TTL = 2 * 60_000
const ACCESS_TTL = 60 * 60_000
const REFRESH_TTL = 30 * 24 * 60 * 60_000

type Json = Record<string, any>
type Grant = { uid: string; parentHash: string; clientId: string; resource: string; scope: string; expires: number }
type AuthRequest = { clientId: string; redirectUri: string; state: string; challenge: string; resource: string; scope: string; expires: number }
type AuthCode = AuthRequest & { uid: string; parentHash: string }
type Credential = { uid: string; enabled: boolean }
type Document = { id: string; data: Json }
type CardPageOptions = { limit: number; offset: number; cursor: string }
type CardPage = { documents: Document[]; totalRows: number; totalCopies: number }

// Match My Decks: a saved deck supersedes the legacy import with the same ID.
export async function readMcpDecks(
  read: (collection: 'decks' | 'moxfieldDecks') => Promise<Document[]>
): Promise<Document[]> {
  const [current, legacy] = await Promise.all([read('decks'), read('moxfieldDecks')])
  const merged = new Map(legacy.map(doc => [doc.id, doc]))
  for (const doc of current) merged.set(doc.id, doc)
  return [...merged.values()].sort((a,b) => text(a.data.name).localeCompare(text(b.data.name)))
}

export interface Store {
  get(kind: string, hash: string): Promise<Json | null>
  put(kind: string, hash: string, data: Json): Promise<void>
  take(kind: string, hash: string, valid: (data: Json) => boolean): Promise<Json | null>
  parent(hash: string): Promise<Credential | null>
  cards(uid: string): Promise<Document[]>
  cardPage(uid: string, options: CardPageOptions): Promise<CardPage>
  decks(uid: string): Promise<Document[]>
  deck(uid: string, id: string): Promise<Document | null>
}
type Request = {
  method: string; path: string; query: Record<string, unknown>; body?: unknown
  header(name: string): string | undefined
}
type Response = {
  set(name: string, value: string): unknown
  status(n: number): Response
  json(value: unknown): unknown
  send(value: string): unknown
  redirect(status: number, url: string): unknown
}
type Options = { now?: () => number; fetchClient?: (url: string) => Promise<Json> }

export const digest = (v: string) => createHash('sha256').update(v).digest('hex')
export const pkce = (v: string) => createHash('sha256').update(v).digest('base64url')
const secret = (prefix: string) => prefix + randomBytes(32).toString('base64url')
const text = (v: unknown) => typeof v === 'string' ? v : ''
const obj = (v: unknown): Json => v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {}
const escape = (v: string) => v.replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]!))
const eq = (a: string, b: string) => {
  const aa = Buffer.from(a), bb = Buffer.from(b)
  return aa.length === bb.length && timingSafeEqual(aa, bb)
}
const matches = (value: unknown, search: string) => String(value ?? '').toLowerCase().includes(search)
const bearer = (req: Request) => req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? ''
const READ_METADATA = [{ type: 'oauth2', scopes: [SCOPE] }]
const challenge = 'Bearer resource_metadata="' + METADATA + '", scope="' + SCOPE + '", error="invalid_token", error_description="Connect MTG Hub to read your collection"'

function isRedirect(uri: string) {
  try {
    const u = new URL(uri)
    return u.origin === 'https://chatgpt.com' && !u.username && !u.password && !u.search && !u.hash &&
      (u.pathname === '/connector_platform_oauth_redirect' || /^\/connector\/oauth\/[a-zA-Z0-9_-]+$/.test(u.pathname))
  } catch { return false }
}
function safeClient(clientId: string) {
  return clientId === CLIENT || /^https:\/\/chatgpt\.com\/oauth\/[a-zA-Z0-9_-]+\/client\.json$/.test(clientId)
}
function page(res: Response, status: number, message: string, formNonce?: string, verifiedRedirect?: string) {
  res.set('Content-Type', 'text/html; charset=utf-8')
  // Browsers may enforce form-action on the 303 destination as well as the POST.
  const callback = verifiedRedirect ? ' ' + new URL(verifiedRedirect).origin : ''
  res.set('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${callback}; base-uri 'none'; frame-ancestors 'none'`)
  res.set('X-Frame-Options', 'DENY')
  // Preserve the POST Origin while keeping the authorization query out of Referer.
  res.set('Referrer-Policy', formNonce ? 'strict-origin' : 'no-referrer')
  res.set('X-Content-Type-Options', 'nosniff')
  res.status(status).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect MTG Hub</title><style>body{font:16px system-ui;background:#111827;color:#eee;max-width:34rem;margin:8vh auto;padding:1.5rem}h1{font-size:1.8rem}label,input,button{display:block;width:100%;box-sizing:border-box}input,button{padding:.85rem;border-radius:.5rem;margin:.7rem 0;font:inherit}button{background:#7c3aed;color:white;border:none;cursor:pointer}a{color:#c4b5fd}p{line-height:1.6}</style><h1>Connect MTG Hub</h1><p>${escape(message)}</p>${formNonce ? `<form method="post" action="/mtg-oauth/authorize"><input type="hidden" name="request" value="${escape(formNonce)}"><label for="token">ChatGPT Access Token</label><input id="token" name="token" type="password" autocomplete="off" required maxlength="100"><button type="submit">Authorize read-only access</button></form><p>Your token comes from MTG Hub Settings. This grants read-only access to your cards and saved decks. Revoking or regenerating the token disables this connection. <a href="/settings" target="_blank" rel="noopener noreferrer">Open MTG Hub settings</a>.</p>` : ''}</html>`)
}

const collectionSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    search: { type: 'string', description: 'Card name, type, binder, or set. Omit to browse all.' },
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 100 },
    offset: { type: 'integer', minimum: 0, default: 0, description: 'Use nextOffset to continue a search.' },
    cursor: { type: 'string', description: 'Use nextCursor from an earlier unfiltered page. Omit search and offset when using a cursor.' },
  },
}
const deckSchema = { type: 'object', additionalProperties: false, properties: { deckId: {type:'string',description:'Exact id returned by list_decks.'} }, required: ['deckId'] }
const listDeckSchema = { type:'object',additionalProperties:false,properties:{search:{type:'string',description:'Optional deck or card name filter.'}} }
const tool = (name: string, title: string, description: string, inputSchema: Json) => ({
  name, title, description, inputSchema, annotations:{ readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false },
  securitySchemes: READ_METADATA, _meta:{ securitySchemes: READ_METADATA }
})
const TOOLS = [
  tool('search_collection', 'Search collection', 'Read the current MTG Hub inventory by card name, type, binder or set. Follow nextCursor when browsing or nextOffset when searching, until that value is null. Totals count collection matches; the tool does not track deck allocations.', collectionSchema),
  tool('list_decks', 'List decks', 'List MTG Hub saved decks and legacy imports with IDs, commanders and card row counts. Search by deck or card name. Does not include complete card lists.', listDeckSchema),
  tool('get_deck', 'Get deck', 'Read the complete saved or legacy MTG Hub deck for an id from list_decks, including card quantities, boards and printing details.', deckSchema),
]
const card = (d: Json) => ({
  name: d.name ?? '', quantity: d.quantity ?? 0, setCode: d.setCode ?? null, setName: d.setName ?? null, collectorNumber: d.collectorNumber ?? null,
  foil: d.foil ?? null, binderName: d.binderName ?? null, typeLine: d.typeLine ?? null, rarity: d.rarity ?? null, cmc: d.cmc ?? null, manaCost: d.manaCost ?? null, commanderLegality: d.legalities?.commander ?? null,
  colors: d.colors ?? [], colorIdentity: d.colorIdentity ?? [], language: d.language ?? null, scryfallId: d.scryfallId ?? null, addedAt: d.addedAt ?? null
})
const deckCard = (d: Json) => ({name:d.name ?? '', quantity:d.quantity ?? 0, board:d.board ?? null,setCode:d.setCode ?? null,collectorNumber:d.collectorNumber ?? null,scryfallId:d.scryfallId ?? null})
const list = (x: unknown): Json[] => Array.isArray(x) ? x.map(obj) : []
const deck = (doc: Document) => ({ id:doc.id, name:doc.data.name ?? '', publicUrl:doc.data.moxfieldUrl ?? doc.data.publicUrl ?? null, syncedAt:doc.data.syncedAt ?? null, format:doc.data.format ?? null, cards:list(doc.data.cards).map(deckCard) })
const number = (x: unknown, fallback: number, max: number) => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 ? Math.min(x,max) : fallback
function result(data: Json) { return {content:[{type:'text',text:JSON.stringify(data)}], structuredContent:data} }
function failed(message: string, auth = false) { return {content:[{type:'text',text:message}],isError:true,...(auth ? {_meta:{'mcp/www_authenticate':[challenge]}} : {})} }

export function createMtgMcpHandler(store: Store, opts: Options = {}) {
  const now = opts.now ?? Date.now
  const fetchClient = opts.fetchClient ?? (async (url: string) => {
    const r = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(5000), headers:{Accept:'application/json'}})
    if (!r.ok) throw new Error('Client metadata unavailable')
    return obj(await r.json())
  })
  // Cache only validated, exact OpenAI client metadata; never fetch arbitrary client URLs.
  const clients = new Map<string, {value: Json; until: number}>()
  async function clientValid(id: string, redirect: string) {
    // Codex publishes a portless loopback URI and listens on a temporary port.
    // Match metadata without the port, but bind the code to the full URI.
    let metadataRedirect = redirect
    if (id === 'https://chatgpt.com/oauth/codex/client.json') {
      const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/callback$/.exec(redirect)
      if (!match || Number(match[1]) > 65535) return false
      metadataRedirect = 'http://127.0.0.1/callback'
    } else if (!isRedirect(redirect)) return false
    if (id.startsWith('mtg-client-')) {
      const registered = await store.get('client',digest(id))
      return Array.isArray(registered?.redirectUris) && registered.redirectUris.includes(redirect)
    }
    if (!safeClient(id)) return false
    let cached = clients.get(id)
    if (!cached || cached.until < now()) {
      let value: Json
      try { value = await fetchClient(id) } catch { return false }
      if (value.client_id !== id || !Array.isArray(value.redirect_uris)) return false
      if (!(value.token_endpoint_auth_methods_supported ?? [value.token_endpoint_auth_method]).includes('none')) return false
      cached = {value,until:now()+300_000}
      clients.set(id,cached)
    }
    return cached.value.redirect_uris.includes(metadataRedirect)
  }
  async function parentActive(hash: string, uid?: string) {
    const p = await store.parent(hash)
    return p && p.enabled && typeof p.uid === 'string' && (!uid || p.uid === uid) ? p : null
  }
  async function mint(g: Omit<Grant,'expires'>) {
    const access = secret('mtga_'), refresh = secret('mtgr_')
    await store.put('access',digest(access),{...g,expires:now()+ACCESS_TTL})
    await store.put('refresh',digest(refresh),{...g,expires:now()+REFRESH_TTL})
    return {access_token:access,token_type:'Bearer',expires_in:ACCESS_TTL/1000,refresh_token:refresh,scope:g.scope}
  }
  const validGrant = (g: Json) => g.expires > now() && g.resource === RESOURCE && g.scope === SCOPE &&
    typeof g.parentHash === 'string' && typeof g.uid === 'string' && typeof g.clientId === 'string'
  const bad = (res: Response, error: string, status = 400) => res.status(status).json({error})
  function metadata(res: Response, kind: 'resource'|'auth') {
    if (kind === 'resource') return res.json({
      resource:RESOURCE, authorization_servers:[ISSUER], scopes_supported:[SCOPE], bearer_methods_supported:['header']
    })
    return res.json({
      issuer:ISSUER, authorization_endpoint:ORIGIN+'/mtg-oauth/authorize',
      token_endpoint:ORIGIN+'/mtg-oauth/token', registration_endpoint:ORIGIN+'/mtg-oauth/register',
      response_types_supported:['code'], grant_types_supported:['authorization_code','refresh_token'],
      token_endpoint_auth_methods_supported:['none'], code_challenge_methods_supported:['S256'],
      scopes_supported:[SCOPE], client_id_metadata_document_supported:true, authorization_response_iss_parameter_supported:true
    })
  }

  async function execute(name: string, args: Json, uid: string) {
    if (name === 'search_collection') {
      const source = 'MTG Hub live collection'
      const search = text(args.search).trim().toLowerCase().slice(0,256)
      const offset = number(args.offset,0,Number.MAX_SAFE_INTEGER), limit = Math.max(1,number(args.limit,100,100))
      const cursor = text(args.cursor)
      if (args.cursor !== undefined && (
        search || offset > 0 || !cursor || cursor.includes('/') ||
        cursor === '.' || cursor === '..' || Buffer.byteLength(cursor) > 1500
      )) {
        return failed('Use the nextCursor from an unfiltered page without a search or offset.')
      }

      if (!search) {
        const page = await store.cardPage(uid, { cursor, offset, limit: limit + 1 })
        const documents = page.documents.slice(0, limit)
        const hasMore = page.documents.length > limit
        return result({
          source,
          search,
          totalRows: page.totalRows,
          totalCopies: page.totalCopies,
          offset: cursor ? null : offset,
          nextOffset: hasMore && !cursor ? offset + limit : null,
          nextCursor: hasMore ? documents[documents.length - 1].id : null,
          cards: documents.map(({ data }) => card(data)),
        })
      }

      const all = (await store.cards(uid)).sort((a,b)=>a.id.localeCompare(b.id))
      const records = all.map(({ data }) => card(data))
        .filter(c => [c.name, c.typeLine, c.binderName, c.setName].some(v => matches(v, search)))
      const matchesCopies = records.reduce((sum, c) => sum + (typeof c.quantity === 'number' ? c.quantity : 0), 0)
      return result({
        source,
        search,
        totalRows: records.length,
        totalCopies: matchesCopies,
        offset,
        nextOffset: offset + limit < records.length ? offset + limit : null,
        nextCursor: null,
        cards: records.slice(offset, offset + limit),
      })
    }
    if (name === 'list_decks') {
      const search = text(args.search).trim().toLowerCase().slice(0,256)
      const decks = (await store.decks(uid)).map(deck).filter(d=>!search||matches(d.name,search)||d.cards.some(c=>matches(c.name,search)))
      return result({source:'MTG Hub saved decks',decks:decks.map(d=>({id:d.id,name:d.name,publicUrl:d.publicUrl,syncedAt:d.syncedAt,format:d.format,commanders:d.cards.filter(c=>c.board==='commander').map(c=>c.name),cardRows:d.cards.length}))})
    }
    if (name === 'get_deck') {
      const id = text(args.deckId)
      if (!id || id.includes('/') || id.length>256) return failed('Provide a valid deck ID from list_decks.')
      const found = await store.deck(uid,id)
      return found ? result({source:'MTG Hub saved deck',deck:deck(found)}) : failed('Deck not found in the connected account.')
    }
    return failed('Unknown tool.')
  }

  return async function handler(req: Request, res: Response) {
    res.set('Cache-Control','no-store')
    res.set('X-Content-Type-Options','nosniff')
    // Never accept credentials in query parameters or expose them in logs, responses, or URLs.
    try {
      if (req.method==='GET' && (req.path==='/.well-known/oauth-protected-resource/mtg-mcp'||req.path==='/.well-known/oauth-protected-resource')) {metadata(res,'resource');return}
      if (req.method==='GET' && req.path==='/.well-known/oauth-authorization-server') {metadata(res,'auth');return}
      if (req.method==='POST' && req.path==='/mtg-oauth/register') {
        const b=obj(req.body)
        const redirects=Array.isArray(b.redirect_uris)?b.redirect_uris:[]
        if (!redirects.length||redirects.length>5||!redirects.every((v:unknown)=>typeof v==='string'&&isRedirect(v))) {bad(res,'invalid_redirect_uri');return}
        if (b.token_endpoint_auth_method!==undefined&&b.token_endpoint_auth_method!=='none') {bad(res,'invalid_client_metadata');return}
        if (b.grant_types!==undefined&&(!Array.isArray(b.grant_types)||!b.grant_types.every((g:unknown)=>g==='authorization_code'||g==='refresh_token'))) {bad(res,'invalid_client_metadata');return}
        const id=secret('mtg-client-')
        await store.put('client',digest(id),{redirectUris:redirects})
        res.status(201).json({client_id:id,client_id_issued_at:Math.floor(now()/1000),redirect_uris:redirects,token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code'],scope:SCOPE})
        return
      }
      if (req.method==='GET' && req.path==='/mtg-oauth/authorize') {
        const q=req.query, clientId=text(q.client_id), redirectUri=text(q.redirect_uri), state=text(q.state), codeChallenge=text(q.code_challenge)
        const resource=text(q.resource), scope=text(q.scope)||SCOPE
        if (q.response_type!=='code'||q.code_challenge_method!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)||!state||state.length>2048||resource!==RESOURCE||scope!==SCOPE||!await clientValid(clientId,redirectUri)) {
          page(res,400,'Invalid authorization request. Return to ChatGPT and reconnect the plugin.');return
        }
        const nonce=secret('mtgp_')
        const p: AuthRequest={clientId,redirectUri,state,challenge:codeChallenge,resource,scope,expires:now()+PENDING_TTL}
        await store.put('pending',digest(nonce),p)
        page(res,200,'Enter the private access token from your MTG Hub account to connect ChatGPT.',nonce,redirectUri);return
      }
      if (req.method==='POST' && req.path==='/mtg-oauth/authorize') {
        if (req.header('origin')!==undefined && req.header('origin')!==ORIGIN) {page(res,403,'Invalid form origin.');return}
        const b=obj(req.body), nonce=text(b.request), token=text(b.token)
        const p=/^mtgp_[A-Za-z0-9_-]{43}$/.test(nonce)?await store.get('pending',digest(nonce)):null
        if (!p||p.expires<=now()) {page(res,400,'This connection request expired. Return to ChatGPT and start again.');return}
        const parentHash=/^mtg_[A-Za-z0-9_-]{43}$/.test(token)?digest(token):''
        const parent=parentHash?await parentActive(parentHash):null
        if (!parent) {page(res,401,'Invalid or revoked MTG Hub token. Enter a valid token.',nonce,p.redirectUri);return}
        const pending=await store.take('pending',digest(nonce),d=>d.expires>now())
        if (!pending) {page(res,400,'This connection request was already used.');return}
        const code=secret('mtgc_')
        const data: AuthCode={...(pending as AuthRequest),uid:parent.uid,parentHash,expires:now()+CODE_TTL}
        await store.put('code',digest(code),data)
        const redirect=new URL(data.redirectUri)
        redirect.searchParams.set('code',code);redirect.searchParams.set('state',data.state);redirect.searchParams.set('iss',ISSUER)
        res.redirect(303,redirect.toString());return
      }
      if (req.method==='POST' && req.path==='/mtg-oauth/token') {
        const b=obj(req.body), clientId=text(b.client_id), resource=text(b.resource)
        if (resource!==RESOURCE||!clientId) {bad(res,'invalid_request');return}
        if (b.grant_type==='authorization_code') {
          const code=text(b.code), verifier=text(b.code_verifier), redirect=text(b.redirect_uri)
          if (!/^mtgc_[A-Za-z0-9_-]{43}$/.test(code)||!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {bad(res,'invalid_grant');return}
          const valid=(d: Json)=>validGrant(d)&&d.clientId===clientId&&d.redirectUri===redirect&&typeof d.challenge==='string'&&eq(pkce(verifier),d.challenge)
          const g=await store.take('code',digest(code),valid)
          if (!g||!await parentActive(g.parentHash,g.uid)) {bad(res,'invalid_grant');return}
          res.json(await mint({uid:g.uid,parentHash:g.parentHash,clientId,scope:SCOPE,resource:RESOURCE}));return
        }
        if (b.grant_type==='refresh_token') {
          const old=text(b.refresh_token)
          if (!/^mtgr_[A-Za-z0-9_-]{43}$/.test(old)||(b.scope!==undefined&&b.scope!==SCOPE)) {bad(res,'invalid_grant');return}
          const g=await store.take('refresh',digest(old),d=>validGrant(d)&&d.clientId===clientId)
          if (!g||!await parentActive(g.parentHash,g.uid)) {bad(res,'invalid_grant');return}
          res.json(await mint({uid:g.uid,parentHash:g.parentHash,clientId,scope:SCOPE,resource:RESOURCE}));return
        }
        bad(res,'unsupported_grant_type');return
      }
      if (req.path!=='/mtg-mcp') {bad(res,'not_found',404);return}
      const origin=req.header('origin')
      if (origin && origin!==ORIGIN && origin!=='https://chatgpt.com') {bad(res,'invalid_origin',403);return}
      if (req.method==='GET'||req.method==='DELETE') {res.set('Allow','POST');bad(res,'method_not_allowed',405);return}
      if (req.method!=='POST') {bad(res,'method_not_allowed',405);return}
      const b=obj(req.body), id=b.id
      if (b.jsonrpc!=='2.0'||typeof b.method!=='string'||(id!==undefined&&typeof id!=='number'&&typeof id!=='string'&&id!==null)) {res.status(400).json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid Request'}});return}
      if (id===undefined) {res.status(202).send('');return}
      const reply=(value:unknown)=>res.json({jsonrpc:'2.0',id,result:value})
      const params=obj(b.params)
      if (b.method==='initialize') {
        const supported=['2025-03-26','2025-06-18','2025-11-25']
        reply({protocolVersion:supported.includes(params.protocolVersion)?params.protocolVersion:'2025-11-25',capabilities:{tools:{listChanged:false}},serverInfo:{name:'MTG Hub',version:'1.0.0'}});return
      }
      if (b.method==='ping') {reply({});return}
      if (b.method==='tools/list') {reply({tools:TOOLS});return}
      if (b.method==='tools/call') {
        const token=bearer(req)
        const g=/^mtga_[A-Za-z0-9_-]{43}$/.test(token)?await store.get('access',digest(token)):null
        if (!g||!validGrant(g)||!await parentActive(g.parentHash,g.uid)) {
          res.set('WWW-Authenticate',challenge)
          reply(failed('Authorization required. Connect MTG Hub to read your current collection.',true));return
        }
        reply(await execute(text(params.name),obj(params.arguments),g.uid));return
      }
      res.json({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}})
    } catch {
      // Never include request body, access tokens or exceptions in any public error responses.
      res.status(500).json({error:'server_error'})
    }
  }
}
