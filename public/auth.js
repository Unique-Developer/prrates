// Admin login box for the pages that change data (Add prices, Edit log).
// Saving, editing and deleting need the admin password (ADMIN_PASSWORD on the server).
// While logged out the page still shows prices; the Save / Edit / Delete controls are hidden.

const main = document.querySelector('main');
const box = document.createElement('section');
box.className = 'panel login-box';
main.prepend(box);

function setState(loggedIn) {
  document.documentElement.dataset.auth = loggedIn ? 'in' : 'out';
}

async function render() {
  let s = { loggedIn: false, loginEnabled: true };
  try {
    s = await (await fetch('/api/session', { cache: 'no-store' })).json();
  } catch {
    box.innerHTML = '<p class="muted small">Offline: log in again when you are back online to save or change prices.</p>';
    setState(false);
    return;
  }
  setState(s.loggedIn);

  if (s.loggedIn) {
    box.classList.add('slim');
    box.innerHTML = '<p class="muted small">Logged in as admin. <button type="button" class="sm" id="logout">Log out</button></p>';
    box.querySelector('#logout').onclick = async () => {
      await fetch('/api/logout', { method: 'POST' });
      location.reload();
    };
    return;
  }
  box.classList.remove('slim');
  if (!s.loginEnabled) {
    box.innerHTML = '<p class="muted small"><b>Editing is switched off.</b> The site owner has not set an admin password (ADMIN_PASSWORD in .env). Prices can be viewed but not changed.</p>';
    return;
  }
  box.innerHTML = `
    <form class="login-form" autocomplete="on">
      <label class="rlabel" for="admin-pass">Admin password</label>
      <input id="admin-pass" type="password" autocomplete="current-password" required />
      <button type="submit" class="btn-primary">Log in</button>
      <span class="muted small login-msg" role="status">Log in to add, edit or delete prices.</span>
    </form>`;
  const form = box.querySelector('form');
  const msg = box.querySelector('.login-msg');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: form.querySelector('#admin-pass').value }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || 'Could not log in');
      location.reload();
    } catch (err) {
      msg.textContent = err.message;
      btn.disabled = false;
    }
  };
}

setState(false);
render();
