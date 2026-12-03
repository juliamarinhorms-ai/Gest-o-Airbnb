/**
 * Airbnb Apto 206 — Gestão
 * Servidor do site no Google Apps Script. Guarda os dados numa planilha do seu Google Drive.
 */

const NOME_PLANILHA = 'Airbnb Apto 206 — Dados';
const NOME_AGENDA = 'Airbnb Apto 206';
const NOME_AGENDA_FAXINA = 'Faxinas — Apto 206';  // agenda para compartilhar com a faxineira (só leitura)
const DURACAO_FAXINA_HORAS = 3;
// Formulário de cadastro dos hóspedes (Google Forms). Deixe '' para desligar.
const FORM_ID = '1tWWmBvzk5Xjs_U8uTBvwnrPVw9RWtIefdQ5njZC2A_I';
// Ícone da aba do navegador: as ondas do calçadão de Copacabana (arquivo icone-apto206-calcadao.png no seu Drive, compartilhado por link).
// Se um dia ele não aparecer, use a casinha: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/1f3e0.png'
const ICONE_URL = 'https://lh3.googleusercontent.com/d/1yfZ5M1OAnH5o7BeCYywkt7KLIEqACFid';
const HORA_CHECKIN = 15;   // horário do evento de check-in (15h)
const HORA_CHECKOUT = 11;  // horário do evento de check-out (11h)

const CAMPOS_ESTADIAS = [
  ['id', 'ID'], ['hospede', 'Hóspede'], ['hospedes', 'Nº de hóspedes'], ['checkin', 'Check-in'], ['checkout', 'Check-out'], ['horaCheckin', 'Chegada prevista'], ['horaCheckout', 'Saída prevista'],
  ['pagamento', 'Pagamento'], ['valor', 'Valor'], ['obs', 'Observações'], ['faxinaData', 'Faxina - data'], ['faxinaHora', 'Faxina - horário'], ['faxinaValor', 'Faxina - valor'], ['faxinaStatus', 'Faxina - situação'],
  ['formResp', 'Resposta do formulário'], ['origem', 'Origem'], ['atualizadoEm', 'Atualizado em'],
];
const CAMPOS_CUSTOS = [
  ['id', 'ID'], ['mes', 'Mês'], ['categoria', 'Tipo'], ['valor', 'Valor'], ['descricao', 'Descrição'], ['faxinaDe', 'Faxina da estadia'], ['tarefaDe', 'Tarefa ligada'], ['parcela', 'Parcela'], ['parcelaGrupo', 'Grupo de parcelas'],
];
const CAMPOS_TAREFAS = [
  ['id', 'ID'], ['texto', 'Tarefa'], ['data', 'Prazo'], ['valor', 'Valor'], ['categoria', 'Tipo de custo'], ['feita', 'Concluída'], ['criadaEm', 'Criada em'], ['feitaEm', 'Concluída em'],
];
const CABECALHO_RESUMO = ['Mês', 'Estadias', 'Noites', 'Ocupação', 'Receita', 'Custos', 'Lucro', 'Lucas (70%)', 'Ramon (30%)', 'Situação'];

/** Rode esta função uma vez pelo editor (botão Executar) para autorizar Planilhas e Agenda. */
function configurar() {
  const ss = planilha_();
  const cal = agenda_();
  const calF = agendaFaxina_();
  if (FORM_ID) Logger.log('Formulário: ' + FormApp.openById(FORM_ID).getTitle());
  Logger.log('Agenda de faxinas: ' + calF.getName());
  Logger.log('Planilha: ' + ss.getUrl());
  Logger.log('Agenda criada/encontrada: ' + cal.getName());
}

/** Página do endereço do Apps Script: o app agora fica no GitHub. Não mostra nenhum dado. */
function doGet() {
  const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<body style="font-family:system-ui,sans-serif;background:#F7F3EC;color:#2B2A26;padding:40px 24px;max-width:520px;margin:auto">'
    + '<h1 style="font-weight:600">Apto 206</h1><p>Este endereço é a ponte entre o app e o seu Google Drive. '
    + 'Abra o app pelo endereço do GitHub (https://SEU-USUARIO.github.io/...).</p></body>';
  return HtmlService.createHtmlOutput(html).setTitle('Apto 206').setFaviconUrl(ICONE_URL);
}

// ---------- ponte para o app (GitHub) ----------
// O app manda {chave, fn, args}. Sem a chave certa, nada é lido nem gravado.
const FUNCOES_APP = { carregar: carregar, salvar: salvar, atualizarFormulario: atualizarFormulario, salvarPdf: salvarPdf };

