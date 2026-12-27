// Une la pagina del campo con Supabase: ingreso, datos en vivo, fotos y usuarios.
(() => {
  const C = window.CAMPO || {}, $ = i => document.getElementById(i), DOM = '@campo.invalid';
  const ROL = { dueno: 'Administra todo', equipo: 'Anota y corrige', lector: 'Solo mira' };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  let yo = null, entrar, sb = null;
  const dentro = new Promise(r => entrar = r), T = {}, L = {}, FO = {};
  const correo = u => { u = u.trim().toLowerCase(); return u.includes('@') ? u : u + DOM; };
  const msg = (e, t, ok) => { e.textContent = t; e.className = ok ? 'uok' : 'uerr'; };

  /* fotos privadas: se piden enlaces temporales y se guardan aqui */
  window.fotoURL = id => FO[id] || '';
  let hora = Date.now();
  async function firmar() {
    if (Date.now() - hora > 432e5) { hora = Date.now(); Object.keys(FO).forEach(k => delete FO[k]); }
    const f = new Set(Object.values(T.fichas || {}).map(x => x.foto)); f.add(((T.config || {}).mapa || {}).foto);
    const N = [...f].filter(x => x && !FO[x]); if (!N.length) return false;
    const { data } = await sb.storage.from('fotos').createSignedUrls(N, 86400);
    (data || []).forEach((x, i) => { if (x.signedUrl) FO[N[i]] = x.signedUrl; });
    return true;
  }
  const avisa = c => (L[c] || []).forEach(o => o.f({ docs: Object.entries(T[c] || {}).map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } }));

  async function traer() {
    const N = {};
    for (let i = 0; ; i += 1000) {
      const { data, error } = await sb.from('docs').select('col,id,data').order('col').order('id').range(i, i + 999);
      if (error) throw error;
      data.forEach(r => (N[r.col] ??= {})[r.id] = r.data);
      if (data.length < 1000) break;
    }
    Object.keys(T).forEach(k => delete T[k]); Object.assign(T, N);
    await firmar().catch(() => {});
    Object.keys(L).forEach(avisa);
  }
  let pide = 0;
  const refresca = () => { clearTimeout(pide); pide = setTimeout(() => traer().catch(() => {}), 300); };
  function vivo() {
    let antes = false;
    sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, async p => {
      const r = p.eventType === 'DELETE' ? p.old : p.new; if (!r || !r.col) return refresca();
      if (p.eventType === 'DELETE') delete (T[r.col] || {})[r.id];
      else if (r.data === undefined) return refresca();
      else (T[r.col] ??= {})[r.id] = r.data;
      if (r.col === 'fichas' || r.col === 'config') await firmar().catch(() => {});
      avisa(r.col);
    }).subscribe(s => { if (s === 'SUBSCRIBED') { if (antes) refresca(); antes = true; } });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresca(); });
    addEventListener('online', refresca);
  }

  const db = {
    collection: c => ({
      doc: id => ({
        set: async d => {
          const { data, error } = await sb.from('docs').upsert({ col: c, id, data: d }, { onConflict: 'col,id' }).select('id');
          if (error || !data.length) throw error || Error('Sin permiso');
          (T[c] ??= {})[id] = d;
        },
        delete: async () => {
          const { data, error } = await sb.from('docs').delete().eq('col', c).eq('id', id).select('id');
          if (error) throw error;
          if (!data.length && (T[c] || {})[id]) throw Error('Sin permiso');
          delete (T[c] || {})[id];
        },
      }),
      onSnapshot: (f, e) => { (L[c] ??= []).push({ f, e }); if (listo) avisa(c); },
    }),
  };
  let listo = false;
  const subir = async (blob, id) => {
    id ||= crypto.randomUUID();
    const { error } = await sb.storage.from('fotos').upload(id, blob, { contentType: blob.type || 'image/jpeg' });
    if (error && !/exist/i.test(error.message)) throw error;
    FO[id] = URL.createObjectURL(blob);
    return { id };
  };
  const bajar = async ({ filename, data }) => {
    const a = document.createElement('a'), u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'text/csv;charset=utf-8' }));
    a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
  };
  window.PAGINA = {
    use: async n => {
      await dentro;
      if (n === 'db') return db;
      if (n === 'assets') return yo.rol === 'lector' ? null : { upload: b => subir(b) };
      if (n === 'downloads') return { save: bajar };
      return null;
    },
  };

  /* ingreso */
  async function comenzar(user) {
    const { data, error } = await sb.from('miembros').select('nombre,usuario,rol').eq('user_id', user.id).maybeSingle();
    if (error) throw 'No se pudo conectar. Revisa la señal.';
    if (!data) { await sb.auth.signOut(); throw 'Este usuario todavía no tiene permiso para ver el campo.'; }
    yo = { ...data, id: user.id };
    await traer(); listo = true;
    document.documentElement.dataset.rol = yo.rol;
    $('ent').hidden = true; $('yo').hidden = false; $('yo').textContent = yo.nombre.trim()[0].toUpperCase();
    vivo(); entrar();
  }
  async function inicio() {
    if (!C.url || !C.clave) { $('entF').hidden = true; msg($('entM'), 'Falta conectar esta página con la base de datos.'); return; }
    sb = window.supabase.createClient(C.url, C.clave);
    const { data: { session } } = await sb.auth.getSession();
    if (session) { $('entF').hidden = true; msg($('entM'), 'Cargando el campo…', 1); try { await comenzar(session.user); return; } catch (e) { msg($('entM'), typeof e === 'string' ? e : 'No se pudo conectar. Revisa la señal y recarga.'); } }
    $('entF').hidden = false;
  }
  $('entF').addEventListener('submit', async e => {
    e.preventDefault(); const b = $('entF').querySelector('.go'), f = e.target.elements; b.disabled = true; msg($('entM'), '', 1);
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email: correo(f.usuario.value), password: f.clave.value });
      if (error) throw error.status === 400 ? 'Usuario o clave incorrectos.' : 'No se pudo entrar. Revisa la señal e inténtalo de nuevo.';
      await comenzar(data.user); f.clave.value = '';
    } catch (x) { msg($('entM'), typeof x === 'string' ? x : 'No se pudo entrar. Inténtalo de nuevo.'); }
    b.disabled = false;
  });

  /* mi cuenta y usuarios */
  const llama = async o => {
    const { data, error } = await sb.functions.invoke('usuarios', { body: o });
    if (error) { let t = ''; try { t = (await error.context.json()).error; } catch (x) {} throw t || 'No se pudo conectar. Inténtalo de nuevo.'; }
    return data;
  };
  const opc = r => Object.entries(ROL).map(([k, t]) => `<option value="${k}"${k === r ? ' selected' : ''}>${t}</option>`).join('');
  async function lista() {
    const { data } = await sb.from('miembros').select('user_id,nombre,usuario,rol').order('nombre');
    $('uL').innerHTML = (data || []).map(m => `<div class="it"><span class="tx"><b>${esc(m.nombre)}</b><small>${esc(m.usuario)}${m.user_id === yo.id ? ', eres tú' : ''}</small></span>${m.user_id === yo.id ? '' : `<select data-rol="${m.user_id}" aria-label="Permiso de ${esc(m.nombre)}">${opc(m.rol)}</select>`}</div>${m.user_id === yo.id ? '' : `<div class="ub"><button class="lk" data-ucl="${m.user_id}" data-n="${esc(m.nombre)}">Cambiar su clave</button><button class="lk late" data-uq="${m.user_id}" data-n="${esc(m.nombre)}">Quitar</button></div>`}`).join('');
  }
  async function ultimos() {
    const [{ data: H }, { data: M }] = await Promise.all([sb.from('historial').select('cuando,quien,accion,col').order('n', { ascending: false }).limit(15), sb.from('miembros').select('user_id,nombre')]);
    const q = Object.fromEntries((M || []).map(m => [m.user_id, m.nombre])), A = { INSERT: 'anotó en', UPDATE: 'cambió', DELETE: 'borró de' };
    $('uH').innerHTML = (H || []).map(h => `<div class="it"><span class="tx"><b>${esc(q[h.quien] || 'Sistema')} ${A[h.accion]} ${esc(h.col)}</b><small>${new Date(h.cuando).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short' })}</small></span></div>`).join('') || '<p class="empty">Sin cambios todavía.</p>';
  }
  const cerrar = () => { $('cta').classList.remove('on'); $('yo').focus(); };
  function abrir() {
    const d = yo.rol === 'dueno';
    $('ctaB').innerHTML = `<p><b>${esc(yo.nombre)}</b><br><span class="hint">${ROL[yo.rol]}</span></p>
      <details class="fo"><summary><span>Cambiar mi clave</span></summary><div><form id="uC"><label>Clave nueva<input name="clave" type="password" minlength="8" autocomplete="new-password" required></label><button class="go">Guardar clave</button></form></div></details>
      ${d ? `<h2>Usuarios</h2><div id="uL"></div><details class="fo"><summary><span>Agregar a una persona</span></summary><div><form id="uN" autocomplete="off"><label>Nombre<input name="nombre" maxlength="60" required></label><label>Usuario para entrar<input name="usuario" pattern="[A-Za-z0-9._\\-]{3,30}" title="De 3 a 30 letras o números, sin espacios ni tildes" autocapitalize="none" required></label><label>Clave, 8 caracteres o más<input name="clave" type="text" minlength="8" autocomplete="off" required></label><label>Permiso<select name="rol">${opc('equipo')}</select></label><button class="go">Crear usuario</button></form></div></details>
      <details class="fo" id="uHd"><summary><span>Quién cambió qué</span></summary><div id="uH"></div></details>
      <details class="fo"><summary><span>Copia de respaldo</span></summary><div class="ub"><button class="b2" id="uBj">Descargar copia</button><label class="b2" for="uSb">Cargar copia</label><input type="file" id="uSb" accept=".json,application/json"></div></details>` : ''}
      <p id="uM" role="status"></p><button class="b2" id="uX">Salir de la cuenta</button>`;
    $('cta').classList.add('on'); $('cta').querySelector('.x').focus(); if (d) lista();
  }
  $('yo').addEventListener('click', abrir);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('cta').classList.contains('on')) { e.stopImmediatePropagation(); cerrar(); } }, true);
  const haz = async (p, ok) => { msg($('uM'), 'Un momento…', 1); try { await p(); msg($('uM'), ok, 1); return true; } catch (x) { msg($('uM'), typeof x === 'string' ? x : 'No se pudo. Inténtalo de nuevo.'); return false; } finally { $('uM').scrollIntoView({ block: 'nearest' }); } };
  $('cta').addEventListener('click', async e => {
    if (e.target === $('cta') || e.target.closest('[data-ct]')) return cerrar();
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'uX') { await sb.auth.signOut({ scope: 'local' }); location.reload(); }
    if (b.id === 'uBj') haz(respaldo, 'Copia descargada. Guárdala en un lugar seguro.');
    if (b.dataset.uq) { if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '¿Quitar a ' + b.dataset.n + '?'; return; } if (await haz(() => llama({ accion: 'quitar', id: b.dataset.uq }), b.dataset.n + ' ya no puede entrar.')) lista(); }
    if (b.dataset.ucl) { const w = b.parentNode; w.innerHTML = `<form data-cl="${b.dataset.ucl}"><label>Clave nueva para ${esc(b.dataset.n)}<input name="clave" type="text" minlength="8" autocomplete="off" required></label><button class="go">Guardar clave</button></form>`; w.querySelector('input').focus(); }
  });
  $('cta').addEventListener('toggle', e => { if (e.target.id === 'uHd' && e.target.open) ultimos(); }, true);
  $('cta').addEventListener('change', async e => {
    const s = e.target;
    if (s.dataset.rol) { await haz(() => llama({ accion: 'rol', id: s.dataset.rol, rol: s.value }), 'Permiso cambiado.'); lista(); }
    if (s.id === 'uSb' && s.files[0]) { const f = s.files[0]; s.value = ''; if (confirm('Se cargarán los datos de la copia. Si algo ya existe con el mismo registro, queda como en la copia. ¿Seguir?')) haz(() => cargar(f), 'Copia cargada.'); }
  });
  $('cta').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f)), b = f.querySelector('.go'); b.disabled = true;
    if (f.id === 'uC') await haz(async () => { const { error } = await sb.auth.updateUser({ password: v.clave }); if (error) throw 'No se pudo cambiar. Prueba con una clave distinta y más larga.'; f.reset(); }, 'Clave cambiada.');
    if (f.id === 'uN' && await haz(() => llama({ accion: 'crear', ...v }), v.nombre + ' ya puede entrar con el usuario ' + v.usuario.toLowerCase() + '.')) { f.reset(); lista(); }
    if (f.dataset.cl && await haz(() => llama({ accion: 'clave', id: f.dataset.cl, clave: v.clave }), 'Clave cambiada.')) lista();
    b.disabled = false;
  });
  const b64 = b => new Promise((r, x) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = x; f.readAsDataURL(b); });
  async function respaldo() {
    await traer(); const fotos = {};
    for (const id of new Set([...Object.values(T.fichas || {}).map(x => x.foto), ((T.config || {}).mapa || {}).foto].filter(Boolean))) { const { data, error } = await sb.storage.from('fotos').download(id); if (error) throw 'No se pudo bajar una foto. Inténtalo de nuevo.'; fotos[id] = await b64(data); }
    await bajar({ filename: 'campo-copia-' + new Date().toLocaleDateString('sv') + '.json', data: new Blob([JSON.stringify({ campo: 1, datos: T, fotos })], { type: 'application/json' }) });
  }
  async function cargar(f) {
    let j; try { j = JSON.parse(await f.text()); } catch (e) { throw 'Ese archivo no es una copia del campo.'; }
    if (j.campo !== 1 || !j.datos) throw 'Ese archivo no es una copia del campo.';
    for (const [id, u] of Object.entries(j.fotos || {})) if (/^data:image\/(jpeg|png|webp);base64,/.test(u)) await subir(await (await fetch(u)).blob(), id);
    const R = Object.entries(j.datos).flatMap(([col, D]) => Object.entries(D).map(([id, data]) => ({ col, id, data })));
    for (let i = 0; i < R.length; i += 200) { const { error } = await sb.from('docs').upsert(R.slice(i, i + 200), { onConflict: 'col,id' }); if (error) throw 'La copia quedó a medias. Vuelve a cargarla.'; }
    await traer();
  }
  inicio().catch(() => { $('entF').hidden = false; msg($('entM'), 'No se pudo conectar. Revisa la señal y recarga.'); });
})();
