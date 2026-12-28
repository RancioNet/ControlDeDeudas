const STORAGE_KEYS = {
  DATA: 'deudas_app_data_v1',
  SCRIPT_URL: 'deudas_app_script_url_v1'
};

let state = {
  people: [], // { id, name, debts: [{ id, amount, description, paid, createdAt }] }
  selectedPersonId: null,
  searchQuery: '',
  scriptUrl: ''
};

// Referencias del DOM
const els = {
  syncStatus: document.getElementById('syncStatus'),
  btnSyncNow: document.getElementById('btnSyncNow'),
  btnOpenConfig: document.getElementById('btnOpenConfig'),
  totalPendiente: document.getElementById('totalPendiente'),
  totalPersonas: document.getElementById('totalPersonas'),

  viewProfiles: document.getElementById('viewProfiles'),
  viewDetail: document.getElementById('viewDetail'),

  formNewProfile: document.getElementById('formNewProfile'),
  inputPersonName: document.getElementById('inputPersonName'),
  inputSearchProfile: document.getElementById('inputSearchProfile'),
  profilesList: document.getElementById('profilesList'),
  emptyProfilesMsg: document.getElementById('emptyProfilesMsg'),

  btnBackToProfiles: document.getElementById('btnBackToProfiles'),
  btnDeleteProfile: document.getElementById('btnDeleteProfile'),
  detailPersonName: document.getElementById('detailPersonName'),
  detailPersonTotal: document.getElementById('detailPersonTotal'),
  formNewDebt: document.getElementById('formNewDebt'),
  inputDebtAmount: document.getElementById('inputDebtAmount'),
  inputDebtDesc: document.getElementById('inputDebtDesc'),
  debtsList: document.getElementById('debtsList'),
  emptyDebtsMsg: document.getElementById('emptyDebtsMsg'),

  configModal: document.getElementById('configModal'),
  modalBackdrop: document.getElementById('modalBackdrop'),
  btnCloseModal: document.getElementById('btnCloseModal'),
  formConfigUrl: document.getElementById('formConfigUrl'),
  inputScriptUrl: document.getElementById('inputScriptUrl'),
  btnPullFromSheet: document.getElementById('btnPullFromSheet'),
  btnCopyScript: document.getElementById('btnCopyScript'),
  appsScriptCode: document.getElementById('appsScriptCode'),

  toast: document.getElementById('toast')
};

// Utilidades
function uid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatMoney(num) {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 2
  }).format(Number(num) || 0);
}

function formatDate(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2600);
}

function getPersonPendingTotal(person) {
  return (person.debts || [])
    .filter((d) => !d.paid)
    .reduce((acc, d) => acc + Number(d.amount || 0), 0);
}

function getGlobalPendingTotal() {
  return state.people.reduce((acc, p) => acc + getPersonPendingTotal(p), 0);
}

// Persistencia local y nube
function saveLocal() {
  localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify({ people: state.people }));
}

function loadLocal() {
  const savedUrl = localStorage.getItem(STORAGE_KEYS.SCRIPT_URL) || '';
  state.scriptUrl = savedUrl;

  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DATA);
    if (raw) {
      const parsed = JSON.parse(raw);
      state.people = Array.isArray(parsed.people) ? parsed.people : [];
    }
  } catch {
    state.people = [];
  }
}

function updateSyncStatus(text) {
  if (text) {
    els.syncStatus.textContent = text;
    return;
  }
  els.syncStatus.textContent = state.scriptUrl
    ? 'Vinculado a Google Sheets'
    : 'Modo local (sin vincular)';
}

async function pushToSheet(silent = false) {
  if (!state.scriptUrl) return;
  try {
    updateSyncStatus('Guardando en Google Sheets...');
    await fetch(state.scriptUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { people: state.people } })
    });
    updateSyncStatus('Sincronizado con Google Sheets');
    if (!silent) showToast('Sincronizado con Google Sheets');
  } catch {
    updateSyncStatus('Error al sincronizar');
    if (!silent) showToast('No se pudo conectar con Google Sheets');
  }
}