function doPost(e) {
  let resp;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const chave = PropertiesService.getScriptProperties().getProperty('CHAVE_APP');
    if (!chave || req.chave !== chave) resp = { erro: 'chave', mensagem: 'Chave do app incorreta.' };
    else if (!Object.prototype.hasOwnProperty.call(FUNCOES_APP, req.fn)) resp = { erro: 'funcao', mensagem: 'Função desconhecida.' };
    else resp = { ok: true, r: FUNCOES_APP[req.fn].apply(null, req.args || []) };
  } catch (err) {
    resp = { erro: 'servidor', mensagem: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(resp)).setMimeType(ContentService.MimeType.JSON);
}

/** Rode esta função uma vez pelo editor: ela cria a chave do app e mostra no registro de execução. */
function conectarApp() {
  const props = PropertiesService.getScriptProperties();
  let chave = props.getProperty('CHAVE_APP');
  if (!chave) { chave = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); props.setProperty('CHAVE_APP', chave); }
  configurar();
  pastaBackup_();
  Logger.log('CHAVE DO APP (copie e cole no app, na tela "Conectar"): ' + chave);
}

/** Se a chave vazar, rode esta função para trocar por uma nova (os aparelhos vão pedir a chave nova). */
function trocarChaveApp() {
  PropertiesService.getScriptProperties().deleteProperty('CHAVE_APP');
  conectarApp();
}

function versaoDados_() { return PropertiesService.getScriptProperties().getProperty('VERSAO_DADOS') || '0'; }

/** Lê tudo da planilha. */
function carregar() {
  const ss = planilha_();
  return {
    estadias: ler_(aba_(ss, 'Estadias'), CAMPOS_ESTADIAS),
    custos: ler_(aba_(ss, 'Custos'), CAMPOS_CUSTOS),
    tarefas: ler_(aba_(ss, 'Tarefas'), CAMPOS_TAREFAS),
    config: lerConfig_(ss),
    formulario: lerFormularioSeguro_(),
    url: ss.getUrl(),
    versao: versaoDados_(),
  };
}

/** Grava tudo na planilha (chamado automaticamente a cada alteração). */
function salvar(dados) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    // Se outro aparelho salvou depois que este carregou, devolve os dados atuais para o app juntar as mudanças.
    if (dados.base !== undefined && dados.base !== null && String(dados.base) !== versaoDados_()) {
      return { conflito: true, dados: carregar() };
    }
    const ss = planilha_();
    escrever_(aba_(ss, 'Estadias'), CAMPOS_ESTADIAS, dados.estadias || []);
    escrever_(aba_(ss, 'Custos'), CAMPOS_CUSTOS, dados.custos || []);
    escreverResumo_(aba_(ss, 'Resumo mensal'), dados.resumo || []);
    if (dados.tarefas) escrever_(aba_(ss, 'Tarefas'), CAMPOS_TAREFAS, dados.tarefas.map((t) => Object.assign({}, t, { feita: t.feita ? 'Sim' : 'Não' })));
    if (dados.config) escreverConfig_(ss, dados.config);
    let avisoAgenda = '';
    try { sincronizarAgenda_(ss, dados.estadias || []); } catch (e) { avisoAgenda = String(e && e.message ? e.message : e); }
    const versao = String(Date.now());
    PropertiesService.getScriptProperties().setProperty('VERSAO_DADOS', versao);
    try { backupDiario_(dados); } catch (e) { /* o backup não pode impedir o salvamento */ }
    return { ok: true, em: new Date().toISOString(), avisoAgenda: avisoAgenda, versao: versao };
  } finally {
    lock.releaseLock();
  }
}

// ---------- auxiliares ----------

function planilha_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('PLANILHA_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { /* apagada ou sem acesso: cria outra */ }
  }
  const ss = SpreadsheetApp.create(NOME_PLANILHA);
  ss.getSheets()[0].setName('Estadias');
  ss.insertSheet('Custos');
  ss.insertSheet('Resumo mensal');
  props.setProperty('PLANILHA_ID', ss.getId());
  return ss;
}

function aba_(ss, nome) {
  return ss.getSheetByName(nome) || ss.insertSheet(nome);
}

function textoData_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(v);
}

