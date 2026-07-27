/* ============================================================
   API 呼び出し層
   ============================================================ */

async function call(path, options) {
  const res = await fetch(path, options)
  let body = null
  try {
    body = await res.json()
  } catch { /* 本文なし */ }

  if (!res.ok) {
    throw Object.assign(new Error(body?.error ?? `通信に失敗しました (${res.status})`), {
      status: res.status,
      code: body?.code,
    })
  }
  return body
}

export function fetchSections() {
  return call('/api/sections')
}

export function fetchFeed(section) {
  return call(`/api/feed?section=${encodeURIComponent(section)}`)
}

export function requestTranslation({ sentences, title, context }) {
  return call('/api/translate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sentences, title, context }),
  })
}

export function requestGloss({ word, sentence }) {
  return call('/api/lookup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ word, sentence }),
  })
}
