// Registers the service worker and shows a small note while the device is offline.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Service worker not registered:', err));
  });
}

const note = document.createElement('p');
note.className = 'offline-note';
note.setAttribute('role', 'status');
note.textContent = 'Offline · showing the rates saved on this device';
note.hidden = navigator.onLine;
document.body.append(note);
window.addEventListener('online', () => { note.hidden = true; });
window.addEventListener('offline', () => { note.hidden = false; });