function ler_(sh, campos) {
  const valores = sh.getDataRange().getValues();
  if (valores.length < 2) return [];
  const cab = valores[0].map(String);
  const idx = campos.map(([, rotulo]) => cab.indexOf(rotulo));
  const lista = [];
  valores.slice(1).forEach((linha, n) => {
    if (!linha.some((c) => c !== '' && c !== null)) return;
    const o = {};
    campos.forEach(([chave], i) => {
      const v = idx[i] >= 0 ? linha[idx[i]] : '';
      if (chave === 'valor') o[chave] = Number(String(v).replace(',', '.')) || 0;
      else if (chave === 'hospedes' || chave === 'faxinaValor') o[chave] = v === '' || v === null ? '' : (Number(String(v).replace(',', '.')) || '');
      else if ((chave === 'faxinaHora' || chave === 'horaCheckin' || chave === 'horaCheckout') && Object.prototype.toString.call(v) === '[object Date]') o[chave] = Utilities.formatDate(v, Session.getScriptTimeZone(), 'HH:mm');
      else if (chave === 'mes' && Object.prototype.toString.call(v) === '[object Date]') o[chave] = Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM');
      else o[chave] = v === '' || v === null ? '' : textoData_(v);
    });
    if (!o.id) o.id = 'linha' + (n + 2) + '-' + Date.now().toString(36);
    lista.push(o);
  });
  return lista;
}

function escrever_(sh, campos, itens) {
  const linhas = [campos.map(([, r]) => r)].concat(
    itens.map((o) => campos.map(([k]) => (o[k] === undefined || o[k] === null ? '' : o[k])))
  );
  sh.clearContents();
  const faixa = sh.getRange(1, 1, linhas.length, campos.length);
  faixa.setNumberFormat('@');
  const colValor = campos.findIndex(([k]) => k === 'valor') + 1;
  if (colValor > 0 && linhas.length > 1) sh.getRange(2, colValor, linhas.length - 1, 1).setNumberFormat('R$ #,##0.00');
  faixa.setValues(linhas);
  sh.getRange(1, 1, 1, campos.length).setFontWeight('bold');
  sh.setFrozenRows(1);
}

function escreverResumo_(sh, linhas) {
  sh.clearContents();
  const todas = [CABECALHO_RESUMO].concat(linhas);
  sh.getRange(1, 1, todas.length, CABECALHO_RESUMO.length).setValues(todas);
  if (linhas.length) sh.getRange(2, 5, linhas.length, 5).setNumberFormat('R$ #,##0.00');
  sh.getRange(1, 1, 1, CABECALHO_RESUMO.length).setFontWeight('bold');
  sh.setFrozenRows(1);
}

// ---------- contas fixas ----------

function lerConfig_(ss) {
  const sh = ss.getSheetByName('Contas fixas');
  const fixasAte = PropertiesService.getScriptProperties().getProperty('FIXAS_ATE') || '';
  if (!sh) return null;
  const v = sh.getDataRange().getValues();
  const fixas = v.slice(1).filter((r) => r[0] !== '').map((r) => ({
    categoria: String(r[0]),
    auto: String(r[1]).toLowerCase().indexOf('auto') === 0,
    valor: r[2] === '' ? '' : Number(String(r[2]).replace(',', '.')) || '',
  }));
  const vf = PropertiesService.getScriptProperties().getProperty('VALOR_FAXINA');
  let formMapa = {};
  try { formMapa = JSON.parse(PropertiesService.getScriptProperties().getProperty('FORM_MAPA') || '{}'); } catch (e) {}
  return { fixas: fixas, fixasAte: fixasAte, valorFaxina: vf ? Number(vf) : 157, formMapa: formMapa };
}

function escreverConfig_(ss, config) {
  const sh = aba_(ss, 'Contas fixas');
  const linhas = [['Conta', 'Lançamento', 'Valor']].concat(
    (config.fixas || []).map((f) => [f.categoria, f.auto ? 'Automático' : 'A lançar', f.auto ? Number(f.valor) || 0 : ''])
  );
  sh.clearContents();
  sh.getRange(1, 1, linhas.length, 3).setValues(linhas);
  sh.getRange(1, 1, 1, 3).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (config.fixasAte) PropertiesService.getScriptProperties().setProperty('FIXAS_ATE', config.fixasAte);
  if (config.formMapa) PropertiesService.getScriptProperties().setProperty('FORM_MAPA', JSON.stringify(config.formMapa));
  if (config.valorFaxina) PropertiesService.getScriptProperties().setProperty('VALOR_FAXINA', String(config.valorFaxina));
}

// ---------- Google Agenda ----------

