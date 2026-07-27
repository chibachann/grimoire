/* ============================================================
   FOREIGN TONGUE — 読解装置
   ------------------------------------------------------------
   操作:
     文をクリック   … その文の和訳を滲ませる / 隠す
     語をダブルクリック … その文脈での語釈を引く
     J / K          … 次の文 / 前の文へ
     Space          … 選択中の文の訳を出す
     A              … その一節すべての訳を出す
     Esc            … 開いているものを閉じる
   ============================================================ */

import * as api from './api.js'
import * as store from './store.js'

/* ── 状態 ────────────────────────────────────────────────── */

const state = {
  sections: [],
  section: store.getSettings().section,
  items: [],
  article: null,
  translationAvailable: false,
  /** blockIndex -> {sentences:[{index,ja}], notes:[…]} */
  translations: {},
  pending: new Set(),
  focus: null,
}

const $ = sel => document.querySelector(sel)
const el = {
  sectionSelect: $('#section-select'),
  oracle: $('#oracle-state'),
  shelf: $('#shelf'),
  shelfTitle: $('#shelf-title'),
  shelfNote: $('#shelf-note'),
  shelfList: $('#shelf-list'),
  article: $('#article'),
  lexicon: $('#lexicon'),
  vocabPanel: $('#vocab-panel'),
  vocabBody: $('#vocab-body'),
  vocabCount: $('#vocab-count'),
  review: $('#review'),
  toast: $('#toast'),
}

/* ── 小道具 ──────────────────────────────────────────────── */

const escapeHtml = s =>
  String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  )

let toastTimer
function toast(message, tone = 'plain') {
  el.toast.textContent = message
  el.toast.dataset.tone = tone
  el.toast.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.toast.hidden = true }, 4200)
}

function formatDate(value) {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
}

/* ── 起動 ────────────────────────────────────────────────── */

async function boot() {
  refreshVocabCount()
  bindGlobalEvents()

  try {
    const info = await api.fetchSections()
    state.sections = info.sections
    state.translationAvailable = info.translation
  } catch {
    state.sections = [{ id: 'all', en: 'All', ja: '全ての報せ' }]
    state.translationAvailable = false
  }

  renderOracle()
  renderSectionSelect()
  await loadShelf(state.section)
}

function renderOracle() {
  if (state.translationAvailable) {
    el.oracle.textContent = '✦ 解読機構 応答あり'
    el.oracle.dataset.live = 'true'
    el.oracle.title = 'Claude による翻訳・語釈が利用できます'
  } else {
    el.oracle.textContent = '✧ 解読機構 沈黙'
    el.oracle.dataset.live = 'false'
    el.oracle.title = 'ANTHROPIC_API_KEY 未設定。英文の閲読と語彙帳は利用できます'
  }
}

function renderSectionSelect() {
  el.sectionSelect.innerHTML = state.sections
    .map(s => `<option value="${s.id}">${escapeHtml(s.ja)} — ${escapeHtml(s.en)}</option>`)
    .join('')
  el.sectionSelect.value = state.section
  el.sectionSelect.addEventListener('change', () => {
    state.section = el.sectionSelect.value
    store.setSetting('section', state.section)
    loadShelf(state.section)
  })
}

/* ── 書架 ────────────────────────────────────────────────── */

async function loadShelf(section) {
  showShelf()
  el.shelfNote.textContent = 'The Register より取得中…'
  el.shelfList.innerHTML = ''

  try {
    const data = await api.fetchFeed(section)
    state.items = data.items
    renderShelf()
  } catch (err) {
    el.shelfNote.textContent = `取得できませんでした — ${err.message}`
  }
}

