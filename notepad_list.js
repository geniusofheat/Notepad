/* ============================================================
   NOTEPAD FOLDER PAGES — same look and nesting as the Shopping List.
   Folders can hold subfolders AND notes. Data: notes = [ folder ], folder =
   { id, title, items:[note], children:[folder] }, note = { id, title, content }.
   (The note editor itself lives in notepad_engine.js.)
   ============================================================ */
(function () {
  let path = [];            // folder ids opened, from the main page down
  let locked = false, editMode = false, editRef = null;
  let plusOpen = false, plusKind = null;
  let sel = new Set();      // checked in Edit: "f<id>" folder / "n<id>" note
  let mv = null;

  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CHECK_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const X_SVG = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
  const now = () => new Date().toISOString();

  /* small helpers for the folder pages: what the Back button says, the label above the title, the Lock button */
  const setBackLabel = (btnOrId, dest) => {
    const b = typeof btnOrId === 'string' ? document.getElementById(btnOrId) : btnOrId;
    if (b) b.textContent = '\u2190 Back';
  };
  const setPageLabel = (text) => {
    const e = document.getElementById('pageLabel');
    if (e) { e.textContent = text; e.style.display = text ? '' : 'none'; }
  };


  /* Root-level notes live in a reserved storage node inside the existing notes array.
     This keeps the existing array-based storage and Firebase sync format compatible. */
  const ROOT_STORAGE_ID = '__notepad_root_storage__';
  function rootStorage() {
    let store = notes.find((x) => x && x.id === ROOT_STORAGE_ID);
    if (!store) {
      store = { id: ROOT_STORAGE_ID, title: '__root_notes__', created: now(), updated: now(), items: [], children: [] };
      notes.push(store);
    }
    if (!Array.isArray(store.items)) store.items = [];
    if (!Array.isArray(store.children)) store.children = [];
    return store;
  }
  /* The main page holds top-level folders and its own notes. */
  const rootNode = () => ({ id: '', title: 'Notepad', items: rootStorage().items, children: notes });
  function nodeByPath(p) {
    let n = rootNode();
    for (const id of p) { const c = (n.children || []).find((x) => x.id === id); if (!c) break; n = c; }
    return n;
  }
  function curNode() {
    let n = rootNode();
    for (let i = 0; i < path.length; i++) {
      const c = n.children.find((x) => x.id === path[i]);
      if (!c) { path = path.slice(0, i); return n; }
      n = c;
    }
    return n;
  }
  const kids = (n) => { if (!n.children) n.children = []; if (!n.items) n.items = []; return n.children; };
  function findNote(id, arr) {
    for (const f of (arr || notes)) {
      const hit = (f.items || []).find((i) => i.id === id);
      if (hit) return { note: hit, folder: f };
      const deep = findNote(id, f.children);
      if (deep) return deep;
    }
    return null;
  }
  window.find_item = (id) => { const r = findNote(id); return r ? r.note : null; };
  const stamp = (n) => { n.updated = now(); };
  const save = () => { save_notes(); };

  /* everything below the rule on a folder's page is a note title; on the main page the rows are folders */
  const word = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const visibleFolders = (n) => (n.children || []).filter((f) => f.id !== ROOT_STORAGE_ID);
  const countLabel = (n) => {
    const folders = visibleFolders(n).length, itemCount = (n.items || []).length;
    if (folders && itemCount) return word(folders, 'folder', 'folders') + ' · ' + word(itemCount, 'note', 'notes');
    if (folders) return word(folders, 'folder', 'folders');
    if (itemCount) return word(itemCount, 'note', 'notes');
    return '0 folders';
  };
  const rowCount = (k) => { const c = visibleFolders(k).length, i = (k.items || []).length; return c || i ? countLabel(k) : 'Empty'; };

  function editBtn(kind, id, value, label, cls) {
    if (editRef && editRef.kind === kind && editRef.id === id) {
      return `<input class="text-input edit-in ${cls === 'title' ? 'title-edit' : ''}" data-kind="${kind}" data-id="${id}" placeholder="${label}" aria-label="${label}" value="${esc(value)}">`;
    }
    return `<button class="edit-tap ${cls || ''}" data-kind="${kind}" data-id="${id}">${esc(value)}</button>`;
  }

  /* description under a title: tap to edit (only in Edit mode); shown as small text otherwise */
  function descEdit(kind, id, value) {
    if (editRef && editRef.kind === kind && editRef.id === id) {
      return `<input class="text-input edit-in desc-edit" data-kind="${kind}" data-id="${id}" placeholder="Description" aria-label="Description" value="${esc(value)}">`;
    }
    return `<button class="edit-tap desc-tap ${value ? '' : 'desc-empty'}" data-kind="${kind}" data-id="${id}">${value ? esc(value) : '+ description'}</button>`;
  }
  const descHtml = (v) => v ? `<span class="row-desc">${esc(v)}</span>` : '';

  /* notes: a row each, tap to open */
  function noteRows(node) {
    const ed = editMode && !locked;
    return `<section class="node"><div class="rows">${node.items.map((n) => `
      <div class="row sub-row">
        ${ed
          ? `<button class="check-btn sel-btn ${sel.has('n' + n.id) ? 'sel-on' : ''}" onclick="toggleSel('n${n.id}')" aria-pressed="${sel.has('n' + n.id)}" aria-label="Select ${esc(n.title)} to move"><span class="box">${CHECK_SVG}</span></button>
             <div class="sub-name">${editBtn('note', n.id, n.title, 'Note title', '')}${descEdit('notedesc', n.id, n.desc || '')}</div>
             <button class="remove-btn" onclick="removeNote('${n.id}')" aria-label="Remove ${esc(n.title)}">${X_SVG}</button>`
          : `<button class="sub-open" onclick="openNoteRow('${n.id}')"><span class="row-name">${esc(n.title)}${descHtml(n.desc)}</span><span class="chev" aria-hidden="true">›</span></button>`}
      </div>`).join('')}</div></section>`;
  }

  function folderRows(list) {
    list = list.filter((k) => k.id !== ROOT_STORAGE_ID);
    if (!list.length) return '';
    const ed = editMode && !locked;
    return `<section class="node"><div class="rows">${list.map((k) => `
      <div class="row sub-row">
        ${ed
          ? `<button class="check-btn sel-btn ${sel.has('f' + k.id) ? 'sel-on' : ''}" onclick="toggleSel('f${k.id}')" aria-pressed="${sel.has('f' + k.id)}" aria-label="Select ${esc(k.title)} to move"><span class="box">${CHECK_SVG}</span></button>
             <div class="sub-name">${editBtn('list', k.id, k.title, 'Folder title', '')}${descEdit('listdesc', k.id, k.desc || '')}</div><span class="sub-count">${rowCount(k)}</span>
             <button class="remove-btn" onclick="removeList('${k.id}')" aria-label="Remove ${esc(k.title)}">${X_SVG}</button>`
          : `<button class="sub-open" onclick="openList('${k.id}')"><span class="row-name">${esc(k.title)}${descHtml(k.desc)}</span><span class="row-info">${rowCount(k)}</span><span class="chev" aria-hidden="true">›</span></button>`}
      </div>`).join('')}</div></section>`;
  }

  function addKinds() { return ['list', 'note']; }
  function setupHtml(node, isRoot) {
    const cancel = `<button class="remove-btn" onclick="plusCancel()" aria-label="Cancel">${X_SVG}</button>`;
    if (!plusKind) {
      const label = { list: '+ Folder', note: '+ Note' };
      return `<h2 class="setup-title">Setup instructions:</h2><div class="card setup-card">
        <p class="step-t">What would you like to add?</p>
        <div class="step-btns">${addKinds(node, isRoot).map((k) => `<button class="pill-sm" onclick="plusPick('${k}')">${label[k]}</button>`).join('')}${cancel}</div></div>`;
    }
    const word = plusKind === 'note' ? 'note' : 'folder';
    return `<h2 class="setup-title">Setup instructions:</h2><div class="card setup-card">
      <p class="step-t">Please type a name for your new ${word} and press save.</p>
      <div class="step-input"><input id="plusName" class="text-input" aria-label="Name of your ${word}">
        <button class="btn-dark" onclick="plusConfirm()">Save</button>${cancel}</div>
      <div class="step-input"><input id="plusDesc" class="text-input" placeholder="Description (optional)" aria-label="Description of your ${word}"></div></div>`;
  }

  const selFolderIds = () => new Set([...sel].filter((k) => k[0] === 'f').map((k) => k.slice(1)));

  function sectionHead(node, isRoot) {
    let btns = '';
    if (!locked) {
      if (!editMode) btns += `<button class="pill-sm add-plus-btn" onclick="plusTap()" aria-label="Add folder or note"><span class="plus-sign">+</span><span class="plus-word">Add</span></button>`;
      btns += `<button class="pill-sm ${editMode ? 'on' : ''}" id="editBtn" onclick="toggleEdit()">Edit</button>`;
    }
    const text = countLabel(node);
    const hasSel = selFolderIds().size > 0;
    const editBtns = editMode && !locked ? `<button class="pill-sm blue ${mv ? '' : 'act'}" id="editSaveBtn" onclick="toggleEdit()">Save</button><button class="pill-sm blue ${mv ? 'act' : ''}" id="moveBtn" onclick="openMove()">Move${sel.size ? ' (' + sel.size + ')' : ''}</button><span class="mv-gap"></span><button class="arrow-btn blue ${mv ? 'act' : ''}" onclick="fMove(-1)" ${hasSel ? '' : 'disabled'} aria-label="Move folder up">▲</button><button class="arrow-btn blue ${mv ? 'act' : ''}" onclick="fMove(1)" ${hasSel ? '' : 'disabled'} aria-label="Move folder down">▼</button>` : null;
    return `<div class="sec-head count-head"><h2 class="group-title">${text}</h2><div class="row-btns">${editBtns || btns}</div></div>`;
  }

  function renderList() {
    const node = curNode(), isRoot = path.length === 0;
    kids(node);
    const setup = plusOpen && !locked ? `<div class="setup-in">${setupHtml(node, isRoot)}</div>` : '';
    $('countBar').innerHTML = `<div class="sec-box">${sectionHead(node, isRoot)}${setup}</div>`;
    const list = $('notes-list');
    let html = '';
    if (visibleFolders(node).length) html += `<div class="sec-box"><div class="list-section-label">Folders:</div>${folderRows(node.children)}</div>`;
    if (node.items.length) html += `<div class="sec-box"><div class="list-section-label">Notes:</div>${noteRows(node)}</div>`;
    list.innerHTML = html;

    $('titleSlot').innerHTML = `<h1 id="pageTitle">${editMode && !locked && !isRoot ? editBtn('title', node.id, node.title, 'Folder title', 'title') : esc(node.title)}</h1>` + (isRoot ? '' : (editMode && !locked ? `<div class="page-desc">${descEdit('titledesc', node.id, node.desc || '')}</div>` : (node.desc ? `<div class="page-desc">${esc(node.desc)}</div>` : '')));
    const has = visibleFolders(node).length || node.items.length;
    setPageLabel(isRoot ? '' : 'FOLDER:');
    // Help button: on the same row as the FOLDER: label, far right. The main page has no label, so it stays beside the title.
    const hb = $('helpBtn'), labelRow = document.querySelector('#slPage .page-label-row'), titleLine = document.querySelector('#slPage .title-line');
    if (hb && labelRow && titleLine) { if (isRoot) { if (hb.parentNode !== titleLine) titleLine.appendChild(hb); } else if (hb.parentNode !== labelRow) labelRow.appendChild(hb); }
    $('slBack').classList.toggle('hidden', isRoot);
    setBackLabel('slBack', path.length > 1 ? nodeByPath(path.slice(0, -1)).title : 'Notepad');
    $('startHelp').classList.toggle('hidden', !isRoot);
    if (plusOpen && plusKind) { const i = $('plusName'); if (i) i.focus(); }
  }

  /* the two views: folder pages (#slPage) and the note editor */
  function showView(noteView) {
    $('slPage').style.display = noteView ? 'none' : '';
    const h = document.querySelector('header'); if (h) h.style.display = noteView ? '' : 'none';
    const m = document.querySelector('main'); if (m) m.style.display = noteView ? '' : 'none';
  }

  window.redraw_list = function () {
    if (nav.level === 'note') return;
    showView(false);
    $('note-editor-view').style.display = 'none';
    renderList();
  };
  window.render_breadcrumb = function () {};

  function go(p) { commitPending(); locked = false; sel = new Set(); path = p; plusOpen = false; plusKind = null; editRef = null; window.redraw_list(); window.scrollTo(0, 0); }
  window.openList = (id) => { if (!locked) go(path.concat([id])); };
  window.openPath = (k) => go(path.slice(0, k));
  window.go_home = () => { nav.level = 1; nav.item_id = null; go([]); };

  window.openNoteRow = (id) => { if (!locked) window.open_note(null, id); };
  window.open_note = function (_cat, item_id) {
    const r = findNote(item_id);
    if (!r) return;
    const item = r.note;
    nav.level = 'note'; nav.category_id = r.folder.id; nav.item_id = item_id;
    showView(true);
    $('notes-list-view').style.display = 'none';
    $('note-editor-view').style.display = 'block';
    document.querySelector('main').classList.add('hide-line');
    const tl = document.querySelector('header .title-line'); if (tl) tl.style.display = 'none';
    $('note-title-display').textContent = item.title;
    noteDescEditing = false; noteDescPaint();
    set_header_title('Note');
    reset_fmt_toolbar();
    $('note-textarea').innerHTML = item.content || '';
    wrap_loose_top_level();
    if (typeof load_fonts_in_html === 'function') load_fonts_in_html(item.content);
    reset_history();
    document.execCommand('defaultParagraphSeparator', false, 'div');
    show_back_btn();
    const backTitle = r.folder.id === ROOT_STORAGE_ID ? 'Notepad' : r.folder.title;
    setBackLabel('navBackBtn', backTitle); setBackLabel('headerBackBtn', backTitle);
    fit_note_area();
  };
  window.open_note_ = window.open_note;

  /* ---------- description bar on the note page ---------- */
  let noteDescEditing = false;
  function noteDescPaint() {
    const item = findNote(nav.item_id) ? findNote(nav.item_id).note : null, box = $('note-desc-display'), btns = $('noteDescBtns');
    const wrap = $('noteDescBox');
    if (!item || !box || !btns) return;
    if (noteDescEditing) {
      box.style.display = ''; if (wrap) wrap.classList.add('has-body');
      box.innerHTML = `<input id="noteDescIn" class="ndb-input" placeholder="Description" aria-label="Description" value="${esc(item.desc || '')}">`;
      btns.innerHTML = `<button class="ndb-btn" onclick="noteDescSave()">Save</button><button class="ndb-btn" onclick="noteDescCancel()">Cancel</button>`;
      const i = $('noteDescIn'); if (i) i.focus();
    } else {
      box.textContent = item.desc || ''; box.style.display = item.desc ? '' : 'none';
      if (wrap) wrap.classList.toggle('has-body', !!item.desc);
      btns.innerHTML = `<button class="ndb-btn" onclick="noteDescEdit()">${item.desc ? 'Edit' : '+ Add'}</button>`;
    }
  }
  window.noteDescEdit = () => { noteDescEditing = true; noteDescPaint(); };
  window.noteDescCancel = () => { noteDescEditing = false; noteDescPaint(); };
  window.noteDescSave = () => {
    const r = findNote(nav.item_id), i = $('noteDescIn');
    if (r && i) { const v = i.value.trim(); if (v) r.note.desc = v; else delete r.note.desc; r.note.updated = now(); save(); }
    noteDescEditing = false; noteDescPaint();
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && e.target.id === 'noteDescIn') { e.preventDefault(); window.noteDescSave(); } });

  window.back_one_level = function () {
    try { auto_save_current_note(); } catch (err) { console.error('Save on Back failed:', err); }
    try { reset_fmt_toolbar(); } catch (err) { console.error(err); }
    if (nav.level === 'note') {
      document.querySelector('main').classList.remove('hide-line');
      const tl = document.querySelector('header .title-line'); if (tl) tl.style.display = '';
      nav.level = 1; nav.item_id = null;
      hide_back_btn();
      window.redraw_list();
      return;
    }
    if (path.length) { go(path.slice(0, -1)); return; }
  };
  window.handleBack = () => window.back_one_level();

  /* ---------- Add + ---------- */
  window.plusTap = () => { plusOpen = true; plusKind = null; renderList(); };
  window.plusPick = (k) => { plusOpen = true; plusKind = k; renderList(); };
  window.plusCancel = () => { plusOpen = false; plusKind = null; renderList(); };
  window.plusConfirm = () => {
    const name = ($('plusName') || {}).value ? $('plusName').value.trim() : '';
    if (!name) return;
    const desc = ($('plusDesc') || {}).value ? $('plusDesc').value.trim() : '';
    const node = curNode(); kids(node);
    if (plusKind === 'list') node.children.unshift({ id: make_id(), title: name, desc: desc, created: now(), updated: now(), items: [], children: [] });
    else if (plusKind === 'note') node.items.unshift({ id: make_id(), title: name, desc: desc, content: '', created: now(), updated: now() });
    if (path.length) stamp(node);
    else if (plusKind === 'note') stamp(rootStorage());
    plusOpen = false; plusKind = null;
    renderList(); save();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest && e.target.closest('.setup-card') && e.target.tagName === 'INPUT') { e.preventDefault(); window.plusConfirm(); }
  });

  /* ---------- remove ---------- */
  window.removeList = (id) => {
    const n = curNode(), k = n.children.find((x) => x.id === id);
    if (!k) return;
    if (((k.items || []).length || (k.children || []).length) && !confirm('Remove "' + k.title + '" and everything inside it?')) return;
    n.children.splice(n.children.indexOf(k), 1);
    if (path.length) stamp(n);
    renderList(); save();
  };
  window.removeNote = (id) => {
    const n = curNode(), k = n.items.find((x) => x.id === id);
    if (!k || !confirm('Remove the note "' + k.title + '"?')) return;
    n.items.splice(n.items.indexOf(k), 1);
    if (path.length) stamp(n); else stamp(rootStorage());
    renderList(); save();
  };

  /* ---------- Edit / Lock / Move ---------- */
  window.toggleSel = (key) => { if (sel.has(key)) sel.delete(key); else sel.add(key); renderList(); };
  window.toggleEdit = () => { commitPending(); editMode = !editMode; sel = new Set(); editRef = null; if (editMode) { plusOpen = false; plusKind = null; } renderList(); };
  window.fMove = (dir) => {
    const c = curNode().children, S = selFolderIds();
    if (!S.size) return;
    const swap = (i, j) => { const t = c[i]; c[i] = c[j]; c[j] = t; };
    if (dir < 0) { for (let i = 1; i < c.length; i++) if (S.has(c[i].id) && !S.has(c[i - 1].id)) swap(i, i - 1); }
    else { for (let i = c.length - 2; i >= 0; i--) if (S.has(c[i].id) && !S.has(c[i + 1].id)) swap(i, i + 1); }
    if (path.length) stamp(curNode());
    renderList(); save();
  };

  window.openMove = () => {
    if (!sel.size) { alert('Check what you want to move first.'); return; }
    mv = { path: [], msg: '' }; paintMove(); $('moveOverlay').style.display = 'flex'; setMoveActive(true);
  };
  function paintMove() {
    const here = nodeByPath(mv.path), skip = selFolderIds();
    const names = [rootNode()].concat(mv.path.map((_, i) => nodeByPath(mv.path.slice(0, i + 1))));
    $('moveCrumbs').innerHTML = names.map((n) => esc(n.title)).join(' › ');
    const list = kids(here).filter((c) => c.id !== ROOT_STORAGE_ID && !skip.has(c.id));
    $('moveList').innerHTML = list.length
      ? list.map((c) => `<button class="move-row" onclick="mvOpen('${c.id}')"><span>${esc(c.title)}</span><span class="chev" aria-hidden="true">›</span></button>`).join('')
      : `<p class="move-none">No folders inside ${esc(here.title)}.</p>`;
    $('moveUp').classList.toggle('hidden', !mv.path.length);
    $('moveMsg').textContent = mv.msg || '';
    $('moveSave').textContent = 'Save here: ' + here.title;
  }
  window.mvOpen = (id) => { mv.path.push(id); mv.msg = ''; paintMove(); };
  window.mvUp = () => { mv.path.pop(); mv.msg = ''; paintMove(); };
  window.mvCancel = () => { mv = null; $('moveOverlay').style.display = 'none'; setMoveActive(false); };
