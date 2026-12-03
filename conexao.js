/* Apto 206 — conexão do app com o Google (Apps Script → planilha no Drive e Google Agenda).
   Imita o google.script.run para o resto do app funcionar igual. Guarda as mudanças no aparelho
   quando não há internet e envia quando a conexão volta. Junta as mudanças feitas em outro aparelho. */
(function () {
  const K = { cfg: 'apto206-conexao', cache: 'apto206-cache', snap: 'apto206-sincronizado', pend: 'apto206-pendente', ver: 'apto206-versao' };
  const ler = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const apagar = (k) => { try { localStorage.removeItem(k); } catch (_) {} };
  const vazio = () => ({ estadias: [], custos: [], tarefas: [], config: {} });
  const dadosDe = (d) => ({ estadias: (d && d.estadias) || [], custos: (d && d.custos) || [], tarefas: (d && d.tarefas) || [], config: (d && d.config) || {} });
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let cfg = ler(K.cfg);
  let versao = ler(K.ver);

  // ---- juntar mudanças (base = último estado sincronizado) ----
  function mesclarLista(base, local, remoto) {
    const B = new Map((base || []).map((x) => [x.id, x])), L = new Map((local || []).map((x) => [x.id, x])), R = new Map((remoto || []).map((x) => [x.id, x]));
    const ids = [...new Set([...L.keys(), ...R.keys(), ...B.keys()])], out = [];
    ids.forEach((id) => {
      const b = B.get(id), l = L.get(id), r = R.get(id);
      let v;
      if (igual(l, r)) v = l;
      else if (igual(l, b)) v = r;            // só o outro aparelho mudou
      else if (igual(r, b)) v = l;            // só este aparelho mudou
      else v = l !== undefined ? l : r;       // os dois mudaram: fica a versão deste aparelho (apagar não vence edição)
      if (v !== undefined) out.push(v);
    });
    return out;
  }
  function mesclar(base, local, remoto) {
    return {
      estadias: mesclarLista(base.estadias, local.estadias, remoto.estadias),
      custos: mesclarLista(base.custos, local.custos, remoto.custos),
      tarefas: mesclarLista(base.tarefas, local.tarefas, remoto.tarefas),
      config: igual(local.config, base.config) ? remoto.config : local.config,
    };
  }

  // ---- chamada ao Apps Script ----
  async function chamar(fn, args) {
    if (!cfg) { const e = new Error('App não conectado.'); e.code = 'conexao'; throw e; }
    let r;
    try {
      r = await fetch(cfg.url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ chave: cfg.chave, fn, args: args || [] }) });
    } catch (_) { const e = new Error(navigator.onLine ? 'Não consegui falar com o Google.' : 'Sem internet.'); e.code = 'rede'; throw e; }
    let j = null;
    try { j = await r.json(); } catch (_) {}
    if (!j) { const e = new Error('O endereço do Apps Script não respondeu como esperado. Confira se ele termina em /exec e se a implantação está como "Qualquer pessoa".'); e.code = 'endereco'; throw e; }
    if (j.erro) { const e = new Error(j.mensagem || j.erro); e.code = j.erro; throw e; }
    return j.r;
  }


  // junta mudanças ainda não enviadas (feitas sem internet) com os dados recebidos
  function comPendente(d) {
    const pend = ler(K.pend);
    if (!pend) return d;
    const m = mesclar(ler(K.snap) || dadosDe(d), pend, dadosDe(d));
    return Object.assign({}, d, m, { _precisaSalvar: true });
  }
  // confere a planilha sem travar a tela; avisa o app se algo mudou
  let buscando = null;
  function buscarNovo() {
    if (buscando) return buscando;
    buscando = chamar('carregar', []).then((d) => {
      buscando = null;
      const antes = ler(K.cache);
      if (ler(K.pend)) { avisar('__apto206Conferido', { mudou: false }); return; } // há mudanças locais: o salvamento junta tudo
      const mudou = !antes || String(antes.versao) !== String(d.versao) || !igual(antes.formulario, d.formulario);
      gravar(K.cache, d); versao = d.versao ?? versao; gravar(K.ver, versao); gravar(K.snap, dadosDe(d));
      avisar('__apto206Conferido', { mudou, dados: d });
    }, (e) => { buscando = null; avisar('__apto206Conferido', { erro: e }); });
    return buscando;
  }
  const avisar = (nome, v) => { if (typeof window[nome] === 'function') { try { window[nome](v); } catch (e) { console.error(e); } } };

  const acoes = {
    async carregar() {
      if (!cfg) { mostrarConectar(); return new Promise(() => {}); }
      const cache = ler(K.cache);
      // Abre na hora com o que está guardado no aparelho e confere com a planilha por trás.
      if (cache) {
        buscarNovo();
        return comPendente(Object.assign({}, cache, { _doAparelho: true }));
      }
      const d = await chamar('carregar', []);
      gravar(K.cache, d); versao = d.versao ?? versao; gravar(K.ver, versao);
      if (!ler(K.pend)) gravar(K.snap, dadosDe(d));
      return comPendente(d);
    },
    async salvar(dados) {
      const enviado = dadosDe(dados);
      gravar(K.pend, enviado);
      let r = await chamar('salvar', [Object.assign({}, dados, { base: versao ?? null })]);
      if (r && r.conflito) {
        // outro aparelho salvou antes: junta as mudanças e manda de novo
        const remoto = r.dados, m = mesclar(ler(K.snap) || vazio(), enviado, dadosDe(remoto));
        versao = remoto.versao; gravar(K.ver, versao); gravar(K.snap, dadosDe(remoto)); gravar(K.cache, remoto); gravar(K.pend, m);
        if (typeof window.__apto206Aplicar === 'function') window.__apto206Aplicar(m, true);
        return { ok: true, mesclado: true };
      }
      versao = r.versao; gravar(K.ver, versao); gravar(K.snap, enviado);
      const c = ler(K.cache); if (c) gravar(K.cache, Object.assign(c, enviado, { versao }));
      if (igual(ler(K.pend), enviado)) apagar(K.pend);
      return r;
    },
  };

  function runner() {
    let ok = () => {}, falha = () => {};
    const base = { withSuccessHandler(f) { ok = f; return p; }, withFailureHandler(f) { falha = f; return p; } };
    const p = new Proxy(base, {
      get(t, k) {
        if (k in t) return t[k];
        return (...args) => {
          const fazer = acoes[k] ? acoes[k](...args) : chamar(k, args);
          Promise.resolve(fazer).then((v) => { try { ok(v); } catch (e) { console.error(e); } }, (e) => { try { falha(e); } catch (x) { console.error(x); } });
        };
      },
    });
    return p;
  }
  window.google = { script: { get run() { return runner(); } } };

  window.APTO = {
    pendente(d) { gravar(K.pend, dadosDe(d)); },
    conferir: () => buscarNovo(),
    conectado: () => !!cfg,
    endereco: () => (cfg ? cfg.url : ''),
    desconectar() { [K.cfg, K.cache, K.snap, K.ver].forEach(apagar); location.reload(); },
    trocar: () => mostrarConectar(true),
  };

  // ---- tela "Conectar" ----
  function mostrarConectar(trocar) {
    const pronto = () => {
      if (document.getElementById('conectarApp')) return;
      const el = document.createElement('div');
      el.id = 'conectarApp';
      el.innerHTML = `
        <div class="cx-box">
          <img src="icons/icon-192.png" alt="" width="64" height="64">
          <h1>Conectar o app</h1>
          <p>Cole aqui o endereço do seu Apps Script e a chave do app. Você faz isso uma vez em cada aparelho.</p>
          <label>Endereço do Apps Script <small>(termina em /exec)</small><input id="cxUrl" type="url" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
          <label>Chave do app<input id="cxChave" type="password" placeholder="cole a chave" autocomplete="off"></label>
          <button id="cxOk" type="button">Conectar</button>
          ${trocar ? '<button id="cxCancelar" type="button" class="sec">Cancelar</button>' : ''}
          <p id="cxMsg" role="status"></p>
        </div>`;
      document.body.append(el);
      const st = document.getElementById('status'); if (st) st.hidden = true;
      if (cfg) document.getElementById('cxUrl').value = cfg.url;
      const msg = (t) => (document.getElementById('cxMsg').textContent = t);
      if (trocar) document.getElementById('cxCancelar').onclick = () => el.remove();
      document.getElementById('cxOk').onclick = async () => {
        const url = document.getElementById('cxUrl').value.trim(), chave = document.getElementById('cxChave').value.trim();
        if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) { msg('O endereço precisa ser do tipo https://script.google.com/macros/s/…/exec'); return; }
        if (chave.length < 16) { msg('Cole a chave inteira (ela aparece no registro do Apps Script ao rodar conectarApp).'); return; }
        const antigo = cfg; cfg = { url, chave }; msg('Testando a conexão…');
        try {
          await chamar('carregar', []);
          gravar(K.cfg, cfg);
          if (!antigo || antigo.url !== url) [K.cache, K.snap, K.ver, K.pend].forEach(apagar);
          msg('Conectado! Abrindo seus dados…'); location.reload();
        } catch (e) {
          cfg = antigo;
          msg(e.code === 'chave' ? 'A chave não confere. Copie de novo do registro do Apps Script.' : e.message);
        }
      };
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pronto); else pronto();
  }

  // ---- app instalável / funciona sem internet ----
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