function renderShelf() {
  const meta = state.sections.find(s => s.id === state.section)
  el.shelfTitle.textContent = meta ? `書架 — ${meta.ja}` : '書架'
  el.shelfNote.innerHTML =
    `${state.items.length} 篇。出典 <a href="https://www.theregister.com" target="_blank" rel="noopener">The Register</a>。` +
    `<span class="ft-hint">文をクリックで和訳、語をダブルクリックで語釈。</span>`

  el.shelfList.innerHTML = state.items
    .map((item, i) => {
      const m = item.metrics
      const done = store.isRead(item.id)
      return `
        <li class="ft-card${done ? ' is-read' : ''}" data-index="${i}" tabindex="0" role="button">
          <div class="ft-card-top">
            <span class="ft-band" data-band="${m.band.id}">${m.band.ja}</span>
            <span class="ft-card-date">${formatDate(item.publishedAt)}</span>
            ${done ? '<span class="ft-read-mark" title="読了">読了</span>' : ''}
          </div>
          ${item.kicker ? `<p class="ft-kicker">${escapeHtml(item.kicker)}</p>` : ''}
          <h3 class="ft-card-title">${escapeHtml(item.title)}</h3>
          ${item.standfirst ? `<p class="ft-standfirst">${escapeHtml(item.standfirst)}</p>` : ''}
          <div class="ft-card-metrics">
            <span>${m.wordCount} 語</span>
            <span>約 ${m.minutes} 分</span>
            <span>平均 ${m.avgSentenceLen} 語/文</span>
            <span>長語率 ${m.longWordRatio}%</span>
          </div>
        </li>`
    })
    .join('')

  el.shelfList.querySelectorAll('.ft-card').forEach(card => {
    const open = () => openArticle(Number(card.dataset.index))
    card.addEventListener('click', open)
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() }
    })
  })
}

function showShelf() {
  el.shelf.hidden = false
  el.article.hidden = true
  state.article = null
  state.focus = null
}

/* ── 記事 ────────────────────────────────────────────────── */

function openArticle(index) {
  const item = state.items[index]
  if (!item) return

  state.article = {
    ...item,
    // ブロックは配信側では作られない。取得層が文をまとめて構成している
    blocks: item.blocks,
  }
  state.translations = store.getTranslations(item.id)
  state.focus = null
  store.markRead(item.id)

  renderArticle()
  el.shelf.hidden = true
  el.article.hidden = false
  window.scrollTo({ top: 0 })
}

function renderArticle() {
  const a = state.article
  const m = a.metrics

  const body = a.blocks
    .map((block, pi) => {
      const cached = state.translations[pi]
      const sentences = block.sentences
        .map((s, si) => {
          const ja = cached?.sentences?.find(x => x.index === si)?.ja
          return `
            <span class="ft-s" data-p="${pi}" data-s="${si}" tabindex="0">
              <span class="ft-en">${escapeHtml(s)}</span>
              <span class="ft-ja"${ja ? '' : ' hidden'}>${escapeHtml(ja ?? '')}</span>
            </span>`
        })
        .join(' ')

      return `
        <div class="ft-p" data-p="${pi}">
          <div class="ft-p-gutter">
            <button class="ft-p-btn" type="button" data-p="${pi}" title="この一節を解読 (A)">訳</button>
            <span class="ft-p-num">${pi + 1}</span>
          </div>
          <p class="ft-p-body">${sentences}</p>
          <div class="ft-notes" data-p="${pi}">${renderNotes(cached?.notes)}</div>
        </div>`
    })
    .join('')

  el.article.innerHTML = `
    <div class="ft-article-head">
      <button class="ft-btn ft-btn-sm ft-back-btn" type="button" id="back-to-shelf">← 書架へ</button>
      ${a.kicker ? `<p class="ft-kicker">${escapeHtml(a.kicker)}</p>` : ''}
      <h2 class="ft-title">${escapeHtml(a.title)}</h2>
      <p class="ft-title-ja" id="title-ja" hidden></p>
      ${a.standfirst ? `<p class="ft-standfirst-lead">${escapeHtml(a.standfirst)}</p>` : ''}
      <div class="ft-article-meta">
        <span class="ft-band" data-band="${m.band.id}">${m.band.ja} / ${m.band.en}</span>
        <span>${m.wordCount} 語</span>
        <span>約 ${m.minutes} 分</span>
        <span>${formatDate(a.publishedAt)}</span>
        <a href="${escapeHtml(a.link)}" target="_blank" rel="noopener">原文を The Register で読む ↗</a>
      </div>
      <div class="ft-toolbar">
        <button class="ft-btn ft-btn-sm" type="button" id="reveal-all">全訳を出す</button>
        <button class="ft-btn ft-btn-sm" type="button" id="hide-all">訳を隠す</button>
        <span class="ft-hint">文をクリック → 和訳 ／ 語をダブルクリック → 語釈 ／ J K Space A</span>
      </div>
    </div>
    <div class="ft-body">${body}</div>
    <footer class="ft-article-foot">
      <p>本文の著作権は The Register に帰属します。本装置は配信フィードを学習目的で表示しているに過ぎません。</p>
      <a href="${escapeHtml(a.link)}" target="_blank" rel="noopener">${escapeHtml(a.link)}</a>
    </footer>`

  bindArticleEvents()
  if (state.translationAvailable) translateTitle()
}

