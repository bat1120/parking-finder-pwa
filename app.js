'use strict';
/*
 * 내 차 어디 — 지하주차장 주차 위치 기록/찾기 PWA.
 * 서버 없음: 모든 데이터(사진 포함)는 이 폰의 localStorage에만 저장된다.
 */

const LS_CUR = 'parking:current:v1';   // 현재 주차 위치 1건
const LS_HIST = 'parking:history:v1';  // 최근 기록 목록
const HIST_MAX = 8;
const FLOORS = ['지상', 'B1', 'B2', 'B3', 'B4', 'B5'];

// --- 저장소 ---------------------------------------------------------------
function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
function save(key, val) { localStorage.setItem(key, JSON.stringify(val)); }

let current = load(LS_CUR, null);
let history = load(LS_HIST, []);

// 저장 중 용량 초과(QuotaExceeded) 시 오래된 기록의 사진부터 버리고 재시도.
function persist() {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      save(LS_CUR, current);
      save(LS_HIST, history);
      return true;
    } catch (e) {
      // 사진이 남아있는 가장 오래된 항목의 사진을 제거
      const idx = [...history].reverse().findIndex((h) => h.photo);
      if (idx === -1) { alert('저장 공간이 부족합니다. 사진 없이 기록만 저장됐어요.'); return false; }
      history[history.length - 1 - idx].photo = null;
    }
  }
  return false;
}

// --- 유틸 -----------------------------------------------------------------
const $ = (id) => document.getElementById(id);

function timeAgo(ts) {
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return '방금 전';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}
function absTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function floorLabel(f) { return f === '지상' ? '지상' : '지하 ' + f; }

// 위치 한 줄 텍스트: "지하 B2 · A구역 · 기둥 15"
function spotText(rec) {
  const parts = [];
  if (rec.floor) parts.push(floorLabel(rec.floor));
  if (rec.zone) parts.push(rec.zone + '구역');
  if (rec.pillar) parts.push('기둥 ' + rec.pillar);
  return parts.join(' · ');
}

// --- 사진 압축 ------------------------------------------------------------
let pendingPhoto = null; // 기록 화면에서 찍은 사진(dataURL)

function compressImage(file, maxDim = 1280, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('파일 읽기 실패'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('이미지 디코딩 실패'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// --- 화면 전환 ------------------------------------------------------------
function showHome() {
  $('record').classList.add('hidden');
  $('home').classList.remove('hidden');
  renderHome();
}
function showRecord() {
  // 입력 초기화 — 현재 위치를 기본값으로 미리 채워 다음 기록을 빠르게.
  pendingPhoto = null;
  $('photoPreview').classList.add('hidden');
  $('photoPlaceholder').classList.remove('hidden');
  $('zoneInput').value = '';
  $('pillarInput').value = '';
  $('noteInput').value = '';
  selectedFloor = current?.floor || 'B2';
  renderFloorChips();
  $('home').classList.add('hidden');
  $('record').classList.remove('hidden');
}

// --- 렌더: 홈 -------------------------------------------------------------
function renderHome() {
  const card = $('currentCard');
  if (!current) {
    card.innerHTML = `
      <div class="empty">
        <span class="bigIcon">🚗</span>
        아직 기록된 주차 위치가 없어요.<br />아래 버튼으로 지금 위치를 남겨보세요.
      </div>`;
  } else {
    const photo = current.photo
      ? `<img class="cardPhoto" src="${current.photo}" alt="주차 사진" data-zoom="${current.photo}" />`
      : '';
    const spot = spotText(current) || '사진으로 기록됨';
    const note = current.note ? `<div class="spotNote">📝 ${escapeHtml(current.note)}</div>` : '';
    card.innerHTML = `
      <div class="card">
        ${photo}
        <div class="cardBody">
          <div class="spot">${escapeHtml(spot)}</div>
          <div class="spotMeta">${timeAgo(current.ts)} · ${absTime(current.ts)}에 주차</div>
          ${note}
        </div>
      </div>`;
  }
  renderHistory();
}

function renderHistory() {
  const wrap = $('historyWrap');
  const list = $('historyList');
  const items = history.slice(1); // 0번은 현재 위치라 제외
  if (items.length === 0) { wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');
  list.innerHTML = items.map((rec) => {
    const thumb = rec.photo
      ? `<img src="${rec.photo}" alt="" data-zoom="${rec.photo}" />`
      : `<img alt="" />`;
    return `
      <li class="histItem">
        ${thumb}
        <div class="hMain">
          <div class="hSpot">${escapeHtml(spotText(rec) || '사진 기록')}</div>
          <div class="hTime">${absTime(rec.ts)}</div>
        </div>
      </li>`;
  }).join('');
}

// --- 렌더: 층 칩 ----------------------------------------------------------
let selectedFloor = 'B2';
function renderFloorChips() {
  $('floorRow').innerHTML = FLOORS.map((f) =>
    `<button type="button" class="chip ${f === selectedFloor ? 'on' : ''}" data-floor="${f}">${f}</button>`
  ).join('');
}

// --- 저장 -----------------------------------------------------------------
function saveRecord() {
  const rec = {
    id: Date.now(),
    ts: Date.now(),
    floor: selectedFloor,
    zone: $('zoneInput').value.trim(),
    pillar: $('pillarInput').value.trim(),
    note: $('noteInput').value.trim(),
    photo: pendingPhoto,
  };
  current = rec;
  history.unshift(rec);
  if (history.length > HIST_MAX) history = history.slice(0, HIST_MAX);
  persist();
  showHome();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// --- 이벤트 ---------------------------------------------------------------
$('btnNew').addEventListener('click', showRecord);
$('btnCancel').addEventListener('click', showHome);
$('btnSave').addEventListener('click', saveRecord);

$('floorRow').addEventListener('click', (e) => {
  const f = e.target.closest('.chip')?.dataset.floor;
  if (!f) return;
  selectedFloor = f;
  renderFloorChips();
});

$('photoInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    pendingPhoto = await compressImage(file);
    const prev = $('photoPreview');
    prev.src = pendingPhoto;
    prev.classList.remove('hidden');
    $('photoPlaceholder').classList.add('hidden');
  } catch (err) {
    alert('사진 처리 실패: ' + err.message);
  }
});

// 사진 탭 → 전체화면
document.addEventListener('click', (e) => {
  const zoom = e.target.dataset?.zoom;
  if (zoom) {
    $('lightboxImg').src = zoom;
    $('lightbox').classList.remove('hidden');
  }
});
$('lightbox').addEventListener('click', () => $('lightbox').classList.add('hidden'));

// --- 시작 -----------------------------------------------------------------
renderHome();

// 서비스워커 등록(오프라인·홈화면 설치). 상대경로라 GitHub Pages 하위경로에서도 동작.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('service-worker.js').catch(() => {});
  });
}