function setMoveActive(on) { const m = document.getElementById('moveBtn'), v = document.getElementById("editSaveBtn"); if (m) m.classList.toggle('act', on); if (v) v.classList.toggle('act', !on); document.querySelectorAll('.count-head .arrow-btn').forEach((a) => a.classList.toggle('act', on)); }
  window.mvSave = () => {
    const dest = nodeByPath(mv.path), src = curNode();
    const moveNotes = src.items.filter((i) => sel.has('n' + i.id));
    const moveFolders = src.children.filter((c) => sel.has('f' + c.id));
    if (mv.path.join('/') === path.join('/')) { mv.msg = 'Pick a different folder.'; paintMove(); return; }
    /* a folder cannot go inside itself */
    const inside = (f, target) => f === target || (f.children || []).some((c) => inside(c, target));
    if (moveFolders.some((f) => inside(f, dest))) { mv.msg = 'A folder cannot go inside itself.'; paintMove(); return; }
    src.items.splice(0, src.items.length, ...src.items.filter((i) => !moveNotes.includes(i)));
    src.children.splice(0, src.children.length, ...src.children.filter((c) => !moveFolders.includes(c)));
    dest.items.unshift(...moveNotes);
    dest.children.unshift(...moveFolders);
    [src, dest].forEach((n) => { if (n.id !== '') stamp(n); });
    if (!path.length && moveNotes.length) stamp(rootStorage());
    if (!mv.path.length && moveNotes.length) stamp(rootStorage());
    moveNotes.forEach(stamp); moveFolders.forEach(stamp);
    sel = new Set(); window.mvCancel(); renderList(); save();
  };

  /* ---------- rename in place ---------- */
  function apply(inp) {
    const kind = inp.dataset.kind, id = inp.dataset.id, val = inp.value.trim(), node = curNode();
    if (kind === 'titledesc') { if (val) node.desc = val; else delete node.desc; stamp(node); return; }
    if (kind === 'listdesc') { const k = node.children.find((x) => x.id === id); if (k) { if (val) k.desc = val; else delete k.desc; stamp(k); } return; }
    if (kind === 'notedesc') { const n = node.items.find((x) => x.id === id); if (n) { if (val) n.desc = val; else delete n.desc; stamp(n); } return; }
    if (!val) return;
    if (kind === 'title') { node.title = val; stamp(node); }
    else if (kind === 'list') { const k = node.children.find((x) => x.id === id); if (k) { k.title = val; stamp(k); } }
    else { const n = node.items.find((x) => x.id === id); if (n) { n.title = val; stamp(n); } }
  }
  function commitPending() {
    const inp = document.querySelector('#slPage .edit-in');
    if (!inp || !editRef) return;
    apply(inp); editRef = null; save();
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('#slPage .edit-tap');
    if (!t) return;
    commitPending();
    editRef = { kind: t.dataset.kind, id: t.dataset.id };
    renderList();
    const i = document.querySelector('#slPage .edit-in'); if (i) i.focus();
  });
  document.addEventListener('focusout', (e) => {
    if (e.target.classList && e.target.classList.contains('edit-in') && editRef) { apply(e.target); editRef = null; save(); renderList(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('edit-in')) e.target.blur();
  });

  document.addEventListener('DOMContentLoaded', () => {
    $('slDate').textContent = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    window.redraw_list();
  });
})();