async function pullFromSheet() {
  if (!state.scriptUrl) {
    showToast('Primero pegá la URL de tu Google Apps Script');
    return;
  }
  try {
    updateSyncStatus('Cargando desde Google Sheets...');
    const res = await fetch(state.scriptUrl, { method: 'GET' });
    const json = await res.json();
    if (json && json.ok && json.data && Array.isArray(json.data.people)) {
      state.people = json.data.people;
      saveLocal();
      render();
      updateSyncStatus('Datos cargados desde Google Sheets');
      showToast('Datos actualizados desde la hoja');
    } else {
      throw new Error('Formato inesperado');
    }
  } catch {
    updateSyncStatus('Error al leer la hoja');
    showToast('No se pudieron leer los datos. Revisá la URL y permisos.');
  }
}

async function saveAndSync(toastMsg = null) {
  saveLocal();
  render();
  if (toastMsg) showToast(toastMsg);
  if (state.scriptUrl) {
    await pushToSheet(true);
  }
}

// Navegación
function openProfile(personId) {
  state.selectedPersonId = personId;
  render();
}

function goBackToProfiles() {
  state.selectedPersonId = null;
  render();
}

// Acciones de perfiles y deudas
async function createProfile(name) {
  const cleanName = name.trim();
  if (!cleanName) return;

  state.people.unshift({
    id: uid(),
    name: cleanName,
    debts: []
  });

  await saveAndSync(`Perfil "${cleanName}" creado`);
}

async function deleteCurrentProfile() {
  const person = state.people.find((p) => p.id === state.selectedPersonId);
  if (!person) return;

  const ok = confirm(`¿Eliminar el perfil de "${person.name}" y todas sus deudas?`);
  if (!ok) return;

  state.people = state.people.filter((p) => p.id !== person.id);
  state.selectedPersonId = null;
  await saveAndSync('Perfil eliminado');
}

async function addDebt(amount, description) {
  const person = state.people.find((p) => p.id === state.selectedPersonId);
  const numAmount = Number(amount);
  const cleanDesc = description.trim();

  if (!person || Number.isNaN(numAmount) || numAmount <= 0 || !cleanDesc) return;

  person.debts.unshift({
    id: uid(),
    amount: numAmount,
    description: cleanDesc,
    paid: false,
    createdAt: new Date().toISOString()
  });

  await saveAndSync('Deuda agregada');
}

async function toggleDebtPaid(debtId) {
  const person = state.people.find((p) => p.id === state.selectedPersonId);
  if (!person) return;

  const debt = person.debts.find((d) => d.id === debtId);
  if (!debt) return;

  debt.paid = !debt.paid;
  await saveAndSync(debt.paid ? 'Marcada como pagada' : 'Marcada como pendiente');
}

async function deleteDebt(debtId) {
  const person = state.people.find((p) => p.id === state.selectedPersonId);
  if (!person) return;

  person.debts = person.debts.filter((d) => d.id !== debtId);
  await saveAndSync('Deuda eliminada');
}

// Renderizado
function renderSummary() {
  els.totalPendiente.textContent = formatMoney(getGlobalPendingTotal());
  els.totalPersonas.textContent = String(state.people.length);
}

function renderProfilesList() {
  const query = state.searchQuery.trim().toLowerCase();
  const filtered = state.people.filter((p) => p.name.toLowerCase().includes(query));

  els.profilesList.innerHTML = '';

  if (filtered.length === 0) {
    els.emptyProfilesMsg.classList.remove('hidden');
    els.emptyProfilesMsg.textContent = state.people.length === 0
      ? 'Aún no creaste ningún perfil. Escribí un nombre arriba para empezar.'
      : 'No hay perfiles que coincidan con la búsqueda.';
    return;
  }

  els.emptyProfilesMsg.classList.add('hidden');

  filtered.forEach((person) => {
    const pendingTotal = getPersonPendingTotal(person);
    const pendingCount = (person.debts || []).filter((d) => !d.paid).length;

    const li = document.createElement('li');
    li.className = 'profile-item';
    li.innerHTML = `
      <div>
        <div class="profile-name">${escapeHtml(person.name)}</div>
        <div class="profile-meta">${pendingCount} ${pendingCount === 1 ? 'deuda pendiente' : 'deudas pendientes'}</div>
      </div>
      <div class="profile-amount">${formatMoney(pendingTotal)}</div>
    `;
    li.addEventListener('click', () => openProfile(person.id));
    els.profilesList.appendChild(li);
  });
}

