import { icon } from './icons.js';
import { escapeHtml } from './core.js';
export { escapeHtml };

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value == null) continue;
    if (key === 'class') el.className = value;
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'hidden') el[key] = Boolean(value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function toast(message, tone = 'info', timeout = 2800) {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = h('div', { id: 'toast-stack', role: 'status', 'aria-live': 'polite' });
    document.body.append(stack);
  }
  const el = h('div', { class: `toast toast-${tone}`, html: `${icon(tone === 'error' ? 'info' : tone === 'success' ? 'check' : 'sparkles', 15)}<span>${escapeHtml(message)}</span>` });
  stack.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 220);
  }, timeout);
  return el;
}

// ---------------------------------------------------------------------------
// Modales
// ---------------------------------------------------------------------------
const modalStack = [];

export function openModal({
  title,
  subtitle = '',
  content = '',
  size = 'md',
  className = '',
  actions = [],
  footer = true,
  dismissible = true,
  closeOnBackdrop = true,
  onMount = null,
  onClose = null,
  headerExtra = ''
}) {
  const root = document.getElementById('modal-root');
  const backdrop = h('div', { class: 'modal-backdrop' });
  const dialog = h('div', { class: `modal modal-${size} ${className}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  dialog.innerHTML = `
    <header class="modal-head">
      <div class="modal-titles">
        <h2>${escapeHtml(title)}</h2>
        ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
      </div>
      ${headerExtra}
      ${dismissible ? `<button class="icon-btn modal-x" type="button" aria-label="Fermer" data-modal-close>${icon('close', 16)}</button>` : ''}
    </header>
    <div class="modal-body">${content}</div>
    ${footer ? '<footer class="modal-foot"></footer>' : ''}
  `;
  const foot = dialog.querySelector('.modal-foot');
  if (foot) {
    for (const action of actions) {
      const btn = h('button', {
        class: `btn ${action.kind === 'primary' ? 'btn-primary' : action.kind === 'danger' ? 'btn-danger' : 'btn-ghost'} ${action.className || ''}`,
        type: 'button',
        id: action.id || null,
        disabled: Boolean(action.disabled),
        html: `${action.icon ? icon(action.icon, 15) : ''}<span>${escapeHtml(action.label)}</span>`
      });
      btn.addEventListener('click', () => action.onClick?.(close));
      if (action.primary) btn.dataset.primary = 'true';
      foot.append(btn);
    }
    if (!actions.length) foot.remove();
  }
  backdrop.append(dialog);
  root.append(backdrop);
  let closed = false;
  function close(result) {
    if (closed) return;
    closed = true;
    const idx = modalStack.indexOf(entry);
    if (idx >= 0) modalStack.splice(idx, 1);
    backdrop.classList.add('closing');
    setTimeout(() => backdrop.remove(), 140);
    document.removeEventListener('keydown', onKey, true);
    onClose?.(result);
  }
  const entry = { close, dialog };
  function onKey(evt) {
    if (evt.key === 'Escape' && modalStack[modalStack.length - 1] === entry && dismissible) {
      evt.preventDefault();
      evt.stopPropagation();
      close();
    }
  }
  document.addEventListener('keydown', onKey, true);
  if (dismissible && closeOnBackdrop) {
    backdrop.addEventListener('pointerdown', (evt) => {
      if (evt.target === backdrop) close();
    });
  }
  dialog.querySelectorAll('[data-modal-close]').forEach((btn) => btn.addEventListener('click', () => close()));
  modalStack.push(entry);
  onMount?.(dialog, close);
  requestAnimationFrame(() => {
    const target = dialog.querySelector('[data-autofocus]') || dialog.querySelector('input:not([type=hidden]):not([type=range]), textarea, select, .modal-foot .btn-primary');
    target?.focus?.({ preventScroll: true });
  });
  return { close, dialog, backdrop };
}

export function isModalOpen() {
  return modalStack.length > 0;
}

export function closeTopModal() {
  modalStack[modalStack.length - 1]?.close();
}

export function confirmDialog({ title, message, confirmLabel = 'Confirmer', cancelLabel = 'Annuler', danger = false }) {
  return new Promise((resolve) => {
    openModal({
      title,
      size: 'sm',
      content: `<p class="modal-text">${escapeHtml(message)}</p>`,
      actions: [
        { label: cancelLabel, kind: 'ghost', onClick: (close) => { close(); resolve(false); } },
        { label: confirmLabel, kind: danger ? 'danger' : 'primary', primary: true, onClick: (close) => { close(); resolve(true); } }
      ],
      onClose: () => resolve(false)
    });
  });
}