function agenda_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('AGENDA_ID');
  if (id) {
    const cal = CalendarApp.getCalendarById(id);
    if (cal) return cal;
  }
  const cal = CalendarApp.createCalendar(NOME_AGENDA, { color: CalendarApp.Color.BLUE });
  props.setProperty('AGENDA_ID', cal.getId());
  return cal;
}

function agendaFaxina_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('AGENDA_FAXINA_ID');
  if (id) {
    const cal = CalendarApp.getCalendarById(id);
    if (cal) return cal;
  }
  const cal = CalendarApp.createCalendar(NOME_AGENDA_FAXINA, { color: CalendarApp.Color.ORANGE });
  props.setProperty('AGENDA_FAXINA_ID', cal.getId());
  return cal;
}

function horaMin_(iso, hhmm) {
  const p = iso.split('-').map(Number);
  const h = String(hhmm || '11:00').split(':').map(Number);
  return new Date(p[0], p[1] - 1, p[2], h[0] || 0, h[1] || 0, 0);
}

function proximoCheckin_(estadias, depoisDe, ignorarId) {
  let prox = null;
  estadias.forEach((o) => {
    if (o.id === ignorarId || !o.checkin || o.checkin < depoisDe) return;
    if (!prox || o.checkin < prox.checkin) prox = o;
  });
  return prox;
}

function criarFaxina_(cal, e, prox) {
  const ini = horaMin_(e.faxinaData, e.faxinaHora);
  const fim = new Date(ini.getTime() + DURACAO_FAXINA_HORAS * 3600 * 1000);
  const desc = [
    'Saída do hóspede: ' + br_(e.checkout) + ' às ' + (e.horaCheckout || HORA_CHECKOUT + ':00') + (e.horaCheckout ? ' (prevista)' : ''),
    prox ? 'Próxima entrada: ' + br_(prox.checkin) + ' às ' + (prox.horaCheckin || HORA_CHECKIN + ':00') + (prox.hospedes ? ' · ' + prox.hospedes + ' hóspede(s)' : '') : 'Próxima entrada: ainda sem reserva',
  ].join('\n');
  const titulo = (e.faxinaStatus === 'Agendada' ? '🧹 ' : '✅ ') + 'Faxina — Apto 206';
  const ev = cal.createEvent(titulo, ini, fim, { description: desc, location: 'Apto 206' });
  ev.removeAllReminders(); ev.addPopupReminder(24 * 60); ev.addPopupReminder(120);
  return ev.getId();
}

function dataHora_(iso, hora) {
  const p = iso.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2], hora, 0, 0);
}