function renderNotes(notes) {
  if (!notes?.length) return ''
  const KIND = {
    idiom: '成句', pun: '掛詞', slang: '俗語',
    jargon: '業界語', allusion: '典拠', grammar: '語法',
  }
  return `
    <ul class="ft-note-list">
      ${notes
        .map(n => `
          <li class="ft-note" data-kind="${escapeHtml(n.kind)}">
            <span class="ft-note-kind">${KIND[n.kind] ?? n.kind}</span>
            <span class="ft-note-term">${escapeHtml(n.term)}</span>
            <span class="ft-note-ja">${escapeHtml(n.ja)}</span>
          </li>`)
        .join('')}
    </ul>`
}

function bindArticleEvents() {
  $('#back-to-shelf').addEventListener('click', () => { showShelf(); renderShelf() })
  $('#reveal-all').addEventListener('click', revealAll)
  $('#hide-all').addEventListener('click', () => {
    el.article.querySelectorAll('.ft-ja').forEach(n => { n.hidden = true })
    el.article.querySelectorAll('.ft-s').forEach(n => n.classList.remove('is-open'))
  })

  el.article.querySelectorAll('.ft-p-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation()
      openParagraph(Number(btn.dataset.p))
    })
  })

  el.article.querySelectorAll('.ft-s').forEach(node => {
    node.addEventListener('click', () => {
      setFocus(node)
      toggleSentence(node)
    })
    node.addEventListener('focus', () => setFocus(node, false))
    node.addEventListener('dblclick', onWordLookup)
  })
}

