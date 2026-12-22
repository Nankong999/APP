import { categories, emptyNotes, fields } from './template.js';

const $ = (id) => document.getElementById(id);
const work = new Map();
const noteFields = new Map();
let cases = [];
let activeId = '';
let provider = 'offline';
let busy = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function feedback(text = '', error = false) {
  $('feedback').textContent = text;
  $('feedback').dataset.error = error;
}

async function api(path, data) {
  const options = data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {};
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed. Try again.');
  return result;
}

const currentCase = () => cases.find(({ id }) => id === activeId);
const currentWork = () => work.get(activeId);
const hasNotes = (notes) => Object.values(notes).some((value) => value.trim());
const notesMatch = (draft, notes) => draft && fields.every(({ key }) => draft[key].trim() === notes[key].trim());

function openCase(id) {
  activeId = id;
  const item = currentCase();
  if (!work.has(id)) work.set(id, {
    notes: { ...(item.saved?.notes ?? emptyNotes()) }, items: null, generatedFrom: null, mode: '',
  });
  renderCase();
  feedback();
}

function renderSidebar() {
  const nav = $('case-list');
  nav.replaceChildren();
  for (const item of cases) {
    const name = element('strong', item.name);
    const state = work.get(item.id)?.items ? 'Draft in progress' : item.saved ? 'Saved handoff' : 'No saved handoff';
    const button = element('button', '', 'case-button');
    button.type = 'button';
    button.disabled = busy;
    if (item.id === activeId) button.setAttribute('aria-current', 'true');
    button.append(name, element('span', `${item.id} · ${state}`, 'case-meta'));
    button.addEventListener('click', () => openCase(item.id));
    nav.append(button);
  }
}

function renderCase() {
  const item = currentCase();
  const draft = currentWork();
  $('case-id').textContent = `Case ${item.id}`;
  $('case-name').textContent = item.name;
  $('case-subject').textContent = item.subject;
  for (const [key, input] of noteFields) input.value = draft.notes[key];
  $('provider-choice').hidden = provider !== 'openai';
  renderSidebar();
  renderCard();
}

function updateControls() {
  const workItem = currentWork();
  const stale = workItem.items && !notesMatch(workItem.generatedFrom, workItem.notes);
  const validItems = workItem.items?.length > 0 && workItem.items.length <= 40 && workItem.items.every(({ text }) => text.trim());
  $('case-list').querySelectorAll('button').forEach((button) => { button.disabled = busy; });
  $('load-example').disabled = busy || hasNotes(workItem.notes);
  $('generate').disabled = busy || !hasNotes(workItem.notes);
  $('use-openai').disabled = busy;
  for (const input of noteFields.values()) input.disabled = busy;
  $('card-content').querySelectorAll('button, textarea').forEach((control) => { control.disabled = busy; });
  $('confirm-card').disabled = busy || !validItems || Boolean(stale);
  if (workItem.items) {
    $('review-hint').textContent = stale ? 'The notes changed. Generate a new draft before saving.' : 'Check each item against its source before confirming.';
  }
}

function renderCard() {
  const item = currentCase();
  const draft = currentWork();
  const editing = draft.items !== null;
  const items = editing ? draft.items : item.saved?.items;
  const content = $('card-content');
  content.replaceChildren();
  const status = editing ? 'Draft' : item.saved ? 'Confirmed' : 'New consultation';
  $('case-status').textContent = status;
  $('case-status').dataset.kind = editing ? 'draft' : '';
  $('card-badge').hidden = !items;
  $('card-badge').dataset.kind = editing ? 'draft' : '';
  $('card-badge').textContent = editing ? 'Needs review' : 'Saved';
  $('card-actions').hidden = !editing;
  if (!items) {
    $('card-description').textContent = 'Your draft will appear here.';
    const blank = element('div', '', 'blank-card');
    const list = element('ul');
    for (const category of categories) list.append(element('li', category.title));
    blank.append(element('p', 'Fill in the notes template, then generate a card to review.'), list);
    content.append(blank);
  } else {
    const draftDescriptions = { openai: 'OpenAI draft', offline: 'Offline draft', manual: 'Editing a confirmed card' };
    $('card-description').textContent = editing ? draftDescriptions[draft.mode] : `Confirmed version ${item.saved.revision}`;
    for (const category of categories) content.append(renderCategory(category, items, editing));
    if (!editing) {
      const actions = element('div', '', 'card-actions');
      const edit = element('button', 'Edit saved card', 'secondary');
      edit.type = 'button';
      edit.addEventListener('click', () => {
        draft.items = structuredClone(item.saved.items);
        draft.generatedFrom = { ...item.saved.notes };
        draft.mode = 'manual';
        renderSidebar();
        renderCard();
      });
      actions.append(edit);
      content.append(actions);
    }
  }
  updateControls();
}

