/* Mapa das Áreas de Fiscalização – Campo Grande/MS (versão com planilha) */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const AREAS = window.AREAS_DATA; // [{id, fiscal, coords:[[lat,lng],...]}]
  const COL = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#0aa5a5', '#c9a400', '#f032e6', '#7a8f00', '#9a6324', '#800000', '#2c7a7b', '#000075', '#e6628a'];
  const colorOf = (id) => COL[(id - 1) % COL.length];
  const byId = {};
  AREAS.forEach((a) => (byId[a.id] = a));

  /* ---------- rodízio (sentido horário: área N -> N+1) ---------- */
  const DATAS = (window.RODIZIO && window.RODIZIO.datas) || [];
  const NA = AREAS.length;
  const fmtBR = (iso) => iso.split('-').reverse().join('/');
  function diaAnterior(iso) {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  function hojeISO() {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Campo_Grande' }).format(new Date()); }
    catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  const rotDe = (iso) => DATAS.filter((d) => iso >= d).length;
  // Na troca r, a área N é ocupada por quem estava na área N-r na distribuição atual.
  const fiscalDe = (id, r) => AREAS[(((id - 1 - (r === undefined ? state.rot : r)) % NA) + NA) % NA].fiscal;
  function vigenciaLabel(r) {
    const ini = r === 0 ? null : DATAS[r - 1];
    const fim = r < DATAS.length ? diaAnterior(DATAS[r]) : null;
    if (!ini) return 'Distribuição atual (até ' + fmtBR(fim) + ')';
    return fmtBR(ini) + (fim ? ' a ' + fmtBR(fim) : ' em diante');
  }

  const state = {
    fileName: '',
    headers: [],
    rows: [],
    results: [], // por linha: {lat,lng,area,status,precisao}
    markers: [], // por linha: marcador ou null
    filtro: '',
    rot: 0, // quantas trocas do rodízio já valem (0 = distribuição atual)
    running: false,
    cancel: false,
  };

  /* ---------- mapa ---------- */
  const map = L.map('map');
  const allPts = AREAS.flatMap((a) => a.coords);
  map.fitBounds(L.latLngBounds(allPts));
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const polys = {};
  AREAS.forEach((a) => {
    const p = L.polygon(a.coords, { color: colorOf(a.id), weight: 2, fillColor: colorOf(a.id), fillOpacity: 0.25 }).addTo(map);
    p.bindTooltip('Área ' + a.id, { permanent: true, direction: 'center', className: 'lbl' });
    p.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      L.popup().setLatLng(e.latlng).setContent(textNode('Área ' + a.id + ' — ' + fiscalDe(a.id))).openOn(map);
    });
    polys[a.id] = p;
  });
  const pointsLayer = L.layerGroup().addTo(map);
  let singleMarker = null;

  function textNode(t) {
    const d = document.createElement('div');
    d.textContent = t;
    return d;
  }

  /* ---------- geometria ---------- */
  function inRing(lat, lng, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[0] > lat) !== (b[0] > lat) && lng < ((b[1] - a[1]) * (lat - a[0])) / (b[0] - a[0]) + a[1]) c = !c;
    }
    return c;
  }
  function findArea(lat, lng) {
    const a = AREAS.find((x) => inRing(lat, lng, x.coords));
    return a ? a.id : null;
  }

  /* ---------- utilidades ---------- */
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function showRes(msg, cls) {
    const r = $('res');
    r.style.display = 'block';
    r.className = cls || '';
    r.textContent = msg;
  }
  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (v === null || v === undefined) return null;
    const s = String(v).trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return parseFloat(s);
  }
  function fixOrder(lat, lng) {
    // Aceita lat/lng trocados e longitude sem sinal (Brasil: lat -34..6, lng -74..-34)
    if (lng > 0 && lng < 80 && lat < 0) lng = -lng;
    if (lat < -34 || lat > 6 || lng < -74 || lng > -34) {
      if (lng >= -34 && lng <= 6 && lat >= -74 && lat <= -34) return [lng, lat];
    }
    return [lat, lng];
  }
  const validCoord = (lat, lng) => lat !== null && lng !== null && lat >= -34 && lat <= 6 && lng >= -74 && lng <= -34;
  function parseSingle(v) {
    if (typeof v === 'number') return null;
    const m = String(v).match(/-?\d+(?:[.,]\d+)?/g);
    if (!m || m.length < 2) return null;
    const lat = parseFloat(m[0].replace(',', '.')), lng = parseFloat(m[1].replace(',', '.'));
    return [lat, lng];
  }

  /* ---------- geocodificação ---------- */
  const CACHE_KEY = 'geocache_cgr_v1';
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch (e) { cache = {}; }
  function saveCache() { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* sem armazenamento */ } }

  async function nominatim(q) {
    if (Object.prototype.hasOwnProperty.call(cache, q)) return { hit: cache[q], fromCache: true };
    const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&accept-language=pt-BR&viewbox=-54.9,-20.3,-54.4,-20.65&q=' + encodeURIComponent(q);
    for (let t = 0; t < 2; t++) {
      const r = await fetch(url);
      if (r.status === 429 || r.status === 503) { await sleep(6000); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const hit = j.length ? [parseFloat(j[0].lat), parseFloat(j[0].lon)] : null;
      cache[q] = hit;
      saveCache();
      return { hit, fromCache: false };
    }
    throw new Error('Limite de consultas do serviço de busca atingido. Aguarde alguns minutos e tente de novo.');
  }
  const CG_OK = (p) => p && p[0] > -20.9 && p[0] < -20.0 && p[1] > -55.2 && p[1] < -54.2;

  // devolve {pt, precisao, network}
  async function geocodeAddress(rua, num, bairro) {
    const cidade = ', Campo Grande, MS, Brasil';
    const comNum = [rua, num].filter(Boolean).join(', ');
    const tentativas = [];
    if (num) tentativas.push([comNum + (bairro ? ', ' + bairro : '') + cidade, 'Endereço']);
    tentativas.push([rua + (bairro ? ', ' + bairro : '') + cidade, num ? 'Rua (sem número)' : 'Endereço']);
    if (bairro) tentativas.push([rua + cidade, num ? 'Rua (sem número)' : 'Endereço']);
    let network = false;
    for (const [q, prec] of tentativas) {
      const { hit, fromCache } = await nominatim(q);
      if (!fromCache) { network = true; await sleep(1100); }
      if (CG_OK(hit)) return { pt: hit, precisao: prec, network };
    }
    return { pt: null, precisao: '', network };
  }

  /* ---------- leitura da planilha ---------- */
  $('file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const ab = await f.arrayBuffer();
      const wb = XLSX.read(ab, { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
      if (aoa.length < 2) throw new Error('A planilha precisa ter uma linha de cabeçalho e ao menos uma linha de dados.');
      const seen = {};
      const headers = aoa[0].map((h, i) => {
        let n = String(h === '' ? 'Coluna ' + (i + 1) : h).trim();
        if (seen[n]) { seen[n]++; n += ' (' + seen[n] + ')'; } else seen[n] = 1;
        return n;
      });
      const rows = aoa.slice(1).filter((r) => r.some((c) => String(c).trim() !== ''));
      if (!rows.length) throw new Error('Nenhuma linha de dados encontrada.');
      resetData(false);
      state.fileName = f.name.replace(/\.[^.]+$/, '');
      state.headers = headers;
      state.rows = rows.map((r) => headers.map((_, i) => (r[i] === undefined ? '' : r[i])));
      buildMapping();
      $('btnClear').disabled = false;
      showRes('Planilha lida: ' + state.rows.length + ' linhas, ' + headers.length + ' colunas. Confirme as colunas e clique em "Processar".', 'ok');
    } catch (err) {
      showRes('Não consegui ler a planilha: ' + err.message, 'no');
    }
  });

  function fillSelect(sel, optional, guessFn) {
    sel.textContent = '';
    if (optional) {
      const o = document.createElement('option');
      o.value = '-1'; o.textContent = '(nenhuma)';
      sel.appendChild(o);
    }
    state.headers.forEach((h, i) => {
      const o = document.createElement('option');
      o.value = String(i); o.textContent = h;
      sel.appendChild(o);
    });
    const g = state.headers.findIndex((h) => guessFn(norm(h)));
    sel.value = g >= 0 ? String(g) : optional ? '-1' : '0';
    return g;
  }
  function buildMapping() {
    $('mapping').hidden = false;
    const gLat = fillSelect($('cLat'), false, (h) => /^(lat|latitude|y)$/.test(h) || h.includes('latitude'));
    const gLng = fillSelect($('cLng'), false, (h) => /^(lng|lon|long|longitude|x)$/.test(h) || h.includes('longitude'));
    const gSingle = fillSelect($('cSingle'), false, (h) => h.includes('coordenad') || h.includes('geolocal'));
    const gAddr = fillSelect($('cAddr'), false, (h) => /endere|logradouro|^rua|address|^local/.test(h));
    fillSelect($('cNum'), true, (h) => /^(n|no|num|numero|nro)$/.test(h));
    fillSelect($('cBairro'), true, (h) => h.includes('bairro'));
    $('mode').value = gLat >= 0 && gLng >= 0 ? 'latlng' : gSingle >= 0 ? 'single' : gAddr >= 0 ? 'addr' : 'latlng';
    syncMode();
  }
  function syncMode() {
    const m = $('mode').value;
    document.querySelectorAll('#mapping [data-m]').forEach((l) => { l.hidden = l.dataset.m !== m; });
  }
  $('mode').addEventListener('change', syncMode);

  /* ---------- processamento ---------- */
  $('btnRun').addEventListener('click', run);
  $('btnCancel').addEventListener('click', () => { state.cancel = true; });

  async function run() {
    if (state.running || !state.rows.length) return;
    state.running = true; state.cancel = false;
    $('btnRun').disabled = true; $('btnCancel').hidden = false;
    $('btnDown').disabled = true; $('btnCsv').disabled = true; $('file').disabled = true;
    pointsLayer.clearLayers();
    state.results = new Array(state.rows.length).fill(null);
    state.markers = new Array(state.rows.length).fill(null);
    const mode = $('mode').value;
    const ci = (id) => parseInt($(id).value, 10);
    const n = state.rows.length;
    let done = 0, stopped = false;
    try {
      for (let i = 0; i < n; i++) {
        if (state.cancel) { stopped = true; break; }
        const row = state.rows[i];
        let pt = null, precisao = '';
        if (mode === 'latlng') {
          const la = parseNum(row[ci('cLat')]), lo = parseNum(row[ci('cLng')]);
          if (la !== null && lo !== null) { const [a, b] = fixOrder(la, lo); if (validCoord(a, b)) { pt = [a, b]; precisao = 'Coordenada da planilha'; } }
        } else if (mode === 'single') {
          const s = parseSingle(row[ci('cSingle')]);
          if (s) { const [a, b] = fixOrder(s[0], s[1]); if (validCoord(a, b)) { pt = [a, b]; precisao = 'Coordenada da planilha'; } }
        } else {
          const rua = String(row[ci('cAddr')] || '').trim();
          const numI = ci('cNum'), baiI = ci('cBairro');
          const num = numI >= 0 ? String(row[numI] || '').trim() : '';
          const bairro = baiI >= 0 ? String(row[baiI] || '').trim() : '';
          if (rua) {
            try {
              const g = await geocodeAddress(rua, num, bairro);
              pt = g.pt; precisao = g.precisao;
            } catch (err) {
              showRes('Parei na linha ' + (i + 2) + ': ' + err.message, 'no');
              stopped = true; break;
            }
          }
        }
        if (pt) {
          const area = findArea(pt[0], pt[1]);
          state.results[i] = { lat: pt[0], lng: pt[1], area, status: area ? 'Localizado' : 'Fora das áreas', precisao };
          addMarker(i);
        } else {
          state.results[i] = { lat: '', lng: '', area: null, status: 'Não localizado', precisao: '' };
        }
        done++;
        if (done % 5 === 0 || done === n) $('prog').textContent = 'Processando… ' + done + ' / ' + n;
        if (mode !== 'addr' && done % 200 === 0) await sleep(0);
      }
    } finally {
      state.running = false;
      $('btnRun').disabled = false; $('btnCancel').hidden = true; $('file').disabled = false;
      // linhas não processadas (cancelamento) ficam marcadas
      state.results = state.results.map((r) => r || { lat: '', lng: '', area: null, status: 'Não processado', precisao: '' });
      $('prog').textContent = stopped ? 'Interrompido em ' + done + ' / ' + n + ' linhas.' : 'Concluído: ' + n + ' linhas.';
      $('btnDown').disabled = false; $('btnCsv').disabled = false;
      applyFilter(); renderSide(); fitPoints();
    }
  }

  function addMarker(i) {
    const r = state.results[i];
    const cor = r.area ? colorOf(r.area) : '#555';
    const m = L.circleMarker([r.lat, r.lng], { radius: 6, color: '#fff', weight: 1.5, fillColor: cor, fillOpacity: 0.95, bubblingMouseEvents: false });
    m.bindPopup(() => popupFor(i));
    m.addTo(pointsLayer);
    state.markers[i] = m;
  }
  function fmt(v) {
    if (v instanceof Date) return v.toLocaleDateString('pt-BR');
    return String(v);
  }
  function popupFor(i) {
    const r = state.results[i];
    const box = document.createElement('div');
    const t = document.createElement('b');
    t.textContent = r.area ? 'Área ' + r.area + ' — ' + fiscalDe(r.area) : 'Fora das 14 áreas';
    box.appendChild(t);
    const ul = document.createElement('div');
    ul.style.marginTop = '4px';
    state.headers.slice(0, 8).forEach((h, k) => {
      const v = fmt(state.rows[i][k]);
      if (v === '') return;
      const d = document.createElement('div');
      d.textContent = h + ': ' + v;
      ul.appendChild(d);
    });
    box.appendChild(ul);
    return box;
  }
  function fitPoints() {
    const pts = state.results.filter((r) => r && r.lat !== '').map((r) => [r.lat, r.lng]);
    if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.1));
  }

  /* ---------- filtro por fiscal ---------- */
  function buildFilter() {
    const f = $('flt');
    const nomes = [...new Set(AREAS.map((a) => a.fiscal))].sort((a, b) => a.localeCompare(b, 'pt'));
    f.textContent = '';
    const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'Todos os fiscais'; f.appendChild(o0);
    nomes.forEach((n) => { const o = document.createElement('option'); o.value = n; o.textContent = n; f.appendChild(o); });
    f.addEventListener('change', () => {
      state.filtro = f.value;
      applyFilter();
      renderSide();
      if (state.filtro) {
        const ids = AREAS.filter((a) => fiscalDe(a.id) === state.filtro).map((a) => a.id);
        map.fitBounds(L.featureGroup(ids.map((id) => polys[id])).getBounds());
      }
    });
  }
  function applyFilter() {
    const fl = state.filtro;
    AREAS.forEach((a) => {
      const on = !fl || fiscalDe(a.id) === fl;
      polys[a.id].setStyle({ fillOpacity: on ? 0.28 : 0.03, opacity: on ? 1 : 0.2 });
    });
    state.results.forEach((r, i) => {
      const m = state.markers[i];
      if (!m || !r) return;
      const show = !fl || (r.area && fiscalDe(r.area) === fl);
      if (show) { if (!pointsLayer.hasLayer(m)) pointsLayer.addLayer(m); }
      else pointsLayer.removeLayer(m);
    });
  }

  /* ---------- painel lateral ---------- */
  function renderSide() {
    const s = $('side');
    s.textContent = '';
    const res = state.results;
    if (res.length) {
      const sum = document.createElement('div');
      sum.className = 'sum';
      const cnt = (st) => res.filter((r) => r && r.status === st).length;
      const lines = [
        'Linhas na planilha: ' + res.length,
        'Dentro das áreas: ' + cnt('Localizado'),
        'Fora das 14 áreas: ' + cnt('Fora das áreas'),
        'Não localizados: ' + cnt('Não localizado') + (cnt('Não processado') ? ' (+ ' + cnt('Não processado') + ' não processados)' : ''),
      ];
      lines.forEach((t) => { const d = document.createElement('div'); d.textContent = t; sum.appendChild(d); });
      const nl = res.map((r, i) => (r.status === 'Não localizado' ? i : -1)).filter((i) => i >= 0);
      if (nl.length) {
        const det = document.createElement('details');
        const sm = document.createElement('summary'); sm.textContent = 'Ver não localizados'; det.appendChild(sm);
        nl.slice(0, 50).forEach((i) => {
          const d = document.createElement('div');
          d.textContent = 'Linha ' + (i + 2) + ': ' + state.rows[i].slice(0, 3).map(fmt).filter(Boolean).join(' | ');
          det.appendChild(d);
        });
        if (nl.length > 50) { const d = document.createElement('div'); d.textContent = '… e mais ' + (nl.length - 50); det.appendChild(d); }
        sum.appendChild(det);
      }
      s.appendChild(sum);
    }
    AREAS.filter((a) => !state.filtro || fiscalDe(a.id) === state.filtro).forEach((a) => {
      const it = document.createElement('div');
      it.className = 'it';
      const sw = document.createElement('i'); sw.className = 'sw'; sw.style.background = colorOf(a.id);
      const box = document.createElement('div');
      const b = document.createElement('b'); b.textContent = 'Área ' + a.id;
      const sp = document.createElement('span'); sp.textContent = fiscalDe(a.id);
      box.appendChild(b); box.appendChild(sp);
      it.appendChild(sw); it.appendChild(box);
      if (res.length) {
        const n = document.createElement('div'); n.className = 'n';
        n.textContent = String(res.filter((r) => r && r.area === a.id).length);
        it.appendChild(n);
      }
      it.addEventListener('click', () => map.fitBounds(polys[a.id].getBounds()));
      s.appendChild(it);
    });
  }

  /* ---------- download ---------- */
  function buildAoa() {
    const usados = state.headers.map(norm);
    const nomeLivre = (n) => (usados.includes(norm(n)) ? n + ' (normalizada)' : n);
    const head = state.headers.concat([nomeLivre('Latitude'), nomeLivre('Longitude'), 'Área', 'Fiscal responsável', 'Vigência do rodízio', 'Situação', 'Precisão da localização']);
    const body = state.rows.map((row, i) => {
      const r = state.results[i] || { lat: '', lng: '', area: null, status: 'Não processado', precisao: '' };
      return row.concat([r.lat, r.lng, r.area ? 'Área ' + r.area : '', r.area ? fiscalDe(r.area) : '', vigenciaLabel(state.rot), r.status, r.precisao]);
    });
    return [head].concat(body);
  }
  $('btnDown').addEventListener('click', () => {
    const ws = XLSX.utils.aoa_to_sheet(buildAoa(), { cellDates: true });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Areas');
    XLSX.writeFile(wb, (state.fileName || 'planilha') + '_areas.xlsx', { cellDates: true });
  });
  $('btnCsv').addEventListener('click', () => {
    const ws = XLSX.utils.aoa_to_sheet(buildAoa(), { cellDates: true });
    const csv = '﻿' + XLSX.utils.sheet_to_csv(ws, { FS: ';' });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = (state.fileName || 'planilha') + '_areas.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  /* ---------- limpar ---------- */
  function resetData(clearFile) {
    pointsLayer.clearLayers();
    state.fileName = ''; state.headers = []; state.rows = []; state.results = []; state.markers = [];
    $('mapping').hidden = true;
    $('prog').textContent = '';
    $('btnDown').disabled = true; $('btnCsv').disabled = true;
    if (clearFile) { $('file').value = ''; $('btnClear').disabled = true; }
    applyFilter(); renderSide();
  }
  $('btnClear').addEventListener('click', () => {
    if (state.running) return;
    if (!confirm('Apagar os dados da planilha carregada e os pontos do mapa?')) return;
    resetData(true);
    $('res').style.display = 'none';
    map.fitBounds(L.latLngBounds(allPts));
  });

  /* ---------- busca avulsa ---------- */
  function locateOne(lat, lng, label) {
    if (singleMarker) map.removeLayer(singleMarker);
    singleMarker = L.circleMarker([lat, lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#111', fillOpacity: 1, bubblingMouseEvents: false }).addTo(map);
    const id = findArea(lat, lng);
    if (id) showRes(label + ' está na Área ' + id + ' — fiscal: ' + fiscalDe(id), 'ok');
    else showRes(label + ' não está dentro de nenhuma das 14 áreas.', 'no');
    map.setView([lat, lng], Math.max(map.getZoom(), 14));
  }
  async function buscar() {
    const q = $('q').value.trim();
    if (!q) return;
    const s = parseSingle(q);
    if (s && /^[-\d\s.,;]+$/.test(q)) {
      const [a, b] = fixOrder(s[0], s[1]);
      if (validCoord(a, b)) return locateOne(a, b, 'Coordenadas');
    }
    showRes('Buscando endereço…');
    try {
      const full = /campo grande/i.test(q) ? q : q + ', Campo Grande, MS, Brasil';
      const { hit } = await nominatim(full);
      if (!CG_OK(hit)) return showRes('Endereço não encontrado. Inclua o bairro ou use coordenadas.', 'no');
      locateOne(hit[0], hit[1], q);
    } catch (err) {
      showRes('Busca indisponível agora: ' + err.message, 'no');
    }
  }
  $('go').addEventListener('click', buscar);
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscar(); });
  map.on('click', (e) => locateOne(e.latlng.lat, e.latlng.lng, 'Ponto clicado'));

  function buildVigencia() {
    const v = $('vig');
    v.textContent = '';
    for (let r = 0; r <= DATAS.length; r++) {
      const o = document.createElement('option');
      o.value = String(r);
      o.textContent = 'Rodízio: ' + vigenciaLabel(r);
      v.appendChild(o);
    }
    v.value = String(state.rot);
    const hoje = hojeISO();
    const prox = DATAS.find((d) => d > hoje);
    $('rodNote').textContent = 'Rodízio trimestral no sentido horário (cada fiscal passa para a área seguinte; a 14 volta para a 1). ' +
      (prox ? 'Próxima troca: ' + fmtBR(prox) + '.' : 'Não há novas trocas programadas.');
    v.addEventListener('change', () => {
      state.rot = parseInt(v.value, 10);
      applyFilter();
      renderSide();
      if (state.filtro) {
        const ids = AREAS.filter((a) => fiscalDe(a.id) === state.filtro).map((a) => a.id);
        if (ids.length) map.fitBounds(L.featureGroup(ids.map((id) => polys[id])).getBounds());
      }
    });
  }

  state.rot = rotDe(hojeISO());
  buildVigencia();
  buildFilter();
  renderSide();
})();