function br_(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—'; }

function criarEventos_(cal, e) {
  const n = Math.round((dataHora_(e.checkout, 12) - dataHora_(e.checkin, 12)) / 864e5);
  const qtd = e.hospedes ? e.hospedes + (Number(e.hospedes) > 1 ? ' hóspedes' : ' hóspede') : '';
  const desc = [
    n + (n > 1 ? ' noites' : ' noite') + ': ' + br_(e.checkin) + ' a ' + br_(e.checkout),
    'Chegada prevista: ' + (e.horaCheckin || 'não informada') + ' · Saída prevista: ' + (e.horaCheckout || 'não informada'),
    qtd ? 'Hóspedes: ' + e.hospedes : '',
    'Valor: R$ ' + Number(e.valor || 0).toFixed(2).replace('.', ','),
    e.pagamento ? 'Pagamento cai em ' + br_(e.pagamento) : '',
    e.obs ? 'Obs.: ' + e.obs : '',
  ].filter(String).join('\n');
  const iniIn = horaMin_(e.checkin, e.horaCheckin || HORA_CHECKIN + ':00');
  const evIn = cal.createEvent('🔑 Check-in: ' + e.hospede + (qtd ? ' (' + qtd + ')' : ''),
    iniIn, new Date(iniIn.getTime() + 3600 * 1000), { description: desc, location: 'Apto 206' });
  evIn.removeAllReminders(); evIn.addPopupReminder(24 * 60); evIn.addPopupReminder(120);
  const iniOut = horaMin_(e.checkout, e.horaCheckout || HORA_CHECKOUT + ':00');
  const evOut = cal.createEvent('🚪 Check-out: ' + e.hospede,
    iniOut, new Date(iniOut.getTime() + 3600 * 1000), { description: desc, location: 'Apto 206' });
  evOut.removeAllReminders(); evOut.addPopupReminder(24 * 60); evOut.addPopupReminder(60);
  // faixa de dia inteiro cobrindo toda a estadia (do check-in ao dia do check-out)
  const fimFaixa = new Date(dataHora_(e.checkout, 12).getTime() + 864e5);
  const evEst = cal.createAllDayEvent('🏠 ' + e.hospede + (qtd ? ' (' + qtd + ')' : ''), dataHora_(e.checkin, 12), fimFaixa,
    { description: desc, location: 'Apto 206' });
  evEst.removeAllReminders();
  return { ein: evIn.getId(), eout: evOut.getId(), eest: evEst.getId() };
}

function apagarEventos_(cal, reg) {
  [reg.ein, reg.eout, reg.eest].forEach((id) => {
    if (!id) return;
    try { const ev = cal.getEventById(id); if (ev) ev.deleteEvent(); } catch (err) { /* já apagado */ }
  });
}

/** Cria, atualiza ou apaga os eventos das estadias futuras conforme o que está cadastrado. */
function sincronizarAgenda_(ss, estadias) {
  const sh = aba_(ss, '_agenda');
  const v = sh.getDataRange().getValues();
  const mapa = {};
  v.slice(1).forEach((r) => { if (r[0]) mapa[r[0]] = { ass: String(r[1]), ein: String(r[2]), eout: String(r[3]), assF: String(r[4] || ''), efx: String(r[5] || ''), eest: String(r[6] || '') }; });
  const tz = Session.getScriptTimeZone();
  const hoje = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const novo = {};
  let mudou = false, cal = null, calF = null;
  const getCal = () => cal || (cal = agenda_());
  const getCalF = () => calF || (calF = agendaFaxina_());
  const apagarFx = (reg) => { if (!reg || !reg.efx) return; try { const ev = getCalF().getEventById(reg.efx); if (ev) ev.deleteEvent(); } catch (err) {} };
  estadias.forEach((e) => {
    const ant = mapa[e.id] || null;
    const reg = { ass: ant ? ant.ass : '', ein: ant ? ant.ein : '', eout: ant ? ant.eout : '', assF: ant ? ant.assF : '', efx: ant ? ant.efx : '', eest: ant ? ant.eest : '' };
    // check-in / check-out
    const valida = e.hospede && iso.test(e.checkin) && iso.test(e.checkout) && e.checkout > e.checkin;
    if (valida && e.checkout >= hoje) {
      const ass = ['v2', e.hospede, e.hospedes, e.checkin, e.checkout, e.horaCheckin, e.horaCheckout, e.valor, e.obs].join('|');
      if (ass !== reg.ass) {
        if (reg.ein || reg.eout || reg.eest) apagarEventos_(getCal(), reg);
        const ids = criarEventos_(getCal(), e);
        reg.ass = ass; reg.ein = ids.ein; reg.eout = ids.eout; reg.eest = ids.eest; mudou = true;
      }
    }
    // faxina
    const temFax = e.faxinaStatus && iso.test(e.faxinaData || '');
    if (temFax && e.faxinaData >= hoje) {
      const prox = proximoCheckin_(estadias, e.faxinaData, e.id);
      const assF = [e.faxinaData, e.faxinaHora, e.faxinaStatus, e.checkout, e.horaCheckout, prox ? prox.checkin + '/' + prox.horaCheckin + '/' + prox.hospedes : ''].join('|');
      if (assF !== reg.assF) { apagarFx(reg); reg.efx = criarFaxina_(getCalF(), e, prox); reg.assF = assF; mudou = true; }
    } else if (!e.faxinaStatus && reg.efx) { apagarFx(reg); reg.efx = ''; reg.assF = ''; mudou = true; }
    if (reg.ass || reg.efx) novo[e.id] = reg;
  });
  Object.keys(mapa).forEach((id) => {
    if (!estadias.some((e) => e.id === id)) { apagarEventos_(getCal(), mapa[id]); apagarFx(mapa[id]); mudou = true; }
  });
  if (!mudou) return;
  const linhas = [['ID da estadia', 'Assinatura', 'Evento check-in', 'Evento check-out', 'Assinatura faxina', 'Evento faxina', 'Evento estadia']].concat(
    Object.keys(novo).map((id) => [id, novo[id].ass, novo[id].ein, novo[id].eout, novo[id].assF, novo[id].efx, novo[id].eest || ''])
  );
  sh.clearContents();
  sh.getRange(1, 1, linhas.length, 7).setNumberFormat('@').setValues(linhas);
  if (!sh.isSheetHidden()) sh.hideSheet();
}

// ---------- Google Forms (cadastro de hóspedes) ----------

// Botão "Buscar respostas novas": lê o formulário na hora e guarda o resultado.
function atualizarFormulario() { return lerFormularioSeguro_(true); }

// Ler o Google Forms é a parte mais lenta de abrir o app. O resultado fica guardado por 10 minutos.
function lerFormularioSeguro_(forcar) {
  if (!FORM_ID) return null;
  const cache = CacheService.getScriptCache();
  if (!forcar) {
    const guardado = cache.get('formulario-v1');
    if (guardado) { try { return JSON.parse(guardado); } catch (e) { /* lê de novo */ } }
  }
  let r;
  try { r = lerFormulario_(); } catch (e) { return { erro: String(e && e.message ? e.message : e), respostas: [] }; }
  try { const txt = JSON.stringify(r); if (txt.length < 95000) cache.put('formulario-v1', txt, 600); } catch (e) { /* sem cache, tudo bem */ }
  return r;
}

function respTexto_(item, r) {
  if (r === null || r === undefined) return '';
  if (item.getType() === FormApp.ItemType.FILE_UPLOAD) {
    return [].concat(r).map((id) => 'https://drive.google.com/open?id=' + id).join(' ');
  }
  if (Array.isArray(r)) return r.map((x) => (Array.isArray(x) ? x.join(', ') : x)).join('; ');
  return String(r);
}

function lerFormulario_() {
  const form = FormApp.openById(FORM_ID);
  const respostas = form.getResponses().slice(-300).map((r) => ({
    id: r.getId(),
    em: r.getTimestamp().toISOString(),
    itens: r.getItemResponses().map((ir) => ({ p: ir.getItem().getTitle(), r: respTexto_(ir.getItem(), ir.getResponse()) })),
  }));
  return { titulo: form.getTitle(), url: form.getPublishedUrl(), respostas: respostas };
}

// ---------- relatório em PDF ----------
// Recebe o PDF montado na página e salva na pasta "Relatórios Apto 206" do seu Drive.
function salvarPdf(base64, nome) {
  var NOME_PASTA = 'Relatórios Apto 206';
  var it = DriveApp.getFoldersByName(NOME_PASTA);
  var pasta = it.hasNext() ? it.next() : DriveApp.createFolder(NOME_PASTA);
  var nomeSeguro = String(nome || 'Relatorio-Apto206.pdf').replace(/[^\w.\- ]/g, '');
  if (!/\.pdf$/i.test(nomeSeguro)) nomeSeguro += '.pdf';
  var blob = Utilities.newBlob(Utilities.base64Decode(base64), 'application/pdf', nomeSeguro);
  var arq = pasta.createFile(blob);
  return arq.getUrl();
}

// ---------- backup diário em JSON no Drive ----------
// Guarda uma cópia por dia na pasta "Backups Apto 206" e mantém os 30 dias mais recentes.
function pastaBackup_() {
  const it = DriveApp.getFoldersByName('Backups Apto 206');
  return it.hasNext() ? it.next() : DriveApp.createFolder('Backups Apto 206');
}
function backupDiario_(dados) {
  const tz = Session.getScriptTimeZone();
  const dia = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const props = PropertiesService.getScriptProperties();
  const pasta = pastaBackup_();
  const nome = 'backup-apto206-' + dia + '.json';
  const conteudo = JSON.stringify({ app: 'airbnb-apto206', v: 1, geradoEm: new Date().toISOString(), estadias: dados.estadias || [], custos: dados.custos || [], config: dados.config || {}, tarefas: dados.tarefas || [] });
  const existentes = pasta.getFilesByName(nome);
  if (existentes.hasNext()) existentes.next().setContent(conteudo);
  else pasta.createFile(nome, conteudo, 'application/json');
  if (props.getProperty('ULTIMA_LIMPEZA_BACKUP') === dia) return;
  props.setProperty('ULTIMA_LIMPEZA_BACKUP', dia);
  const arqs = [];
  const it = pasta.getFiles();
  while (it.hasNext()) { const f = it.next(); if (/^backup-apto206-\d{4}-\d{2}-\d{2}/.test(f.getName())) arqs.push(f); }
  arqs.sort((a, b) => (a.getName() < b.getName() ? 1 : -1));
  const dias = new Set();
  arqs.forEach((f) => { const d = f.getName().slice(15, 25); if (dias.has(d) || dias.size >= 30) f.setTrashed(true); else dias.add(d); });
}