function renderCategory(category, items, editing) {
  const section = element('section', '', 'card-section');
  section.dataset.category = category.key;
  const heading = element('div', '', 'section-title');
  heading.append(element('h3', category.title));
  if (editing) {
    const add = element('button', '+ Add item', 'quiet');
    add.type = 'button';
    add.setAttribute('aria-label', `Add ${category.title.toLowerCase()} item`);
    add.addEventListener('click', () => {
      if (items.length >= 40) return feedback('The card already has 40 items.', true);
      items.push({ category: category.key, text: '', sourceField: null, quote: null });
      renderCard();
      $('card-content').querySelector(`[data-category="${category.key}"] .card-item:last-child textarea`)?.focus();
    });
    heading.append(add);
  }
  section.append(heading);
  const group = items.filter((item) => item.category === category.key);
  if (!group.length) section.append(element('p', 'No items in this section.', 'empty-section'));
  group.forEach((item, index) => {
    const row = element('article', '', 'card-item');
    const citation = element('p', '', 'citation');
    if (item.sourceField) {
      citation.append(element('strong', fields.find(({ key }) => key === item.sourceField).title), ` · “${item.quote}”`);
    } else {
      citation.textContent = 'Added by advisor';
    }
    if (editing) {
      const input = element('textarea');
      input.value = item.text;
      input.rows = 2;
      input.maxLength = 2000;
      input.setAttribute('aria-label', `${category.title} item ${index + 1}`);
      input.addEventListener('input', () => { item.text = input.value; updateControls(); });
      const remove = element('button', 'Remove', 'text-button');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${category.title.toLowerCase()} item ${index + 1}`);
      remove.addEventListener('click', () => {
        items.splice(items.indexOf(item), 1);
        renderCard();
        $('card-content').querySelector(`[data-category="${category.key}"] .quiet`)?.focus();
      });
      row.append(input, citation, remove);
    } else {
      row.append(element('p', item.text), citation);
    }
    section.append(row);
  });
  return section;
}

for (const { key, title, hint } of fields) {
  const field = element('div', '', 'field');
  const label = element('label', title);
  const description = element('small', hint);
  const input = element('textarea');
  input.id = `notes-${key}`;
  input.rows = 2;
  input.maxLength = 2000;
  label.htmlFor = input.id;
  description.id = `hint-${key}`;
  input.setAttribute('aria-describedby', description.id);
  input.addEventListener('input', () => { currentWork().notes[key] = input.value; updateControls(); });
  field.append(label, description, input);
  noteFields.set(key, input);
  $('intake-fields').append(field);
}

$('load-example').addEventListener('click', () => {
  currentWork().notes = { ...currentCase().sample };
  renderCase();
  feedback('Example notes loaded. Edit them or generate a draft.');
});

$('intake-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const draft = currentWork();
  if (busy || !hasNotes(draft.notes)) return;
  busy = true;
  updateControls();
  feedback('Generating draft…');
  try {
    const notes = { ...draft.notes };
    const result = await api('/api/drafts', { notes, allowOpenAI: $('use-openai').checked });
    draft.items = result.items;
    draft.generatedFrom = notes;
    draft.mode = result.mode;
    renderSidebar();
    renderCard();
    $('card-title').focus();
    feedback(result.fallback ? 'OpenAI did not return a usable draft. An offline draft is ready for review.' : 'Draft ready for review.');
  } catch (error) {
    feedback(error.message, true);
  } finally {
    busy = false;
    updateControls();
  }
});

$('confirm-card').addEventListener('click', async () => {
  if ($('confirm-card').disabled) return;
  const item = currentCase();
  const draft = currentWork();
  busy = true;
  updateControls();
  feedback('Saving handoff…');
  try {
    const saved = await api(`/api/cases/${item.id}/confirm`, { notes: draft.notes, items: draft.items, revision: item.saved?.revision ?? 0 });
    cases[cases.indexOf(item)] = saved;
    work.delete(item.id);
    openCase(item.id);
    $('card-title').focus();
    feedback(`Handoff confirmed and saved for ${item.name}.`);
  } catch (error) {
    feedback(error.message, true);
  } finally {
    busy = false;
    updateControls();
  }
});

try {
  const data = await api('/api/cases');
  cases = data.cases;
  provider = data.mode;
  openCase(cases[0].id);
  $('workspace').hidden = false;
  $('load-status').hidden = true;
} catch (error) {
  $('load-status').textContent = `Could not open the workspace. ${error.message}`;
}
