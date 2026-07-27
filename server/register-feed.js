/* ============================================================
   FOREIGN TONGUE — The Register 記事取得層
   ------------------------------------------------------------
   The Register が自ら配信している RSS を取得し、学習用に整形する。

   ■ 重要な設計方針（著作権への配慮）
     - 取得した本文はサーバ側でもディスクに書き出さない
     - リポジトリには記事本文・訳文を一切含めない
     - 常に出典 URL と媒体名を添えてクライアントに渡す
     取得 → 整形 → 配信のみを行う純粋な中継層。
   ============================================================ */

import { toSentences, toBlocks } from './segment.js'

const FEED_BASE =
  'https://api.theregister.com/api/v1/article?orderBy=published&site_id=2&remapper=rss'

/** 実在が確認できたタグのみを列挙（存在しないタグは無言で全体feedに落ちるため） */
export const SECTIONS = [
  { id: 'all',      tag: null,        en: 'All',        ja: '全ての報せ' },
  { id: 'security', tag: 'security',  en: 'Security',   ja: '守りと破れ' },
  { id: 'software', tag: 'software',  en: 'Software',   ja: '術式' },
  { id: 'systems',  tag: 'systems',   en: 'Systems',    ja: '機構' },
  { id: 'networks', tag: 'networks',  en: 'Networks',   ja: '網' },
  { id: 'storage',  tag: 'storage',   en: 'Storage',    ja: '書庫' },
  { id: 'cloud',    tag: 'cloud',     en: 'Cloud',      ja: '雲' },
  { id: 'hpc',      tag: 'hpc',       en: 'HPC',        ja: '巨獣計算' },
  { id: 'research', tag: 'research',  en: 'Research',   ja: '探究' },
  { id: 'legal',    tag: 'legal',     en: 'Legal',      ja: '法廷' },
  { id: 'offbeat',  tag: 'offbeat',   en: 'Offbeat',    ja: '奇譚' },
]

const SECTION_IDS = new Set(SECTIONS.map(s => s.id))

/* ── 極小 XML 抽出 ───────────────────────────────────────── */

function stripCdata(raw) {
  const m = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/)
  return m ? m[1] : raw
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', pound: '£', euro: '€', deg: '°',
}

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
}

function tagText(block, tag) {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'))
  return m ? stripCdata(m[1]).trim() : ''
}

function tagTextAll(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi')
  const out = []
  let m
  while ((m = re.exec(block)) !== null) out.push(stripCdata(m[1]).trim())
  return out
}

/* ── 本文の取り出し ──────────────────────────────────────── */

/**
 * 配信本文を素の読解テキストに落とす。
 * この feed の本文はマークアップも改行も持たない一続きの平文で届く
 * （直近 50 篇すべてで確認）。媒体側の都合でタグが混ざる可能性は
 * 残るため、除去だけは通しておく。
 */
export function toPlainText(raw) {
  if (!raw) return ''

  const stripped = raw
    .replace(/<(script|style|figure|iframe|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  return decodeEntities(stripped).replace(/\s+/g, ' ').trim()
}

/* ── 難易度メトリクス ────────────────────────────────────── */

/*
   閾値は勘ではなく実測から引いている。
   The Register 直近 50 篇の分布（Intl.Segmenter による文分割）:
     平均文長  最小 10.8 / 第1四分位 19.7 / 中央 21.9 / 第3四分位 24.3 / 最大 29.8
     長語率    最小 0.04 / 第1四分位 0.11 / 中央 0.14 / 第3四分位 0.15 / 最大 0.29

   この媒体は総じて一文が長い。汎用の可読性尺度をそのまま当てると
   ほぼ全篇が「難解」に振り切れ、指標として機能しなくなる（実際に
   最初の実装では 50 篇中 37 篇が難解に落ちた）。上の実測レンジを
   0-100 に正規化し、四分位が各帯へおおよそ均等に散るよう帯を切る。
*/
const LEN_FLOOR = 11, LEN_CEIL = 30
const LR_FLOOR = 0.04, LR_CEIL = 0.29

export function measure(text, sentences) {
  const words = text.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []
  const wordCount = words.length
  const sentenceCount = Math.max(1, sentences.length)
  const avgSentenceLen = wordCount / sentenceCount
  // 9文字以上の語 = 抽象度・専門度の代理指標
  const longRatio = wordCount ? words.filter(w => w.length >= 9).length / wordCount : 0

  const norm = (v, lo, hi) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))
  const score = Math.round(
    norm(avgSentenceLen, LEN_FLOOR, LEN_CEIL) * 0.5 + norm(longRatio, LR_FLOOR, LR_CEIL) * 0.5
  )

  const band =
    score < 32 ? { id: 'plain',  ja: '平易', en: 'Plain' }  :
    score < 46 ? { id: 'steady', ja: '標準', en: 'Steady' } :
    score < 60 ? { id: 'dense',  ja: '難',   en: 'Dense' }  :
                 { id: 'arcane', ja: '難解', en: 'Arcane' }

  return {
    wordCount,
    sentenceCount,
    avgSentenceLen: Math.round(avgSentenceLen * 10) / 10,
    longWordRatio: Math.round(longRatio * 1000) / 10,
    score,
    band,
    // 学習者の精読速度（≒100 wpm）を前提にした所要目安
    minutes: Math.max(1, Math.round(wordCount / 100)),
  }
}

/* ── フィード取得 ────────────────────────────────────────── */

const cache = new Map()
const CACHE_TTL = 5 * 60 * 1000

export async function fetchFeed(sectionId = 'all') {
  if (!SECTION_IDS.has(sectionId)) sectionId = 'all'

  const hit = cache.get(sectionId)
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data

  const section = SECTIONS.find(s => s.id === sectionId)
  const url = section.tag ? `${FEED_BASE}&query=tag:${section.tag}` : FEED_BASE

  const res = await fetch(url, {
    headers: {
      // 素性を明かす。学習用途の個人利用であることを示す
      'user-agent': 'GehennaCodex-ForeignTongue/1.0 (personal English-study reader)',
      accept: 'application/rss+xml, application/xml, text/xml',
    },
  })
  if (!res.ok) throw new Error(`feed responded ${res.status}`)

  const xml = await res.text()
  const items = []

  for (const raw of tagTextAll(xml, 'item')) {
    const link = tagText(raw, 'link')
    if (!link) continue

    const text = toPlainText(tagText(raw, 'content:encoded'))
    const sentences = toSentences(text)
    if (!sentences.length) continue

    items.push({
      id: tagText(raw, 'guid') || link,
      title: decodeEntities(tagText(raw, 'title')),
      kicker: decodeEntities(tagText(raw, 'lab:kicker')),
      standfirst: decodeEntities(tagText(raw, 'description')),
      link,
      publishedAt: tagText(raw, 'pubDate'),
      categories: tagTextAll(raw, 'category').map(decodeEntities),
      // 読解・解読の単位。段落が無い媒体なのでこちらで作る
      blocks: toBlocks(sentences),
      metrics: measure(text, sentences),
      source: 'The Register',
    })
  }

  const data = { section: sectionId, fetchedAt: new Date().toISOString(), items }
  // 空の結果は載せない。一度の取りこぼしを 5 分間固定してしまうため
  if (items.length) cache.set(sectionId, { at: Date.now(), data })
  return data
}
