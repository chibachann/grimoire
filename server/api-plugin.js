/* ============================================================
   FOREIGN TONGUE — Vite ミドルウェアプラグイン
   ------------------------------------------------------------
   dev / preview の双方に同じ API を生やす。
     GET  /api/sections
     GET  /api/feed?section=security
     POST /api/translate   { sentences[], title?, context? }
     POST /api/lookup      { word, sentence }
   ============================================================ */

import { SECTIONS, fetchFeed } from './register-feed.js'
import { translateParagraph, lookupWord, hasCredentials, describeError } from './translate.js'

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  // 記事本文は保存しない方針のため、ブラウザ側にも残さない
  res.setHeader('cache-control', 'no-store')
  res.end(payload)
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', c => {
      size += c.length
      if (size > limit) {
        reject(Object.assign(new Error('要求が大きすぎます'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch {
        reject(Object.assign(new Error('JSON を解釈できません'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost')

  if (url.pathname === '/api/sections') {
    return json(res, 200, { sections: SECTIONS, translation: hasCredentials() })
  }

  if (url.pathname === '/api/feed') {
    const data = await fetchFeed(url.searchParams.get('section') ?? 'all')
    return json(res, 200, data)
  }

  if (url.pathname === '/api/translate' || url.pathname === '/api/lookup') {
    if (req.method !== 'POST') return json(res, 405, { error: 'POST のみ受け付けます' })
    if (!hasCredentials()) {
      return json(res, 503, {
        error: 'ANTHROPIC_API_KEY が設定されていません。.env を確認してください',
        code: 'no_credentials',
      })
    }

    const body = await readBody(req)

    if (url.pathname === '/api/translate') {
      return json(res, 200, await translateParagraph(body))
    }
    if (!body.word || !body.sentence) {
      return json(res, 400, { error: 'word と sentence が必要です' })
    }
    return json(res, 200, await lookupWord(body))
  }

  return json(res, 404, { error: 'not found' })
}

function middleware(req, res, next) {
  if (!req.url?.startsWith('/api/')) return next()

  handle(req, res).catch(err => {
    const { status, message } = describeError(err)
    // サーバログには残すが、キー等が混ざり得る詳細は返さない
    console.error('[foreign-tongue]', err)
    json(res, status, { error: message })
  })
}

export function foreignTongueApi() {
  return {
    name: 'foreign-tongue-api',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}
