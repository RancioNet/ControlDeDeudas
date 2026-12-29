
    (function () {
      const STORAGE_KEY = 'control_de_deudas_data_v1';
      const SHEETS_CONFIG_KEY = 'control_de_deudas_sheets_v1';

      // Estado en memoria
      let state = {
        profiles: [],
        updatedAt: 0,
      };
      let sheetsConfig = {
        url: '',
      };
      let activeProfileId = null;
      let confirmCallback = null;
      let toastTimer = null;
      let cloudBusy = false;
      let changes = 0;

      // Referencias DOM
      const viewProfiles = document.getElementById('viewProfiles');
      const viewDetail = document.getElementById('viewDetail');

      const summaryTotalAmount = document.getElementById('summaryTotalAmount');
      const summaryPendingCount = document.getElementById('summaryPendingCount');
      const summaryPeopleCount = document.getElementById('summaryPeopleCount');
      const summaryActiveDebtors = document.getElementById('summaryActiveDebtors');

      const formCreateProfile = document.getElementById('formCreateProfile');
      const inputPersonName = document.getElementById('inputPersonName');
      const inputSearchProfile = document.getElementById('inputSearchProfile');
      const profilesList = document.getElementById('profilesList');
      const emptyProfilesState = document.getElementById('emptyProfilesState');

      const btnBackToProfiles = document.getElementById('btnBackToProfiles');
      const btnDeleteProfile = document.getElementById('btnDeleteProfile');
      const detailAvatar = document.getElementById('detailAvatar');
      const detailName = document.getElementById('detailName');
      const detailStats = document.getElementById('detailStats');
      const detailTotal = document.getElementById('detailTotal');
      const btnOpenNewDebtModal = document.getElementById('btnOpenNewDebtModal');
      const debtsList = document.getElementById('debtsList');
      const emptyDebtsState = document.getElementById('emptyDebtsState');

      const modalNewDebt = document.getElementById('modalNewDebt');
      const modalDebtPersonSubtitle = document.getElementById('modalDebtPersonSubtitle');
      const formNewDebt = document.getElementById('formNewDebt');
      const inputDebtAmount = document.getElementById('inputDebtAmount');
      const inputDebtDescription = document.getElementById('inputDebtDescription');

      const btnOpenSheetsModal = document.getElementById('btnOpenSheetsModal');
      const modalSheets = document.getElementById('modalSheets');
      const inputSheetsUrl = document.getElementById('inputSheetsUrl');
      const sheetsActions = document.getElementById('sheetsActions');
      const btnImport = document.getElementById('btnImport');
      const chkAutoSync = document.getElementById('chkAutoSync');
      const btnExport = document.getElementById('btnExport');
      const btnSaveSheetsConfig = document.getElementById('btnSaveSheetsConfig');
      const btnCopyScript = document.getElementById('btnCopyScript');
      const appsScriptCode = document.getElementById('appsScriptCode');
      const sheetsFeedback = document.getElementById('sheetsFeedback');
      const syncDot = document.getElementById('syncDot');
      const syncStatusSubtitle = document.getElementById('syncStatusSubtitle');

      const modalConfirm = document.getElementById('modalConfirm');
      const confirmTitle = document.getElementById('confirmTitle');
      const confirmMessage = document.getElementById('confirmMessage');
      const btnConfirmCancel = document.getElementById('btnConfirmCancel');
      const btnConfirmOk = document.getElementById('btnConfirmOk');

      const toast = document.getElementById('toast');

      // Utilidades
      function generateId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      }

      function formatCurrency(amount) {
        const num = Number(amount) || 0;
        return new Intl.NumberFormat('es-AR', {
          style: 'currency',
          currency: 'ARS',
          minimumFractionDigits: num % 1 === 0 ? 0 : 2,
          maximumFractionDigits: 2,
        }).format(num);
      }

      function formatToday() {
        return new Date().toLocaleDateString('es-AR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        });
      }

      function getInitials(name) {
        const parts = (name || '?').trim().split(/\s+/);
        if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
        return parts[0].slice(0, 2).toUpperCase();
      }

      function showToast(message) {
        toast.textContent = message;
        toast.classList.remove('hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          toast.classList.add('hidden');
        }, 2800);
      }

      function openConfirm(title, message, onConfirm, okLabel = 'Eliminar') {
        btnConfirmOk.textContent = okLabel;
        confirmTitle.textContent = title;
        confirmMessage.textContent = message;
        confirmCallback = onConfirm;
        modalConfirm.classList.remove('hidden');
      }

      function closeConfirm() {
        modalConfirm.classList.add('hidden');
        confirmCallback = null;
      }

      // Persistencia local
      function loadLocalData() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed.profiles)) {
              state = parsed;
            }
          }
        } catch (err) {
          console.error('Error cargando datos locales:', err);
        }

        try {
          const rawCfg = localStorage.getItem(SHEETS_CONFIG_KEY);
          if (rawCfg) {
            sheetsConfig = Object.assign({ url: '' }, JSON.parse(rawCfg));
          }
        } catch (err) {
          console.error('Error cargando config de Sheets:', err);
        }
      }

      function saveLocalData(changed = true) {
        state.updatedAt = Date.now();
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (err) {
          console.error('Error guardando datos locales:', err);
        }
        if (changed) {
          changes++;
          setPending(true);
          autoSync();
        }
      }

      function saveSheetsConfig() {
        try {
          localStorage.setItem(SHEETS_CONFIG_KEY, JSON.stringify(sheetsConfig));
        } catch (err) {
          console.error('Error guardando config de Sheets:', err);
        }
        updateSyncIndicator();
      }

      function updateSyncIndicator() {
        const linked = Boolean(sheetsConfig.url);
        const online = navigator.onLine;
        const color = !online ? 'bg-amber-500' : linked ? 'bg-emerald-500' : 'bg-slate-300';
        syncDot.className = `w-2.5 h-2.5 rounded-full ${color}`;
        syncStatusSubtitle.textContent = !online
          ? 'Sin conexión: guardando en este dispositivo'
          : linked ? 'Google Sheets vinculado' : 'Guardado en este dispositivo';
        sheetsActions.classList.toggle('hidden', !linked || Boolean(sheetsConfig.auto));
        updateCloudButtons();
      }

      function updateCloudButtons() {
        const off = !navigator.onLine;
        [btnImport, btnExport, btnSaveSheetsConfig].forEach((b) => { b.disabled = off || cloudBusy; });
        btnOpenSheetsModal.disabled = off;
        btnOpenSheetsModal.classList.toggle('opacity-50', off);
      }

      // Google Sheets (Apps Script)
      async function callSheets(url, options) {
        const res = await fetch(url, options);
        let data;
        try {
          data = await res.json();
        } catch (err) {
          throw new Error('La URL no respondió como se esperaba. Revisá el acceso "Cualquier persona".');
        }
        if (data.ok === false) throw new Error(data.error);
        if (data.version !== 2) throw new Error('La hoja tiene el código viejo. Pegá el nuevo y publicá una nueva versión.');
        return data;
      }

      function setBusy(busy) {
        cloudBusy = busy;
        updateCloudButtons();
      }

      async function run(task) {
        if (!navigator.onLine) {
          showToast('Sin conexión a internet');
          return;
        }
        setBusy(true);
        try {
          await task();
        } catch (err) {
          console.error(err);
          // fetch lanza TypeError cuando no llega al servidor
          const message = err instanceof TypeError ? 'No se pudo conectar. Revisá tu internet.' : err.message;
          showToast(message);
          sheetsFeedback.textContent = message;
        }
        setBusy(false);
      }

      const readSheet = () => callSheets(sheetsConfig.url, { method: 'GET', cache: 'no-store' });

      // Sincronización automática
      // "pendiente" = hay cambios del dispositivo que todavía no llegaron a la hoja
      const PENDING_KEY = 'deudasPendiente';
      const isPending = () => localStorage.getItem(PENDING_KEY) === '1';
      function setPending(value) {
        try {
          localStorage.setItem(PENDING_KEY, value ? '1' : '0');
        } catch (err) {
          console.error(err);
        }
      }

      async function autoSync() {
        if (!sheetsConfig.auto || !sheetsConfig.url || !navigator.onLine || cloudBusy) return;
        await run(async () => {
          let again = true;
          while (again) {
            const before = changes;
            // Leer primero: si la hoja tiene filas con errores, falla y no se pisa nada
            const remote = await readSheet();
            if (isPending()) {
              const sent = changes;
              await callSheets(sheetsConfig.url, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(state),
              });
              again = sent !== changes;
              if (!again) setPending(false);
            } else if (before === changes) {
              state = { profiles: remote.profiles, updatedAt: 0 };
              saveLocalData(false);
              render();
              again = false;
            }
          }
        });
      }

      function importFromSheets() {
        run(async () => {
          showToast('Leyendo la hoja...');
          const remote = await readSheet();
          const debts = remote.profiles.reduce((n, p) => n + p.debts.length, 0);
          openConfirm(
            'Importar desde la hoja',
            `La hoja tiene ${remote.profiles.length} persona(s) y ${debts} deuda(s). Van a reemplazar lo que hay en este dispositivo.`,
            () => {
              state = { profiles: remote.profiles, updatedAt: 0 };
              saveLocalData(false);
              setPending(false);
              render();
              showToast('Datos importados');
            },
            'Importar'
          );
        });
      }

      function exportToSheets() {
        openConfirm(
          'Exportar a la hoja',
          'Se va a reemplazar el contenido de la hoja. Si la editaste a mano, importá primero.',
          () => run(async () => {
            showToast('Exportando...');
            await callSheets(sheetsConfig.url, {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify(state),
            });
            setPending(false);
            showToast('Cambios exportados a la hoja');
          }),
          'Exportar'
        );
      }

      // Cálculos
      function getProfileTotals(profile) {
        const debts = Array.isArray(profile.debts) ? profile.debts : [];
        let pendingTotal = 0;
        let pendingCount = 0;
        let paidCount = 0;
        debts.forEach((d) => {
          if (d.paid) {
            paidCount++;
          } else {
            pendingCount++;
            pendingTotal += Number(d.amount) || 0;
          }
        });
        return { pendingTotal, pendingCount, paidCount, totalCount: debts.length };
      }

      // Renderizado
      function renderProfilesView() {
        const query = inputSearchProfile.value.trim().toLowerCase();

        let grandTotal = 0;
        let grandPendingCount = 0;
        let activeDebtors = 0;

        state.profiles.forEach((p) => {
          const t = getProfileTotals(p);
          grandTotal += t.pendingTotal;
          grandPendingCount += t.pendingCount;
          if (t.pendingTotal > 0) activeDebtors++;
        });

        summaryTotalAmount.textContent = formatCurrency(grandTotal);
        summaryPendingCount.textContent = `${grandPendingCount} ${grandPendingCount === 1 ? 'deuda pendiente' : 'deudas pendientes'}`;
        summaryPeopleCount.textContent = String(state.profiles.length);
        summaryActiveDebtors.textContent = `${activeDebtors} con saldo pendiente`;

        const filtered = state.profiles.filter((p) =>
          p.name.toLowerCase().includes(query)
        );

        profilesList.innerHTML = '';

        if (filtered.length === 0) {
          emptyProfilesState.classList.remove('hidden');
          if (state.profiles.length > 0 && query) {
            emptyProfilesState.querySelector('h3').textContent = 'Sin resultados';
            emptyProfilesState.querySelector('p').textContent = `No hay perfiles que coincidan con "${inputSearchProfile.value.trim()}".`;
          } else {
            emptyProfilesState.querySelector('h3').textContent = 'Todavía no hay perfiles';
            emptyProfilesState.querySelector('p').textContent = 'Escribí el nombre de una persona arriba y tocá "Crear perfil".';
          }
          return;
        }

        emptyProfilesState.classList.add('hidden');

        filtered.forEach((profile) => {
          const t = getProfileTotals(profile);
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'w-full text-left bg-white hover:bg-indigo-50/40 active:scale-[0.99] rounded-2xl p-4 border border-slate-200/80 hover:border-indigo-200 shadow-sm transition flex items-center justify-between gap-3';
          card.innerHTML = `
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-11 h-11 rounded-xl ${t.pendingTotal > 0 ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'} flex items-center justify-center font-bold text-sm shrink-0">
                ${escapeHtml(getInitials(profile.name))}
              </div>
              <div class="min-w-0">
                <p class="font-bold text-slate-900 truncate">${escapeHtml(profile.name)}</p>
                <p class="text-xs text-slate-500 mt-0.5">
                  ${t.pendingCount} ${t.pendingCount === 1 ? 'pendiente' : 'pendientes'}${t.paidCount > 0 ? ` • ${t.paidCount} pagadas` : ''}
                </p>
              </div>
            </div>
            <div class="text-right shrink-0">
              <p class="text-base sm:text-lg font-extrabold ${t.pendingTotal > 0 ? 'text-indigo-600' : 'text-emerald-600'}">
                ${formatCurrency(t.pendingTotal)}
              </p>
              <p class="text-[11px] font-medium text-slate-400">Ver detalle &rarr;</p>
            </div>
          `;
          card.addEventListener('click', () => {
            activeProfileId = profile.id;
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          });
          profilesList.appendChild(card);
        });
      }

      function renderDetailView() {
        const profile = state.profiles.find((p) => p.id === activeProfileId);
        if (!profile) {
          activeProfileId = null;
          render();
          return;
        }

        const t = getProfileTotals(profile);
        detailAvatar.textContent = getInitials(profile.name);
        detailName.textContent = profile.name;
        detailStats.textContent = `${t.pendingCount} ${t.pendingCount === 1 ? 'pendiente' : 'pendientes'} • ${t.paidCount} ${t.paidCount === 1 ? 'pagada' : 'pagadas'}`;
        detailTotal.textContent = formatCurrency(t.pendingTotal);
        detailTotal.className = `text-3xl font-extrabold ${t.pendingTotal > 0 ? 'text-indigo-600' : 'text-emerald-600'}`;

        const debts = Array.isArray(profile.debts) ? profile.debts : [];
        debtsList.innerHTML = '';

        if (debts.length === 0) {
          emptyDebtsState.classList.remove('hidden');
          return;
        }
        emptyDebtsState.classList.add('hidden');

        // Mostrar primero las pendientes, más recientes arriba
        const sorted = [...debts].sort((a, b) => {
          if (a.paid !== b.paid) return a.paid ? 1 : -1;
          return (b.createdAt || 0) - (a.createdAt || 0);
        });

        sorted.forEach((debt) => {
          const item = document.createElement('div');
          item.className = `bg-white rounded-2xl p-4 border ${debt.paid ? 'border-emerald-200/80 bg-emerald-50/30' : 'border-slate-200/80'} shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3`;
          item.innerHTML = `
            <div class="flex items-start gap-3 min-w-0">
              <div class="mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${debt.paid ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-50 text-indigo-600'}">
                ${debt.paid
                  ? '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>'
                  : '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1"/></svg>'
                }
              </div>
              <div class="min-w-0">
                <p class="font-semibold text-slate-900 break-words ${debt.paid ? 'line-through text-slate-500' : ''}">
                  ${escapeHtml(debt.description)}
                </p>
                <div class="flex flex-wrap items-center gap-2 mt-1">
                  <span class="text-xs text-slate-500">${escapeHtml(debt.date || '')}</span>
                  <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${debt.paid ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">
                    ${debt.paid ? 'Pagada' : 'Pendiente'}
                  </span>
                </div>
              </div>
            </div>

            <div class="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100 shrink-0">
              <p class="text-lg font-extrabold ${debt.paid ? 'text-emerald-600 line-through' : 'text-slate-900'}">
                ${formatCurrency(debt.amount)}
              </p>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  data-action="toggle-paid"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold transition ${debt.paid ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}"
                >
                  ${debt.paid ? 'Reactivar' : 'Pagada'}
                </button>
                <button
                  type="button"
                  data-action="delete-debt"
                  title="Eliminar deuda"
                  class="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7h6" />
                  </svg>
                </button>
              </div>
            </div>
          `;

          item.querySelector('[data-action="toggle-paid"]').addEventListener('click', () => {
            debt.paid = !debt.paid;
            saveLocalData();
            renderDetailView();
            showToast(debt.paid ? 'Deuda marcada como pagada' : 'Deuda reactivada');
          });

          item.querySelector('[data-action="delete-debt"]').addEventListener('click', () => {
            openConfirm(
              'Eliminar deuda',
              `¿Querés eliminar "${debt.description}" (${formatCurrency(debt.amount)})?`,
              () => {
                profile.debts = profile.debts.filter((d) => d.id !== debt.id);
                saveLocalData();
                renderDetailView();
                showToast('Deuda eliminada');
              }
            );
          });

          debtsList.appendChild(item);
        });
      }

      function render() {
        updateSyncIndicator();
        if (activeProfileId) {
          viewProfiles.classList.add('hidden');
          viewDetail.classList.remove('hidden');
          renderDetailView();
        } else {
          viewDetail.classList.add('hidden');
          viewProfiles.classList.remove('hidden');
          renderProfilesView();
        }
      }

      function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text == null ? '' : String(text);
        return div.innerHTML;
      }

      // Eventos
      formCreateProfile.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = inputPersonName.value.trim();
        if (!name) return;
        if (state.profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
          showToast('Ese perfil ya existe');
          return;
        }

        const newProfile = {
          id: generateId(),
          name,
          createdAt: Date.now(),
          debts: [],
        };
        state.profiles.unshift(newProfile);
        inputPersonName.value = '';
        saveLocalData();
        renderProfilesView();
        showToast(`Perfil "${name}" creado`);
      });

      inputSearchProfile.addEventListener('input', renderProfilesView);

      btnBackToProfiles.addEventListener('click', () => {
        activeProfileId = null;
        render();
      });

      btnDeleteProfile.addEventListener('click', () => {
        const profile = state.profiles.find((p) => p.id === activeProfileId);
        if (!profile) return;
        openConfirm(
          'Eliminar perfil completo',
          `¿Seguro que querés eliminar el perfil de "${profile.name}" y todas sus deudas?`,
          () => {
            state.profiles = state.profiles.filter((p) => p.id !== profile.id);
            activeProfileId = null;
            saveLocalData();
            render();
            showToast('Perfil eliminado');
          }
        );
      });

      btnOpenNewDebtModal.addEventListener('click', () => {
        const profile = state.profiles.find((p) => p.id === activeProfileId);
        if (!profile) return;
        modalDebtPersonSubtitle.textContent = `Para: ${profile.name}`;
        formNewDebt.reset();
        modalNewDebt.classList.remove('hidden');
        setTimeout(() => inputDebtAmount.focus(), 50);
      });

      formNewDebt.addEventListener('submit', (e) => {
        e.preventDefault();
        const profile = state.profiles.find((p) => p.id === activeProfileId);
        if (!profile) return;

        const amount = parseFloat(inputDebtAmount.value);
        const description = inputDebtDescription.value.trim();
        if (!amount || amount <= 0 || !description) return;

        if (!Array.isArray(profile.debts)) profile.debts = [];
        profile.debts.unshift({
          id: generateId(),
          amount,
          description,
          date: formatToday(),
          paid: false,
          createdAt: Date.now(),
        });

        saveLocalData();
        modalNewDebt.classList.add('hidden');
        renderDetailView();
        showToast('Nueva deuda agregada');
      });

      // Cerrar modales
      document.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-close-modal');
          document.getElementById(id).classList.add('hidden');
        });
      });

      [modalNewDebt, modalSheets, modalConfirm].forEach((modal) => {
        modal.addEventListener('click', (e) => {
          if (e.target === modal) modal.classList.add('hidden');
        });
      });

      btnConfirmCancel.addEventListener('click', closeConfirm);
      btnConfirmOk.addEventListener('click', () => {
        if (typeof confirmCallback === 'function') confirmCallback();
        closeConfirm();
      });

      // Google Sheets Modal
      btnOpenSheetsModal.addEventListener('click', () => {
        inputSheetsUrl.value = sheetsConfig.url || '';
        chkAutoSync.checked = Boolean(sheetsConfig.auto);
        sheetsFeedback.textContent = '';
        modalSheets.classList.remove('hidden');
      });

      btnSaveSheetsConfig.addEventListener('click', () => {
        const url = inputSheetsUrl.value.trim();
        const auto = chkAutoSync.checked;
        if (!url) {
          sheetsConfig = { url: '' };
          chkAutoSync.checked = false;
          saveSheetsConfig();
          sheetsFeedback.textContent = 'Hoja desvinculada.';
          return;
        }
        run(async () => {
          sheetsFeedback.textContent = 'Comprobando la conexión...';
          const remote = await callSheets(url, { method: 'GET', cache: 'no-store' });
          const wasAuto = sheetsConfig.auto && sheetsConfig.url === url;
          sheetsConfig = { url, auto: wasAuto && auto };
          saveSheetsConfig();
          sheetsFeedback.textContent = 'Configuración guardada.';
          if (!auto || wasAuto) return;

          const enable = () => {
            sheetsConfig = { url, auto: true };
            saveSheetsConfig();
            sheetsFeedback.textContent = 'Sincronización automática activada.';
            setTimeout(autoSync);
          };
          if (!remote.profiles.length) {
            setPending(true); // hoja vacía: se sube lo del dispositivo
            enable();
          } else if (!state.profiles.length) {
            setPending(false);
            enable();
          } else {
            modalSheets.classList.add('hidden');
            openConfirm(
              'Activar sincronización',
              'Los datos de la hoja van a reemplazar los de este dispositivo. Si querés conservar los del dispositivo, cancelá y exportá primero.',
              () => { setPending(false); enable(); },
              'Activar'
            );
          }
        });
      });

      btnImport.addEventListener('click', importFromSheets);
      btnExport.addEventListener('click', exportToSheets);

      btnCopyScript.addEventListener('click', () => {
        const text = appsScriptCode.textContent;
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        try {
          document.execCommand('copy');
          btnCopyScript.textContent = '¡Copiado!';
          showToast('Código copiado al portapapeles');
          setTimeout(() => {
            btnCopyScript.textContent = 'Copiar código';
          }, 2000);
        } catch (err) {
          showToast('No se pudo copiar automáticamente');
        }
        document.body.removeChild(textarea);
      });

      // Conexión
      window.addEventListener('offline', () => {
        modalSheets.classList.add('hidden');
        updateSyncIndicator();
        showToast('Sin conexión: tus cambios se guardan en este dispositivo');
      });
      window.addEventListener('online', () => {
        updateSyncIndicator();
        showToast('Volvió la conexión');
        autoSync();
      });

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch((err) => console.error('Service Worker:', err));
      }

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) autoSync();
      });

      // Inicio
      loadLocalData();
      render();
      autoSync();
    })();
  