function renderDetailView(person) {
  els.detailPersonName.textContent = person.name;
  els.detailPersonTotal.textContent = formatMoney(getPersonPendingTotal(person));
  els.debtsList.innerHTML = '';

  if (!person.debts || person.debts.length === 0) {
    els.emptyDebtsMsg.classList.remove('hidden');
    return;
  }

  els.emptyDebtsMsg.classList.add('hidden');

  person.debts.forEach((debt) => {
    const li = document.createElement('li');
    li.className = `debt-item ${debt.paid ? 'paid' : ''}`;
    li.innerHTML = `
      <div>
        <div class="debt-desc">${escapeHtml(debt.description)}</div>
        <div class="debt-date">${formatDate(debt.createdAt)}${debt.paid ? ' · Pagada' : ''}</div>
      </div>
      <div class="debt-right">
        <span class="debt-amount">${formatMoney(debt.amount)}</span>
        <button class="btn btn-outline btn-sm btn-toggle-paid" type="button">
          ${debt.paid ? 'Reabrir' : 'Pagada'}
        </button>
        <button class="btn btn-danger-outline btn-sm btn-delete-debt" type="button">
          Borrar
        </button>
      </div>
    `;

    li.querySelector('.btn-toggle-paid').addEventListener('click', () => toggleDebtPaid(debt.id));
    li.querySelector('.btn-delete-debt').addEventListener('click', () => deleteDebt(debt.id));
    els.debtsList.appendChild(li);
  });
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function render() {
  renderSummary();
  updateSyncStatus();

  const activePerson = state.people.find((p) => p.id === state.selectedPersonId);
  if (activePerson) {
    els.viewProfiles.classList.remove('active');
    els.viewDetail.classList.add('active');
    renderDetailView(activePerson);
  } else {
    state.selectedPersonId = null;
    els.viewDetail.classList.remove('active');
    els.viewProfiles.classList.add('active');
    renderProfilesList();
  }
}

// Modal de Google Sheets
function openConfigModal() {
  els.inputScriptUrl.value = state.scriptUrl;
  els.configModal.classList.remove('hidden');
  els.inputScriptUrl.focus();
}

function closeConfigModal() {
  els.configModal.classList.add('hidden');
}

// Eventos
els.formNewProfile.addEventListener('submit', async (e) => {
  e.preventDefault();
  await createProfile(els.inputPersonName.value);
  els.inputPersonName.value = '';
  els.inputPersonName.focus();
});

els.inputSearchProfile.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderProfilesList();
});

els.btnBackToProfiles.addEventListener('click', goBackToProfiles);
els.btnDeleteProfile.addEventListener('click', deleteCurrentProfile);

els.formNewDebt.addEventListener('submit', async (e) => {
  e.preventDefault();
  await addDebt(els.inputDebtAmount.value, els.inputDebtDesc.value);
  els.inputDebtAmount.value = '';
  els.inputDebtDesc.value = '';
  els.inputDebtAmount.focus();
});

els.btnOpenConfig.addEventListener('click', openConfigModal);
els.btnCloseModal.addEventListener('click', closeConfigModal);
els.modalBackdrop.addEventListener('click', closeConfigModal);

els.formConfigUrl.addEventListener('submit', async (e) => {
  e.preventDefault();
  state.scriptUrl = els.inputScriptUrl.value.trim();
  localStorage.setItem(STORAGE_KEYS.SCRIPT_URL, state.scriptUrl);
  closeConfigModal();
  updateSyncStatus();
  showToast(state.scriptUrl ? 'URL guardada' : 'URL quitada (solo local)');
  if (state.scriptUrl && state.people.length > 0) {
    await pushToSheet(false);
  }
});

els.btnPullFromSheet.addEventListener('click', async () => {
  state.scriptUrl = els.inputScriptUrl.value.trim();
  localStorage.setItem(STORAGE_KEYS.SCRIPT_URL, state.scriptUrl);
  closeConfigModal();
  await pullFromSheet();
});

els.btnSyncNow.addEventListener('click', async () => {
  if (!state.scriptUrl) {
    openConfigModal();
    return;
  }
  await pushToSheet(false);
});

els.btnCopyScript.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(els.appsScriptCode.innerText);
    showToast('Código de Apps Script copiado');
  } catch {
    showToast('No se pudo copiar automáticamente');
  }
});

// Inicio
loadLocal();
render();