function setFocus(node, scroll = false) {
  el.article.querySelectorAll('.ft-s.is-focus').forEach(n => n.classList.remove('is-focus'))
  node.classList.add('is-focus')
  state.focus = node
  if (scroll) node.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

/* ── 解読 ────────────────────────────────────────────────── */

async function toggleSentence(node) {
  const jaNode = node.querySelector('.ft-ja')

  if (jaNode.textContent) {
    jaNode.hidden = !jaNode.hidden
    node.classList.toggle('is-open', !jaNode.hidden)
    return
  }
  await openParagraph(Number(node.dataset.p))
}

/** 段落をまとめて解読する。文単位で投げると照応と文脈が失われるため。 */
async function openParagraph(pi) {
  const paraNode = el.article.querySelector(`.ft-p[data-p="${pi}"]`)

  if (state.translations[pi]) return applyTranslation(pi, state.translations[pi])
  if (!state.translationAvailable) {
    toast('解読機構が沈黙しています。.env に ANTHROPIC_API_KEY を設定してください', 'warn')
    return
  }
  if (state.pending.has(pi)) return

  state.pending.add(pi)
  paraNode?.classList.add('is-decoding')

  try {
    const block = state.article.blocks[pi]
    const result = await api.requestTranslation({
      sentences: block.sentences,
      title: state.article.title,
      // 直前のブロックを文脈として渡す（訳出はさせない）
      context: pi > 0 ? state.article.blocks[pi - 1].sentences.join(' ') : '',
    })
    state.translations[pi] = result
    store.saveTranslation(state.article.id, pi, result)
    applyTranslation(pi, result)
  } catch (err) {
    toast(`解読できませんでした — ${err.message}`, 'warn')
  } finally {
    state.pending.delete(pi)
    paraNode?.classList.remove('is-decoding')
  }
}

function applyTranslation(pi, result) {
  for (const { index, ja } of result.sentences ?? []) {
    const node = el.article.querySelector(`.ft-s[data-p="${pi}"][data-s="${index}"]`)
    if (!node) continue
    const jaNode = node.querySelector('.ft-ja')
    jaNode.textContent = ja
    jaNode.hidden = false
    node.classList.add('is-open')
  }
  const notes = el.article.querySelector(`.ft-notes[data-p="${pi}"]`)
  if (notes) notes.innerHTML = renderNotes(result.notes)
}

async function revealAll() {
  const total = state.article.blocks.length
  const uncached = state.article.blocks.filter((_, i) => !state.translations[i]).length

  if (uncached > 6 && !confirm(`未解読の一節が ${uncached} あります。まとめて解読しますか？`)) return

  for (let i = 0; i < total; i++) {
    // 直列に回す。並列にすると段落順に訳が湧かず、読みながらの学習に向かない
    await openParagraph(i)
  }
}

async function translateTitle() {
  const node = $('#title-ja')
  const cached = state.translations.title
  if (cached) {
    node.textContent = cached
    node.hidden = false
    return
  }
  try {
    const result = await api.requestTranslation({
      sentences: [state.article.title],
      title: state.article.title,
    })
    const ja = result.sentences?.[0]?.ja
    if (!ja) return
    state.translations.title = ja
    store.saveTranslation(state.article.id, 'title', ja)
    node.textContent = ja
    node.hidden = false
  } catch { /* 見出し訳は補助情報。失敗しても本文の読解は続けられる */ }
}

/* ── 語釈 ────────────────────────────────────────────────── */

async function onWordLookup(e) {
  const selection = window.getSelection()
  const raw = selection?.toString().trim()
  if (!raw) return

  // ダブルクリックが拾うのは 1 語のはず。句読点だけは落とす
  const word = raw.replace(/^[^A-Za-z'’-]+|[^A-Za-z'’-]+$/g, '')
  if (!word || /\s/.test(word)) return

  e.stopPropagation()
  const sentenceNode = e.currentTarget
  const sentence = sentenceNode.querySelector('.ft-en').textContent

  const cached = store.getGloss(word, sentence)
  if (cached) return showLexicon(cached, sentence, e)

  if (!state.translationAvailable) {
    toast('解読機構が沈黙しています。語釈には API キーが必要です', 'warn')
    return
  }

  showLexicon({ word, pending: true }, sentence, e)
  try {
    const gloss = await api.requestGloss({ word, sentence })
    store.saveGloss(word, sentence, gloss)
    showLexicon(gloss, sentence, e)
  } catch (err) {
    showLexicon({ word, error: err.message }, sentence, e)
  }
}

function showLexicon(gloss, sentence, event) {
  const REGISTER = {
    neutral: '中立', formal: '硬い', casual: '砕けた',
    slang: '俗語', technical: '専門',
  }

  el.lexicon.innerHTML = gloss.pending
    ? `<div class="ft-lex-head"><span class="ft-lex-word">${escapeHtml(gloss.word)}</span></div>
       <p class="ft-lex-pending">解読中…</p>`
    : gloss.error
      ? `<div class="ft-lex-head"><span class="ft-lex-word">${escapeHtml(gloss.word)}</span></div>
         <p class="ft-lex-error">${escapeHtml(gloss.error)}</p>`
      : `
        <div class="ft-lex-head">
          <span class="ft-lex-word">${escapeHtml(gloss.word)}</span>
          ${gloss.lemma && gloss.lemma.toLowerCase() !== gloss.word.toLowerCase()
            ? `<span class="ft-lex-lemma">← ${escapeHtml(gloss.lemma)}</span>` : ''}
          <span class="ft-lex-pos">${escapeHtml(gloss.pos)}</span>
          <span class="ft-lex-reg" data-reg="${escapeHtml(gloss.register)}">${REGISTER[gloss.register] ?? gloss.register}</span>
        </div>
        <p class="ft-lex-ja">${escapeHtml(gloss.ja)}</p>
        ${gloss.note ? `<p class="ft-lex-note">${escapeHtml(gloss.note)}</p>` : ''}
        ${gloss.example ? `<p class="ft-lex-ex">${escapeHtml(gloss.example)}</p>` : ''}
        <div class="ft-lex-actions">
          <button class="ft-btn ft-btn-sm" type="button" id="lex-save">語彙帳に加える</button>
          <button class="ft-btn ft-btn-sm" type="button" id="lex-close">閉じる</button>
        </div>`

  el.lexicon.hidden = false
  positionLexicon(event)

  $('#lex-close')?.addEventListener('click', closeLexicon)
  $('#lex-save')?.addEventListener('click', () => {
    const { added } = store.addVocab({
      word: gloss.word,
      lemma: gloss.lemma ?? gloss.word,
      pos: gloss.pos,
      ja: gloss.ja,
      note: gloss.note,
      example: gloss.example,
      register: gloss.register,
      sentence,
      articleTitle: state.article?.title ?? '',
      articleLink: state.article?.link ?? '',
    })
    refreshVocabCount()
    toast(added ? `「${gloss.word}」を語彙帳に加えました` : 'すでに語彙帳にあります')
    closeLexicon()
  })
}

function positionLexicon(event) {
  const pad = 12
  const rect = el.lexicon.getBoundingClientRect()
  let x = (event.clientX ?? window.innerWidth / 2) - rect.width / 2
  let y = (event.clientY ?? 100) + 20

  x = Math.min(Math.max(pad, x), window.innerWidth - rect.width - pad)
  if (y + rect.height > window.innerHeight - pad) {
    y = Math.max(pad, (event.clientY ?? 100) - rect.height - 16)
  }
  el.lexicon.style.left = `${x}px`
  el.lexicon.style.top = `${y}px`
}

function closeLexicon() {
  el.lexicon.hidden = true
}

/* ── 語彙帳 ──────────────────────────────────────────────── */

function refreshVocabCount() {
  const list = store.getVocab()
  el.vocabCount.textContent = String(list.length)
  el.vocabCount.dataset.due = String(store.dueVocab().length)
}

function renderVocab() {
  const list = store.getVocab()
  const due = store.dueVocab().length

  if (!list.length) {
    el.vocabBody.innerHTML =
      '<p class="ft-empty">まだ何も記されていません。本文中の語をダブルクリックして加えてください。</p>'
    return
  }

  el.vocabBody.innerHTML = `
    <p class="ft-vocab-summary">${list.length} 語 ／ 復習期限を迎えたもの ${due} 語</p>
    <ul class="ft-vocab-list">
      ${list
        .map(v => `
          <li class="ft-vocab-item" data-id="${v.id}">
            <div class="ft-vocab-top">
              <span class="ft-vocab-word">${escapeHtml(v.lemma || v.word)}</span>
              <span class="ft-lex-pos">${escapeHtml(v.pos ?? '')}</span>
              <button class="ft-vocab-del" type="button" data-id="${v.id}" title="削除">✕</button>
            </div>
            <p class="ft-vocab-ja">${escapeHtml(v.ja ?? '')}</p>
            ${v.note ? `<p class="ft-vocab-note">${escapeHtml(v.note)}</p>` : ''}
            <p class="ft-vocab-src">${escapeHtml(v.sentence ?? '')}</p>
            ${v.articleLink
              ? `<a class="ft-vocab-link" href="${escapeHtml(v.articleLink)}" target="_blank" rel="noopener">${escapeHtml(v.articleTitle)} ↗</a>`
              : ''}
            <p class="ft-vocab-stat">${v.correct}/${v.seen} 正答</p>
          </li>`)
        .join('')}
    </ul>`

  el.vocabBody.querySelectorAll('.ft-vocab-del').forEach(btn => {
    btn.addEventListener('click', () => {
      store.removeVocab(btn.dataset.id)
      refreshVocabCount()
      renderVocab()
    })
  })
}

function exportVocab() {
  const list = store.getVocab()
  if (!list.length) return toast('書き出すものがありません', 'warn')

  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`
  const rows = [
    ['lemma', 'pos', 'ja', 'note', 'example', 'sentence', 'article', 'url', 'addedAt'],
    ...list.map(v => [v.lemma, v.pos, v.ja, v.note, v.example, v.sentence, v.articleTitle, v.articleLink, v.addedAt]),
  ]
  // Excel / Anki が UTF-8 と解釈できるよう BOM を付ける
  const csv = '﻿' + rows.map(r => r.map(esc).join(',')).join('\n')

  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `foreign-tongue-vocab-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
  toast(`${list.length} 語を書き出しました`)
}

/* ── 復習 ────────────────────────────────────────────────── */

const session = { queue: [], current: null, shown: false }

function startReview() {
  const due = store.dueVocab()
  const pool = due.length ? due : store.getVocab()
  if (!pool.length) return toast('復習する語がありません', 'warn')

  session.queue = [...pool].sort(() => Math.random() - 0.5).slice(0, 20)
  el.vocabPanel.hidden = true
  nextCard()
}

function nextCard() {
  session.current = session.queue.shift() ?? null
  session.shown = false

  if (!session.current) {
    el.review.hidden = true
    refreshVocabCount()
    toast('復習を終えました')
    return
  }
  renderCard()
  el.review.hidden = false
}

function renderCard() {
  const v = session.current

  el.review.innerHTML = `
    <div class="ft-card-face">
      <p class="ft-review-count">残り ${session.queue.length + 1}</p>
      <h3 class="ft-review-word">${escapeHtml(v.lemma || v.word)}</h3>
      <p class="ft-review-sentence">${escapeHtml(v.sentence ?? '')}</p>
      ${session.shown
        ? `<div class="ft-review-back">
             <p class="ft-review-ja">${escapeHtml(v.ja ?? '')}</p>
             ${v.note ? `<p class="ft-review-note">${escapeHtml(v.note)}</p>` : ''}
             ${v.example ? `<p class="ft-review-ex">${escapeHtml(v.example)}</p>` : ''}
           </div>
           <div class="ft-review-actions">
             <button class="ft-btn ft-btn-sm" type="button" id="rv-no">思い出せず</button>
             <button class="ft-btn ft-btn-sm ft-btn-gold" type="button" id="rv-yes">覚えていた</button>
           </div>`
        : `<div class="ft-review-actions">
             <button class="ft-btn ft-btn-sm ft-btn-gold" type="button" id="rv-show">意味を見る</button>
             <button class="ft-btn ft-btn-sm" type="button" id="rv-quit">やめる</button>
           </div>`}
    </div>`

  $('#rv-show')?.addEventListener('click', () => { session.shown = true; renderCard() })
  $('#rv-quit')?.addEventListener('click', () => { el.review.hidden = true; refreshVocabCount() })
  $('#rv-yes')?.addEventListener('click', () => { store.gradeVocab(session.current.id, true); nextCard() })
  $('#rv-no')?.addEventListener('click', () => { store.gradeVocab(session.current.id, false); nextCard() })
}

/* ── 全体のイベント ──────────────────────────────────────── */

function bindGlobalEvents() {
  $('#vocab-open').addEventListener('click', () => {
    renderVocab()
    el.vocabPanel.hidden = false
  })
  $('#vocab-close').addEventListener('click', () => { el.vocabPanel.hidden = true })
  $('#vocab-export').addEventListener('click', exportVocab)
  $('#vocab-review').addEventListener('click', startReview)

  document.addEventListener('click', e => {
    if (!el.lexicon.hidden && !el.lexicon.contains(e.target) && !e.target.closest('.ft-s')) {
      closeLexicon()
    }
  })

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeLexicon()
      el.vocabPanel.hidden = true
      el.review.hidden = true
      return
    }

    // 復習中はカード操作を優先
    if (!el.review.hidden) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); ($('#rv-show') ?? $('#rv-yes'))?.click() }
      if (e.key === '1' || e.key.toLowerCase() === 'n') $('#rv-no')?.click()
      if (e.key === '2' || e.key.toLowerCase() === 'y') $('#rv-yes')?.click()
      return
    }

    if (el.article.hidden) return
    if (e.target.matches('input, textarea, select')) return

    const key = e.key.toLowerCase()
    if (key === 'j' || key === 'k') {
      e.preventDefault()
      moveFocus(key === 'j' ? 1 : -1)
    } else if (e.key === ' ') {
      e.preventDefault()
      if (state.focus) toggleSentence(state.focus)
    } else if (key === 'a') {
      e.preventDefault()
      if (state.focus) openParagraph(Number(state.focus.dataset.p))
    }
  })
}

function moveFocus(delta) {
  const nodes = [...el.article.querySelectorAll('.ft-s')]
  if (!nodes.length) return
  const at = state.focus ? nodes.indexOf(state.focus) : -1
  const next = nodes[Math.min(Math.max(0, at + delta), nodes.length - 1)]
  if (next) setFocus(next, true)
}

boot()
