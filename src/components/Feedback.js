import { enhanceSelects } from './PrettySelect.js';
let dialogQueue = Promise.resolve();
let toastTimer;

export function showToast(message, warning = false) {
  let toast = document.getElementById('gpm-global-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'gpm-global-toast';
    toast.className = 'feedback-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    toast.innerHTML = '<span class="feedback-toast-icon" aria-hidden="true"></span><span class="feedback-toast-message"></span><button type="button" aria-label="Đóng thông báo">×</button>';
    toast.querySelector('button').onclick = () => { toast.hidden = true; clearTimeout(toastTimer); };
    document.body.append(toast);
  }
  clearTimeout(toastTimer);
  toast.hidden = false;
  toast.classList.toggle('is-warning', Boolean(warning));
  toast.querySelector('.feedback-toast-icon').textContent = warning ? '!' : '✓';
  toast.querySelector('.feedback-toast-message').textContent = String(message);
  toastTimer = setTimeout(() => { toast.hidden = true; }, warning ? 4500 : 3000);
}

function createDialog(message, options) {
  return new Promise(resolve => {
    const previous = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'feedback-dialog';
    dialog.setAttribute('aria-labelledby', 'feedback-dialog-title');
    dialog.setAttribute('aria-describedby', 'feedback-dialog-message');
    dialog.innerHTML = '<div class="feedback-dialog-header"><span class="feedback-dialog-icon" aria-hidden="true">✓</span><div><span class="feedback-eyebrow">SV BROWSER</span><h2 id="feedback-dialog-title"></h2></div><button class="feedback-close" type="button" aria-label="Đóng hộp thoại">×</button></div><div class="feedback-dialog-body"><p id="feedback-dialog-message"></p></div><div class="feedback-dialog-footer"><button class="feedback-cancel" type="button">Hủy bỏ</button><button class="feedback-accept" type="button"></button></div>';
    const title = dialog.querySelector('h2'), text = dialog.querySelector('p');
    const accept = dialog.querySelector('.feedback-accept'), cancel = dialog.querySelector('.feedback-cancel');
    const confirm = options.kind !== 'alert';
    const danger = confirm && /xóa|vĩnh viễn/i.test(String(message));
    dialog.classList.toggle('is-danger', danger);
    dialog.querySelector('.feedback-dialog-icon').textContent = confirm ? '?' : 'i';
    title.textContent = options.title || (options.kind === 'prompt' ? 'Chỉnh sửa thông tin' : confirm ? 'Xác nhận thao tác' : 'Thông báo');
    text.textContent = String(message);
    accept.textContent = options.acceptLabel || (confirm ? 'Xác nhận' : 'Đã hiểu');
    cancel.hidden = !confirm;
    let input;
    if (options.kind === 'prompt') {
      input = document.createElement('input'); input.className = 'feedback-input';
      input.value = String(options.value ?? ''); input.setAttribute('aria-label', String(message));
      dialog.querySelector('.feedback-dialog-body').append(input);
    }
    const finish = accepted => {
      dialog.close(); dialog.remove();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
      resolve(options.kind === 'prompt' ? accepted ? input.value : null : accepted);
    };
    accept.onclick = () => finish(true);
    cancel.onclick = () => finish(false);
    dialog.querySelector('.feedback-close').onclick = () => finish(!confirm);
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(!confirm); });
    if (input) input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); finish(true); } });
    document.body.append(dialog); dialog.showModal();
    (input || (confirm ? cancel : accept)).focus();
    input?.select();
  });
}

function enqueueDialog(message, options) {
  const result = dialogQueue.then(() => createDialog(message, options));
  dialogQueue = result.catch(() => {});
  return result;
}
export function showConfirm(message, options = {}) { return enqueueDialog(message, { ...options, kind: 'confirm' }); }
export function showAlert(message) { return enqueueDialog(message, { kind: 'alert' }); }
export function showPrompt(message, value = '') { return enqueueDialog(message, { kind: 'prompt', value }); }
export async function copyText(text, message = 'Đã sao chép vào clipboard') {
  try { await navigator.clipboard.writeText(String(text)); showToast(message); return true; }
  catch { showToast('Không thể sao chép. Vui lòng thử lại.', true); return false; }
}
export function installFeedback() {
  window.showGlobalToast = showToast;
  window.copyToClipboard = copyText;
  window.alert = message => { void showAlert(message); };
  if (!window._feedbackSelectObserver) {
    window._feedbackSelectObserver = new MutationObserver(records => {
      for (const { target } of records) {
        if (target.matches?.('.modal-overlay.active')) enhanceSelects(target, 'select.form-control, select.select-input');
      }
    });
    window._feedbackSelectObserver.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }
}
