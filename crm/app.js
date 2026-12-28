/* CRM · Tu inversión en Dubái — panel (vanilla JS, sin dependencias) */
(function () {
  "use strict";

  var API = "api.php?action=";
  var TZ = (Intl.DateTimeFormat().resolvedOptions().timeZone) || "UTC";
  var S = {
    leads: [], ventas: [], hitos: {}, stages: {}, csrf: "", notify: "", ics: "",
    page: "inicio", q: "", origen: "", etapa: "", hoy: false, vista: savedView(), orden: savedSort().por, dir: savedSort().dir, plegadas: savedFolds(),
    open: null, dirty: false,
    cal: {}, calErr: "", month: null, day: null, calView: savedCalView(),
    tpls: null, docs: null, carpetas: [], carpeta: "", newFolder: false, docSort: "fecha", docDir: "desc", mail: { to: "", tpl: "", asunto: "", cuerpo: "", boletin: false, imagen: "", boton: false, simple: false, lista: [], hechos: {}, forEmail: "" }
  };
  var PAGES = { inicio: "Inicio", contactos: "Contactos", ventas: "Ventas", referidores: "Colaboradores", correo: "Correo", calendario: "Calendario", documentos: "Documentos" };
  var STAGE_HINT = {
    lead: "Acaba de llegar",
    qualified: "Presupuesto y plazo claros",
    opportunity: "Proyecto concreto / reserva",
    customer: "Ha comprado",
    nurturing: "Aún no: seguir en contacto",
    discarded: "No sigue adelante"
  };
  var ORIGENES = ["Web", "Formulario", "Meta", "YouTube", "Referido", "Directo"];
  // Cómo se ve cada origen en pantalla (el valor guardado sigue siendo el corto)
  var ORIGEN_TXT = { Referido: "Referido (Edu)", Directo: "Directo (amigos)" };
  function oName(o) { return ORIGEN_TXT[o] || o; }
  var PRESUPUESTOS = ["Por definir", "Menos de 250.000 €", "250.000 – 500.000 €", "500.000 – 1.000.000 €", "Más de 1.000.000 €"];
  var OBJETIVOS = ["Rentabilidad por alquiler", "Revalorización / reventa", "Golden Visa / residencia", "Segunda vivienda", "Crear empresa en Dubái"];
  // Colores de los eventos de Google según palabras del título (se cambian en Ajustes).
  var PALETA = { rojo: ["#d50000", "#fff"], naranja: ["#f4511e", "#fff"], amarillo: ["#f6bf26", "#3b2f00"], verde: ["#0b8043", "#fff"], azul: ["#1a73e8", "#fff"], morado: ["#8e24aa", "#fff"], rosa: ["#d81b60", "#fff"], gris: ["#616161", "#fff"] };
  var DEFAULT_COLORES = [{ p: "reunión, meeting", c: "rojo" }, { p: "llamada", c: "azul" }, { p: "dubai", c: "verde" }];
  function plain(t) { return String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
  function evColor(e) {
    var own = S.evcol && e.serie && S.evcol[e.serie];
    if (own && PALETA[own]) return PALETA[own];
    var txt = plain(e.titulo + " " + (e.lugar || ""));
    var rules = S.colores || DEFAULT_COLORES;
    for (var i = 0; i < rules.length; i++) {
      var words = rules[i].p.split(",").map(function (w) { return plain(w).trim(); }).filter(Boolean);
      if (words.some(function (w) { return txt.indexOf(w) > -1; })) return PALETA[rules[i].c];
    }
    return null;
  }
  function evStyle(e) { var c = evColor(e); return c ? ' style="--evc:' + c[0] + ";--evt:" + c[1] + '"' : ""; }
  var WA_LINK = "https://wa.me/message/QI3A7Q5BXFTCA1";
  var EMAIL_IMG = "/assets/img/email-dubai.jpg";
  var DOC_EXT = "pdf,doc,docx,xls,xlsx,ppt,pptx,jpg,jpeg,png,webp,heic,txt,csv,zip,mp4,mov";

  /* ---------- Utilidades ---------- */
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function today() { return ymd(new Date()); }
  // Fecha de la última nota escrita a mano ("" si nunca se escribió ninguna).
  function lastNote(l) {
    var f = "";
    (l.actividad || []).forEach(function (a) { if (a.tipo === "nota" && a.fecha > f) f = a.fecha; });
    return f;
  }
  function daysSince(iso) { return Math.floor((Date.now() - new Date(iso).getTime()) / 864e5); }
  function noteAge(l) {
    var f = lastNote(l);
    if (!f) return { txt: "Sin notas", cls: "old" };
    var n = daysSince(f);
    var txt = n < 1 ? "hoy" : n === 1 ? "ayer" : n < 60 ? "hace " + n + " días" : "hace " + Math.floor(n / 30) + " meses";
    return { txt: "Nota " + txt, cls: n > 30 ? "old" : n > 7 ? "warn" : "ok" };
  }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function parseDay(s) { return new Date(s + "T12:00:00"); }
  function fmtDate(iso, withTime) {
    if (!iso) return "";
    var d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
    if (isNaN(d)) return iso;
    var o = { day: "numeric", month: "short" };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = "numeric";
    if (withTime) { o.hour = "2-digit"; o.minute = "2-digit"; }
    return d.toLocaleDateString("es-ES", o);
  }
  function fmtTime(iso) { return new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }); }
  function dayLabel(s) {
    var t = today();
    if (s === t) return "Hoy";
    if (s === ymd(addDays(new Date(), 1))) return "Mañana";
    var txt = parseDay(s).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  }
  function num(v) { var n = parseFloat(String(v || "").replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".")); return isNaN(n) ? 0 : n; }
  function money(n) { return n ? n.toLocaleString("es-ES", { maximumFractionDigits: 0 }) + " €" : "—"; }
  // Ventas: en dírhams (AED)
  function aed(n) { return n ? n.toLocaleString("es-ES", { maximumFractionDigits: 0 }) + " AED" : "—"; }
  function size(b) { return b > 1048576 ? (b / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function initials(l) {
    var s = (l.nombre || l.email || "?").trim().split(/\s+/);
    return ((s[0] || "")[0] + ((s[1] || "")[0] || "")).toUpperCase();
  }
  function waLink(tel) {
    var d = String(tel || "").replace(/\D/g, "");
    if (d.indexOf("00") === 0) d = d.slice(2);
    if (d.length === 9 && /^[67]/.test(d)) d = "34" + d; // móvil español sin prefijo
    return d.length >= 8 ? "https://wa.me/" + d : "";
  }
  function overdue(l) { return !!l.seguimiento && l.seguimiento <= today() && l.etapa !== "customer" && l.etapa !== "discarded"; }
  function leadById(id) { return S.leads.filter(function (x) { return x.id === id; })[0]; }
  function up(t) { return String(t || "").toLocaleUpperCase("es"); }
  function leadName(id) { var l = leadById(id); return l ? (up(l.nombre) || l.email || "Sin nombre") : ""; }
  function eventDay(e) { return e.todoElDia ? e.inicio : ymd(new Date(e.inicio)); }
  var FOLLOW_MIN = 10; // duración de las próximas acciones con hora (llamadas, mensajes)
  function followStart(day, hora) { var t = parseDay(day); var p = String(hora).split(":"); t.setHours(+p[0] || 0, +p[1] || 0, 0, 0); return t; }
  function gcalLink(title, day, details, hora) {
    var d = (day || today()).replace(/-/g, ""), dates;
    if (hora && /^\d{2}:\d{2}$/.test(hora)) {
      var st = followStart(day || today(), hora), en = new Date(st.getTime() + FOLLOW_MIN * 60000);
      var f = function (x) { return ymd(x).replace(/-/g, "") + "T" + String(x.getHours()).padStart(2, "0") + String(x.getMinutes()).padStart(2, "0") + "00"; };
      dates = f(st) + "/" + f(en);
    } else dates = d + "/" + ymd(addDays(parseDay(day || today()), 1)).replace(/-/g, "");
    return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(title || "") +
      "&dates=" + dates + (details ? "&details=" + encodeURIComponent(details) : "");
  }
  function followWhen(l) { return fmtDate(l.seguimiento) + (l.hora ? " · " + l.hora : ""); }
  var ICON = {
    cal: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    user: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/></svg>',
    file: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>'
  };

  function toast(t, bad) {
    var el = $("#toast");
    el.textContent = t;
    el.className = "toast is-on" + (bad ? " bad" : "");
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { el.className = "toast"; }, 2800);
  }

  function api(action, data, isForm) {
    if (S.soloLectura && data !== undefined) {
      if (action === "seen") return Promise.resolve({ ok: true });
      return Promise.reject(new Error(S.invitado ? "Modo invitado: puedes verlo todo, pero no modificar nada." : "Tu acceso es de solo lectura."));
    }
    var opts = { credentials: "same-origin" };
    if (data !== undefined) {
      opts.method = "POST";
      opts.headers = { "X-CSRF": S.csrf };
      if (isForm) opts.body = data;
      else { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(data); }
    }
    return fetch(API + action, opts).then(function (r) {
      if (r.status === 401) { location.reload(); throw new Error("auth"); }
      return r.json().catch(function () { return { error: "Respuesta no válida del servidor" }; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || "Error");
        return j;
      });
    });
  }

  function load(silent) {
    return api("state").then(function (j) {
      var before = S.leads.length;
      S.leads = j.leads || [];
      S.ventas = j.ventas || [];
      S.hitos = j.hitos || {};
      S.stages = j.stages;
      S.csrf = j.csrf;
      S.notify = j.notify || "";
      S.invitado = !!j.invitado; S.guestOn = !!j.guest_on;
      S.agencia = j.agencia || null;
      // Si quedaron formularios sin llegar al CRM de la agencia, se reintentan al abrir el CRM
      if (S.agencia && S.agencia.on && S.agencia.cola > 0 && !S.agenciaTried) {
        S.agenciaTried = true;
        api("agencia_flush", {}).then(function (k) { S.agencia.cola = k.cola; S.agencia.ultimo = k.ultimo || S.agencia.ultimo; }, function () {});
      }
      S.usuario = j.usuario || null; S.usuarios = j.usuarios || [];
      S.soloLectura = S.invitado || !!(S.usuario && !S.usuario.editar);
      if (S.invitado) guestMode("👁 Invitado · solo lectura");
      else if (S.usuario && !S.usuario.editar) guestMode("👤 " + S.usuario.nombre + " · solo lectura");
      else if (S.usuario) userMode();
      S.ics = j.ics || "";
      S.feed = j.feed || "";
      S.colores = j.colores || DEFAULT_COLORES;
      S.evcol = j.evcolores || {};
      S.smtp = j.smtp || ""; S.smtpName = j.smtp_name || ""; S.smtpHost = j.smtp_host || "smtp.gmail.com"; S.smtpPort = j.smtp_port || 465;
      if (silent && S.leads.length > before) toast("Nuevo contacto recibido desde la web");
      if (S.ready && !S.open && (!silent || ["inicio", "contactos", "ventas"].indexOf(S.page) > -1)) render();
    }).catch(function (e) { if (e.message !== "auth") toast("No se pudo cargar el CRM", true); });
  }

  // Eventos de Google Calendar por rango. En memoria 2 min; force = pedir a Google ahora mismo (sin copia).
  function loadCal(from, to, force) {
    var key = from + "_" + to, c0 = S.cal[key];
    if (c0 && !force && Date.now() - c0.at < 120000) return Promise.resolve(c0);
    return api("calendar&from=" + from + "&to=" + to + "&tz=" + encodeURIComponent(TZ) + (force ? "&fresh=1" : "")).then(function (j) {
      S.calErr = j.error || j.aviso || "";
      S.calRead = j.leido || "";
      S.cal[key] = { eventos: j.eventos || [], conectado: !!j.conectado, at: Date.now() };
      return S.cal[key];
    }).catch(function (e) { S.calErr = e.message; return { eventos: [], conectado: !!S.ics }; });
  }

  /* ---------- Navegación ---------- */
  function go(page) {
    if (!PAGES[page]) page = "inicio";
    S.page = page;
    $("#page-title").textContent = PAGES[page];
    document.title = PAGES[page] + " · CRM";
    $$(".nav-link[data-nav]").forEach(function (a) { a.classList.toggle("is-on", a.getAttribute("data-nav") === page); });
    render();
    $(".content").scrollTop = 0;
    window.scrollTo(0, 0);
  }

  function render() {
    var fn = { inicio: renderHome, contactos: renderContacts, ventas: renderSales, busquedas: renderPros, referidores: renderRefs, correo: renderMail, calendario: renderCalendar, documentos: renderDocs }[S.page];
    $("#main").className = "page page-" + S.page;
    fn();
  }

  /* ---------- Inicio ---------- */
  function greeting() {
    var h = new Date().getHours();
    return h < 13 ? "Buenos días" : h < 20 ? "Buenas tardes" : "Buenas noches";
  }

  function statsHtml() {
    var L = S.leads, week = Date.now() - 7 * 864e5;
    var nuevos = L.filter(function (l) { return new Date(l.creado).getTime() > week; }).length;
    var clientes = L.filter(function (l) { return l.etapa === "customer"; }).length;
    var abierto = L.filter(function (l) { return l.etapa === "qualified" || l.etapa === "opportunity"; })
      .reduce(function (s, l) { return s + num(l.valor); }, 0);
    var conv = L.length ? Math.round(clientes / L.length * 100) : 0;
    return '<section class="stats">' + [
      ["Contactos", L.length, ""],
      ["Nuevos esta semana", nuevos, ""],
      ["En negociación", money(abierto), "Cualificado + Oportunidad", money(Math.round(abierto * 0.04))],
      ["Clientes", clientes, conv + "% de conversión"]
    ].map(function (s) {
      return '<div class="stat"><span>' + s[0] + "</span><b>" + esc(s[1]) + "</b>" + (s[2] ? "<small>" + esc(s[2]) + "</small>" : "") +
        (s[3] ? '<p class="pot">Potencial comisión (4 %) <strong>' + esc(s[3]) + "</strong></p>" : "") + "</div>";
    }).join("") + "</section>";
  }

  function renderHome() {
    var t = new Date();
    var from = ymd(t), to = ymd(addDays(t, 7));
    var due = S.leads.filter(overdue).sort(function (a, b) { return a.seguimiento.localeCompare(b.seguimiento); });
    var recent = S.leads.slice().sort(function (a, b) { return (b.creado || "").localeCompare(a.creado || ""); }).slice(0, 6);
    var counts = Object.keys(S.stages).map(function (k) { return [k, S.leads.filter(function (l) { return l.etapa === k; }).length]; });
    var max = Math.max.apply(null, counts.map(function (c) { return c[1]; }).concat([1]));
    var dateTxt = t.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });

    $("#main").innerHTML =
      '<div class="hello"><h2>' + greeting() + ", " + esc(S.usuario ? S.usuario.nombre.split(" ")[0] : "Pascual") + "</h2><p>" + esc(dateTxt.charAt(0).toUpperCase() + dateTxt.slice(1)) + "</p></div>" +
      '<div class="home-grid">' +
      '<section class="panel tasks"><header class="panel-h"><h3>Tareas pendientes</h3>' +
      '<a class="btn ghost sm" href="' + gcalLink("", today()) + '" target="_blank" rel="noopener">+ Tarea en Google Calendar</a></header>' +
      '<div id="home-tasks"><p class="muted">Cargando tu Google Calendar…</p></div>' +
      (due.length ? '<h4 class="sub">Seguimientos de contactos</h4><ul class="task-list">' + due.map(function (l) {
        return '<li class="task crm' + (l.seguimiento < from ? " late" : "") + '" data-id="' + esc(l.id) + '" tabindex="0"><span class="t-when">' +
          (l.seguimiento < from ? "Atrasado · " + followWhen(l) : "Hoy" + (l.hora ? " · " + l.hora : "")) + '</span><span class="t-what">' + ICON.user + " " +
          esc(up(l.nombre) || l.email) + (l.proxima_accion ? " — " + esc(l.proxima_accion) : "") + "</span></li>";
      }).join("") + "</ul>" : "") +
      "</section>" +
      '<div class="home-side">' + statsHtml() +
      '<section class="panel"><header class="panel-h"><h3>Pipeline</h3><a href="#contactos" class="link">Ver contactos →</a></header><div class="bars">' +
      counts.map(function (c) {
        return '<a href="#contactos" class="bar-row"><span>' + esc(S.stages[c[0]]) + '</span><span class="bar"><i class="s-' + c[0] + '" style="width:' + (c[1] / max * 100) + '%"></i></span><b>' + c[1] + "</b></a>";
      }).join("") + "</div></section>" +
      '<section class="panel"><header class="panel-h"><h3>Últimos contactos</h3><a href="#contactos" class="link">Ver todos →</a></header>' +
      (recent.length ? '<ul class="mini-list">' + recent.map(function (l) {
        return '<li data-id="' + esc(l.id) + '" tabindex="0"><span class="avatar">' + esc(initials(l)) + '</span><span class="who"><b>' + esc(up(l.nombre) || "Sin nombre") +
          (l.nuevo ? ' <span class="pill new">Nuevo</span>' : "") + "</b><small>" + esc(oName(l.origen || "")) + " · " + fmtDate(l.creado) + '</small></span><span class="stage s-' + esc(l.etapa) + '">' + esc(S.stages[l.etapa] || "") + "</span></li>";
      }).join("") + "</ul>" : '<p class="muted">Aún no hay contactos. Los formularios de la web aparecerán aquí solos.</p>') +
      "</section></div></div>";

    if (!S.ics) {
      $("#home-tasks").innerHTML = '<div class="connect"><p><b>Conecta tu Google Calendar</b> para ver aquí las tareas y citas que te programes.</p><button class="btn primary sm" data-act="settings">Conectar</button></div>';
      return;
    }
    loadCal(from, to).then(function (c) {
      var box = $("#home-tasks");
      if (!box) return;
      if (S.calErr) { box.innerHTML = '<p class="err">' + esc(S.calErr) + "</p>"; return; }
      var list = c.eventos.filter(function (e) { return e.todoElDia ? e.fin >= from : eventDay(e) >= from; });
      if (!list.length) { box.innerHTML = '<p class="muted">Nada programado para los próximos 7 días.</p>'; return; }
      var groups = {};
      list.forEach(function (e) { var d = e.todoElDia && e.inicio < from ? from : eventDay(e); (groups[d] = groups[d] || []).push(e); });
      box.innerHTML = Object.keys(groups).sort().map(function (d) {
        return '<h4 class="sub">' + esc(dayLabel(d)) + '</h4><ul class="task-list">' + groups[d].map(eventLi).join("") + "</ul>";
      }).join("");
    });
  }

  // Muestrario para cambiar el color de un evento a mano («Auto» = según las palabras de Ajustes).
  // Botón con el color actual; al pulsarlo se abren los colores (círculos) para elegir otro.
  function colorPicker(e) {
    var own = (S.evcol || {})[e.serie] || "", cur = evColor(e);
    return '<span class="ev-pick" data-serie="' + esc(e.serie || "") + '"><button type="button" class="ev-cur" data-act="ev-open" aria-haspopup="true" aria-expanded="false" title="Cambiar color">' +
      '<i style="background:' + (cur ? cur[0] : "#2f7de1") + '"></i><span aria-hidden="true">▾</span></button>' +
      '<span class="ev-menu" role="menu" hidden>' + Object.keys(PALETA).map(function (k) {
        return '<button type="button" class="sw' + (own === k ? " on" : "") + '" role="menuitemradio" aria-checked="' + (own === k) + '" data-act="ev-color" data-c="' + k + '" style="background:' + PALETA[k][0] + '" title="' + k + '" aria-label="' + k + '"></button>';
      }).join("") + '<button type="button" class="sw auto' + (own ? "" : " on") + '" role="menuitemradio" aria-checked="' + !own + '" data-act="ev-color" data-c="" title="Automático (según las palabras de Ajustes)" aria-label="Automático">A</button></span></span>';
  }
  function eventLi(e, pick) {
    var past = !e.todoElDia && new Date(e.fin).getTime() < Date.now();
    return '<li class="task' + (past ? " done" : "") + '"' + evStyle(e) + '><span class="t-when">' + (e.todoElDia ? "Todo el día" : fmtTime(e.inicio) + "–" + fmtTime(e.fin)) +
      '</span><span class="t-what">' + esc(e.titulo) + (e.lugar ? '<small>' + esc(e.lugar) + "</small>" : "") + (pick && e.serie ? colorPicker(e) : "") + "</span></li>";
  }

  /* ---------- Contactos ---------- */
  function filtered() {
    var q = S.q.toLowerCase().trim();
    return S.leads.filter(function (l) {
      if (S.origen === "-" ? String(l.origen || "").trim() : S.origen && l.origen !== S.origen) return false;
      if (S.etapa && l.etapa !== S.etapa) return false;
      if (S.hoy && !overdue(l)) return false;
      if (!q) return true;
      return [l.nombre, l.email, l.telefono, l.proyecto, l.etiquetas, l.pais, l.origen].join(" ").toLowerCase().indexOf(q) > -1;
    }).sort(function (a, b) {
      var x = sortKey(a), y = sortKey(b);
      if (S.orden === "seguimiento" && (!x || !y)) return x ? -1 : y ? 1 : 0; // sin fecha, siempre al final
      return (S.dir === "desc" ? -1 : 1) * x.localeCompare(y, "es");
    });
  }

  // Etiquetas: texto libre separado por comas ("vip, golden visa").
  function tagsOf(l) { return String(l.etiquetas || "").split(",").map(function (t) { return t.trim(); }).filter(Boolean); }
  function allTags() {
    var seen = {};
    S.leads.forEach(function (l) { tagsOf(l).forEach(function (t) { var k = t.toLowerCase(); if (!seen[k]) seen[k] = t; }); });
    return Object.keys(seen).sort(function (a, b) { return a.localeCompare(b, "es"); }).map(function (k) { return seen[k]; });
  }

  function toolbar(withStage) {
    // Todos los orígenes de la lista, más los que haya en contactos antiguos.
    var origins = myOrigins().slice();
    S.leads.forEach(function (l) { if (l.origen && origins.indexOf(l.origen) < 0) origins.push(l.origen); });
    return '<nav class="toolbar"><input class="search" id="q" type="search" placeholder="Buscar nombre, email, teléfono, proyecto…" value="' + esc(S.q) + '" />' +
      '<label class="sort-by"><span>Ordenar por:</span><select id="f-orden">' + Object.keys(ORDENES).map(function (k) {
        return '<option value="' + k + '"' + (k === S.orden ? " selected" : "") + ">" + ORDENES[k] + "</option>";
      }).join("") + '</select></label><button type="button" class="btn ghost icon" id="f-dir" data-act="dir" aria-label="' + (S.dir === "desc" ? "Descendente" : "Ascendente") + '" title="' + (S.dir === "desc" ? "Descendente" : "Ascendente") + '">' + (S.dir === "desc" ? "↓" : "↑") + "</button>" +
      (withStage ? '<select id="f-etapa" aria-label="Etapa"><option value="">Todas las etapas</option>' + Object.keys(S.stages).map(function (k) {
        return '<option value="' + k + '"' + (k === S.etapa ? " selected" : "") + ">" + esc(S.stages[k]) + "</option>";
      }).join("") + "</select>" : "") +
      '<label class="sort-by tag-by"><span>Origen:</span><select id="f-origen"><option value="">Todos (' + S.leads.length + ')</option><option value="-"' + (S.origen === "-" ? " selected" : "") + '>Sin origen (' + S.leads.filter(function (l) { return !String(l.origen || "").trim(); }).length + ')</option>' + origins.map(function (o) {
        var n = S.leads.filter(function (l) { return l.origen === o; }).length;
        return '<option value="' + esc(o) + '"' + (o === S.origen ? " selected" : "") + ">" + esc(oName(o)) + " (" + n + ")</option>";
      }).join("") + "</select></label>" +
      '<button type="button" class="btn ghost sm" data-act="copy-emails">Copiar emails</button>' +
      '<label class="chk"><input type="checkbox" id="f-hoy"' + (S.hoy ? " checked" : "") + " /> Seguimientos pendientes</label></nav>";
  }

  function savedFolds() {
    try { return JSON.parse(localStorage.getItem("crm-plegadas") || "{}") || {}; } catch (e) { return {}; }
  }
  var ORDENES = { actividad: "Última actividad", nombre: "Nombre", alta: "Fecha de alta", seguimiento: "Fecha de seguimiento" };
  function sortKey(l) {
    if (S.orden === "nombre") return (l.nombre || l.email || "").toLowerCase();
    if (S.orden === "alta") return l.creado || "";
    if (S.orden === "seguimiento") return l.seguimiento ? l.seguimiento + " " + (l.hora || "") : "";
    return lastNote(l);
  }
  function savedSort() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem("crm-orden2") || "{}") || {}; } catch (e) {}
    return { por: ["actividad", "nombre", "alta", "seguimiento"].indexOf(o.por) > -1 ? o.por : "actividad", dir: o.dir === "desc" ? "desc" : "asc" };
  }
  function storeSort() {
    try { localStorage.setItem("crm-orden2", JSON.stringify({ por: S.orden, dir: S.dir })); } catch (e) {}
  }
  // Al entrar en el CRM, Contactos se abre siempre en columnas (se puede cambiar a Lista mientras se usa)
  function savedView() { return "columnas"; }
  function viewToggle() {
    return '<div class="view-toggle" role="group" aria-label="Forma de ver">' + [["lista", "Lista"], ["columnas", "Columnas"]].map(function (v) {
      return '<button type="button" data-act="vista" data-v="' + v[0] + '" aria-pressed="' + (S.vista === v[0]) + '">' + v[1] + "</button>";
    }).join("") + "</div>";
  }

  function renderContacts() {
    var cols = S.vista === "columnas";
    if (cols) S.etapa = "";
    $("#main").innerHTML = viewToggle() + toolbar(!cols) + '<div id="results"></div>';
    refreshResults();
  }

  function contactsTable(list) {
    if (!list.length) return '<p class="empty big">' + (S.leads.length ? "No hay contactos con estos filtros." : "Aún no hay contactos. Añade el primero con «+ Nuevo contacto».") + "</p>";
    return '<div class="table-wrap"><table class="contacts"><thead><tr><th>Nombre</th><th>Etapa</th><th>Última actividad</th><th>Teléfono</th><th>Proyecto</th><th>Seguimiento</th><th>Alta</th></tr></thead><tbody>' +
      list.map(function (l) {
        return '<tr data-id="' + esc(l.id) + '" tabindex="0"><td class="c-name"><span class="avatar">' + esc(initials(l)) + "</span><span><b>" + esc(up(l.nombre) || "Sin nombre") + (l.nuevo ? ' <span class="pill new">Nuevo</span>' : "") + "</b><small>" + esc(l.email) + "</small></span></td>" +
          '<td><span class="stage s-' + esc(l.etapa) + '">' + esc(S.stages[l.etapa] || l.etapa) + '</span></td><td data-l="Última actividad"><span class="pill age ' + noteAge(l).cls + '">' + noteAge(l).txt.replace("Nota ", "") + '</span></td><td data-l="Teléfono">' + esc(l.telefono) + '</td><td data-l="Proyecto">' + esc(l.proyecto) + "</td>" +
          '<td data-l="Seguimiento" class="' + (overdue(l) ? "late" : "") + '">' + (l.seguimiento ? followWhen(l) : "—") + '</td><td data-l="Alta">' + fmtDate(l.creado) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  /* ---------- Ventas (pipeline) ---------- */
  function card(l) {
    var tags = [];
    if (l.nuevo) tags.push('<span class="pill new">Nuevo</span>');
    var age = noteAge(l);
    tags.push('<span class="pill age ' + age.cls + '">' + age.txt + "</span>");
    var meta = [];
    if (l.proyecto) meta.push(esc(l.proyecto));
    if (l.presupuesto) meta.push(esc(l.presupuesto));
    var foot = "";
    if (l.seguimiento) foot = '<span class="due' + (overdue(l) ? " late" : "") + '">' + ICON.cal + " " + followWhen(l) + (l.proxima_accion ? " · " + esc(l.proxima_accion) : "") + "</span>";
    else if (l.proxima_accion) foot = '<span class="due">' + esc(l.proxima_accion) + "</span>";
    return '<article class="card" draggable="true" data-id="' + esc(l.id) + '" tabindex="0">' +
      '<div class="card-top"><span class="avatar">' + esc(initials(l)) + '</span><div class="who"><b>' + esc(up(l.nombre) || "Sin nombre") + "</b><small>" + esc(l.email || l.telefono || "") + "</small></div></div>" +
      (num(l.valor) ? '<span class="val">' + money(num(l.valor)) + "</span>" : "") +
      (meta.length ? '<p class="meta">' + meta.join(" · ") + "</p>" : "") +
      '<div class="tags">' + tags.join("") + "</div>" + foot + "</article>";
  }


  function renderBoard() {
    var list = filtered(), keys = Object.keys(S.stages);
    var tpl = function (w) { return keys.map(function (k) { return S.plegadas[k] ? "52px" : w; }).join(" "); };
    $("#results").innerHTML = '<div class="board" style="--cols:' + tpl("minmax(180px, 1fr)") + ";--cols-m:" + tpl("84%") + '">' + keys.map(function (k) {
      var items = list.filter(function (l) { return l.etapa === k; });
      var sum = items.reduce(function (s, l) { return s + num(l.valor); }, 0);
      var fold = '<button type="button" class="fold" data-act="fold" data-stage="' + k + '" aria-expanded="' + !S.plegadas[k] + '" aria-label="' + (S.plegadas[k] ? "Desplegar " : "Ocultar ") + esc(S.stages[k]) + '">' +
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>';
      if (S.plegadas[k]) return '<section class="col folded" data-stage="' + k + '">' + fold + '<span class="count">' + items.length + '</span><h2><i class="dot s-' + k + '"></i>' + esc(S.stages[k]) + "</h2></section>";
      return '<section class="col" data-stage="' + k + '"><header><div><h2>' + fold + '<i class="dot s-' + k + '"></i>' + esc(S.stages[k]) + "</h2><small>" + STAGE_HINT[k] + "</small></div>" +
        '<span class="count">' + items.length + "</span></header>" + (sum ? '<p class="sum">' + money(sum) + "</p>" : "") +
        '<div class="cards">' + (items.map(card).join("") || '<p class="empty">Arrastra aquí</p>') + "</div></section>";
    }).join("") + "</div>";
  }

  /* ---------- Ventas (operaciones de compra) ---------- */
  var HITO_HINT = {
    inicio: "Ha puesto EOI o reserva",
    booking: "Booking form firmado",
    spa: "Sale & Purchase Agreement",
    oqood: "Registro en la DLD",
    factura: "Factura de comisión enviada",
    cobrada: "La agencia ha cobrado",
    pagado: "Me han pagado"
  };
  function saleById(id) { return S.ventas.filter(function (v) { return v.id === id; })[0]; }
  function saleStep(v) {
    var last = -1;
    Object.keys(S.hitos).forEach(function (k, i) { if (v.hitos && v.hitos[k]) last = i; });
    return last;
  }
  function hitoLabel(k, v) {
    if (k !== "inicio") return S.hitos[k];
    return v ? (v.inicio === "reserva" ? "Reserva" : "EOI") : S.hitos[k];
  }
  function saleWho(v) {
    var l = v.lead && leadById(v.lead);
    return l ? (up(l.nombre) || l.email || "Sin nombre") : "";
  }
  function saleTitle(v) { return saleWho(v) || v.proyecto || "Venta sin nombre"; }
  function filteredSales() {
    var q = S.q.toLowerCase().trim();
    return S.ventas.filter(function (v) {
      return !q || [saleTitle(v), v.proyecto, v.unidad, v.promotor].join(" ").toLowerCase().indexOf(q) > -1;
    }).sort(function (a, b) { return (b.actualizado || "").localeCompare(a.actualizado || ""); });
  }

  function saleStatsHtml() {
    var V = S.ventas, y = String(new Date().getFullYear());
    var open = V.filter(function (v) { return !(v.hitos || {}).pagado; });
    var porCobrar = V.filter(function (v) { return !(v.hitos || {}).cobrada; }).reduce(function (s, v) { return s + num(v.comision); }, 0);
    var pagado = V.filter(function (v) { return ((v.hitos || {}).pagado || "").slice(0, 4) === y; }).reduce(function (s, v) { return s + num(v.comision); }, 0);
    return '<section class="stats">' + [
      ["Ventas en curso", open.length, ""],
      ["Volumen en curso", aed(open.reduce(function (s, v) { return s + num(v.precio); }, 0)), "Suma de precios"],
      ["Comisión por cobrar", aed(porCobrar), "Aún no recibida"],
      ["Pagado en " + y, aed(pagado), "Comisiones que ya cobraste"]
    ].map(function (s) {
      return '<div class="stat"><span>' + s[0] + "</span><b>" + esc(s[1]) + "</b>" + (s[2] ? "<small>" + esc(s[2]) + "</small>" : "") + "</div>";
    }).join("") + "</section>";
  }

  function stepsHtml(v) {
    var n = saleStep(v), keys = Object.keys(S.hitos);
    return '<div class="steps" title="' + (n + 1) + " de " + keys.length + '">' + keys.map(function (k, i) { return '<i class="' + (i <= n ? "on" : "") + '"></i>'; }).join("") + "</div>";
  }
  function nextStep(v) {
    var keys = Object.keys(S.hitos), n = saleStep(v);
    return n >= keys.length - 1 ? "Completada" : "Siguiente: " + hitoLabel(keys[n + 1], n + 1 === 0 ? null : v).replace("EOI / Reserva", "EOI o reserva");
  }

  function saleCard(v) {
    var where = [saleWho(v) ? v.proyecto : "", v.unidad ? "Unidad " + v.unidad : ""].filter(Boolean).join(" · ") || (saleWho(v) ? "Sin proyecto" : "Sin cliente asignado");
    var done = saleStep(v) >= Object.keys(S.hitos).length - 1;
    return '<article class="card sale" draggable="true" data-sale="' + esc(v.id) + '" tabindex="0">' +
      '<div class="card-top"><span class="avatar">' + esc(initials(leadById(v.lead) || { nombre: v.proyecto })) + '</span><div class="who"><b>' + esc(saleTitle(v)) + "</b><small>" + esc(where) + "</small></div></div>" +
      (num(v.precio) ? '<span class="val">' + aed(num(v.precio)) + "</span>" : "") +
      stepsHtml(v) +
      '<span class="due' + (done ? " ok" : "") + '">' + esc(nextStep(v)) + (num(v.comision) ? " · comisión " + aed(num(v.comision)) : "") + "</span></article>";
  }

  /* Gráfica: ventas cerradas por mes (cuenta el mes en que se firmó el booking form) */
  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var MESES_L = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  var SC_METRICS = { n: "Nº de ventas", vol: "Volumen (AED)", com: "Comisión (AED)" };
  function shortAed(n) {
    if (n >= 1e6) return (Math.round(n / 1e5) / 10).toLocaleString("es-ES") + " M";
    if (n >= 1e3) return Math.round(n / 1e3).toLocaleString("es-ES") + " K";
    return Math.round(n).toLocaleString("es-ES");
  }
  function salesChartHtml() {
    var thisYear = new Date().getFullYear();
    var closed = S.ventas.filter(function (v) { return /^\d{4}-\d{2}/.test((v.hitos || {}).booking || ""); });
    var years = [thisYear];
    closed.forEach(function (v) { var y = +v.hitos.booking.slice(0, 4); if (years.indexOf(y) < 0) years.push(y); });
    years.sort(function (a, b) { return b - a; });
    var year = S.scYear && years.indexOf(S.scYear) > -1 ? S.scYear : thisYear, m = S.scMetric || "vol";
    var months = MESES.map(function () { return { n: 0, vol: 0, com: 0 }; });
    closed.forEach(function (v) {
      if (+v.hitos.booking.slice(0, 4) !== year) return;
      var b = months[+v.hitos.booking.slice(5, 7) - 1];
      if (!b) return;
      b.n++; b.vol += num(v.precio); b.com += num(v.comision);
    });
    var tot = months.reduce(function (t, x) { return { n: t.n + x.n, vol: t.vol + x.vol, com: t.com + x.com }; }, { n: 0, vol: 0, com: 0 });
    // Escala del eje: 4 tramos "redondos"
    var max = Math.max.apply(null, months.map(function (x) { return x[m]; }));
    var raw = (max || 1) / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    var step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
    if (m === "n") step = Math.max(1, Math.ceil(step));
    var top = Math.max(step, Math.ceil(max / step) * step), ticks = [];
    if (m === "vol" && top <= 1e7) { top = 1e7; step = 2e6; } // volumen: eje fijo de 0 a 10 M (solo crece si un mes lo supera)
    for (var t = 0; t <= top + 1e-9; t += step) ticks.push(t);
    var fmtTick = function (v) { return m === "n" ? String(v) : shortAed(v); };
    var nowM = year === thisYear ? new Date().getMonth() : 11;
    var X = function (k) { return 3 + k * (94 / 11); };          // % horizontal
    var Y = function (v) { return v / top * 100; };              // % desde abajo
    var pts = months.slice(0, nowM + 1).map(function (x, k) { return [X(k), Y(x[m])]; });
    var grid = ticks.map(function (v) { return '<span class="sc-grid" style="bottom:' + Y(v) + '%"><em>' + esc(fmtTick(v)) + "</em></span>"; }).join("");
    var line = '<svg class="sc-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="' +
      pts.map(function (p) { return p[0].toFixed(2) + "," + (100 - p[1]).toFixed(2); }).join(" ") + '" /></svg>';
    var dots = pts.map(function (p) { return '<i class="sc-dot" style="left:' + p[0] + "%;bottom:" + p[1] + '%"></i>'; }).join("");
    var hits = months.map(function (x, k) {
      var tip = MESES_L[k] + " " + year + ": " + x.n + (x.n === 1 ? " venta" : " ventas") + (x.n ? " · " + aed(x.vol) + " · comisión " + aed(x.com) : "");
      return '<div class="sc-hit' + (k > nowM ? " future" : "") + (k < 2 ? " edge-l" : k > 9 ? " edge-r" : "") + '" style="left:' + (X(k) - 94 / 22) + "%;width:" + (94 / 11) + '%" tabindex="0" aria-label="' + esc(tip) + '">' +
        '<span class="sc-cross"></span><span class="sc-tip" aria-hidden="true">' + esc(tip) + "</span></div>";
    }).join("");
    var xlab = MESES.map(function (mm, k) { return '<span class="sc-x' + (k > nowM ? " future" : "") + '" style="left:' + X(k) + '%"><span class="sc-full">' + mm + '</span><span class="sc-ini" aria-hidden="true">' + mm.charAt(0).toUpperCase() + "</span></span>"; }).join("");
    var chart = '<div class="sc-chart" role="img" aria-label="' + esc(SC_METRICS[m] + " por mes en " + year) + '"><div class="sc-plot">' + grid + line + dots + hits + "</div>" +
      '<div class="sc-xaxis">' + xlab + "</div></div>";
    return '<section class="panel sales-chart" aria-labelledby="sc-title">' +
      '<header class="sc-head"><div><h3 id="sc-title">Ventas cerradas en ' + year + "</h3>" +
      '<p class="muted small">Cada venta cuenta en el mes en que se firmó el booking form.</p></div>' +
      '<div class="sc-ctrl"><div class="view-toggle" role="group" aria-label="Qué medir">' + Object.keys(SC_METRICS).map(function (k) {
        return '<button type="button" data-act="sc-metric" data-m="' + k + '" aria-pressed="' + (k === m) + '">' + SC_METRICS[k] + "</button>";
      }).join("") + "</div>" +
      (years.length > 1 ? '<select id="sc-year" aria-label="Año">' + years.map(function (y) { return "<option" + (y === year ? " selected" : "") + ">" + y + "</option>"; }).join("") + "</select>" : "") + "</div></header>" +
      '<div class="sc-totals"><div><span>Ventas cerradas</span><b>' + tot.n + "</b></div><div><span>Volumen</span><b>" + aed(tot.vol) + "</b></div><div><span>Comisión</span><b>" + aed(tot.com) + "</b></div></div>" +
      (tot.n ? chart +
        '<details class="sc-table"><summary>Ver tabla</summary><table><thead><tr><th>Mes</th><th>Ventas</th><th>Volumen</th><th>Comisión</th></tr></thead><tbody>' +
        months.map(function (x, i) { return "<tr><td>" + MESES_L[i] + "</td><td>" + x.n + "</td><td>" + (x.n ? aed(x.vol) : "—") + "</td><td>" + (x.n ? aed(x.com) : "—") + "</td></tr>"; }).join("") +
        "</tbody></table></details>"
        : '<p class="empty">Aún no hay ventas con el booking form firmado en ' + year + ". Al marcar «Booking form» en una venta, aparecerá aquí en su mes.</p>") +
      "</section>";
  }

  function renderSales() {
    $("#main").innerHTML = saleStatsHtml() + salesChartHtml() +
      '<nav class="toolbar"><input class="search" id="q" type="search" placeholder="Buscar cliente, proyecto, unidad, promotor…" value="' + esc(S.q) + '" />' +
      '<button type="button" class="btn primary" data-act="sale-new">+ Nueva venta</button></nav><div id="results"></div>';
    renderSaleBoard();
  }

  function renderSaleBoard() {
    var list = filteredSales(), keys = Object.keys(S.hitos);
    if (!S.ventas.length) {
      $("#results").innerHTML = '<p class="empty big">Aún no hay ventas. Cuando un cliente vaya a comprar, pulsa «+ Nueva venta» (o hazlo desde su ficha) y apunta proyecto y unidad.</p>';
      return;
    }
    var fk = function (k) { return "v-" + k; };
    var tpl = function (w) { return keys.map(function (k) { return S.plegadas[fk(k)] ? "52px" : w; }).join(" "); };
    $("#results").innerHTML = '<div class="board sales" style="--cols:' + tpl("minmax(195px, 1fr)") + ";--cols-m:" + tpl("84%") + '">' + keys.map(function (k, i) {
      var items = list.filter(function (v) { return Math.max(0, saleStep(v)) === i; });
      var shut = S.plegadas[fk(k)];
      var fold = '<button type="button" class="fold" data-act="fold" data-stage="' + fk(k) + '" aria-expanded="' + !shut + '" aria-label="' + (shut ? "Desplegar " : "Ocultar ") + esc(S.hitos[k]) + '">' +
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>';
      if (shut) return '<section class="col folded" data-hito="' + k + '">' + fold + '<span class="count">' + items.length + '</span><h2><i class="dot h-' + i + '"></i>' + esc(S.hitos[k]) + "</h2></section>";
      return '<section class="col" data-hito="' + k + '"><header><div><h2>' + fold + '<i class="dot h-' + i + '"></i>' + esc(S.hitos[k]) + "</h2><small>" + HITO_HINT[k] + "</small></div>" +
        '<span class="count">' + items.length + "</span></header>" +
        '<div class="cards">' + (items.map(saleCard).join("") || '<p class="empty">Arrastra aquí</p>') + "</div></section>";
    }).join("") + "</div>";
  }

  function openSale(id, leadId) {
    var v = id ? saleById(id) : null;
    if (id && !v) return;
    v = v || { id: "", lead: leadId || "", inicio: "eoi", hitos: {} };
    S.open = "_v" + (v.id || "new");
    S.dirty = false;
    var people = S.leads.slice().sort(function (a, b) { return up(a.nombre || a.email).localeCompare(up(b.nombre || b.email), "es"); });
    var hitos = Object.keys(S.hitos).map(function (k) {
      var d = (v.hitos || {})[k] || "";
      var label = k === "inicio"
        ? '<span class="pick" role="radiogroup" aria-label="Tipo"><label><input type="radio" name="inicio" value="eoi"' + (v.inicio !== "reserva" ? " checked" : "") + " /> EOI</label><label><input type=\"radio\" name=\"inicio\" value=\"reserva\"" + (v.inicio === "reserva" ? " checked" : "") + " /> Reserva</label></span>"
        : "<span>" + esc(S.hitos[k]) + "</span>";
      return '<li class="hito' + (d ? " done" : "") + '"><input type="checkbox" class="h-chk" data-hito="' + k + '" aria-label="' + esc(S.hitos[k]) + '"' + (d ? " checked" : "") + " />" + label +
        '<input type="date" class="h-date" name="h-' + k + '" value="' + esc(d) + '" aria-label="Fecha ' + esc(S.hitos[k]) + '" /></li>';
    }).join("");
    $(".drawer-panel").innerHTML =
      '<form id="sale-form" autocomplete="off">' +
      '<header class="d-head"><div><h2 id="d-title">' + (v.id ? esc(saleTitle(v)) : "Nueva venta") + "</h2>" +
      (v.id ? '<p class="muted small">' + esc([v.proyecto, v.unidad ? "Unidad " + v.unidad : ""].filter(Boolean).join(" · ")) + " · creada " + fmtDate(v.creado) + "</p>" : "") + "</div>" +
      '<button type="button" class="btn icon" data-close aria-label="Cerrar">✕</button></header>' +
      '<div class="grid">' +
      '<label class="f full"><span>Cliente (opcional)</span><select name="lead"><option value="">Sin asignar</option>' + people.map(function (l) {
        return '<option value="' + esc(l.id) + '"' + (l.id === v.lead ? " selected" : "") + ">" + esc(up(l.nombre) || l.email) + "</option>";
      }).join("") + "</select></label>" +
      field("proyecto", "Proyecto", v.proyecto) + field("unidad", "Unidad", v.unidad) +
      field("promotor", "Promotor", v.promotor) + field("precio", "Precio (AED)", v.precio) +
      field("comision", "Mi comisión (AED)", v.comision) +
      "</div>" +
      '<h3>Progreso</h3><ol class="hitos">' + hitos + "</ol>" +
      '<label class="f full"><span>Notas de la venta</span><textarea name="notas" rows="3" placeholder="Plan de pagos, contacto en el promotor, número de factura…">' + esc(v.notas || "") + "</textarea></label>" +
      '<div class="d-actions"><button class="btn primary" type="submit">' + (v.id ? "Guardar" : "Crear venta") + "</button>" +
      (v.lead ? '<button class="btn ghost" type="button" data-act="sale-lead">Ver ficha del cliente</button>' : "") +
      (v.id ? '<button class="btn danger" type="button" data-act="sale-del">Eliminar</button>' : "") + "</div>" +
      "</form>";
    showDrawer();
  }

  function submitSale(form) {
    var data = { hitos: {} };
    $$("input[name], select[name], textarea[name]", form).forEach(function (f) {
      if (f.type === "radio") { if (f.checked) data[f.name] = f.value; return; }
      if (f.name.indexOf("h-") === 0) { if (f.value) data.hitos[f.name.slice(2)] = f.value; return; }
      data[f.name] = f.value.trim();
    });
    if (!data.lead && !data.proyecto) { toast("Pon al menos el proyecto o el cliente", true); return; }
    var btn = $("button[type=submit]", form);
    btn.disabled = true;
    var id = S.open && S.open !== "_vnew" ? S.open.slice(2) : "";
    saveSale(id, data).then(function (v) {
      S.dirty = false;
      toast(id ? "Venta guardada" : "Venta creada");
      openSale(v.id);
    }).catch(function (e) { toast(e.message, true); btn.disabled = false; });
  }

  // Guarda la venta y, si hace falta, avanza al cliente: con venta → Oportunidad; con SPA firmado → Cliente.
  function saveSale(id, data) {
    return api("sale_save", { id: id, data: data }).then(function (j) {
      var v = j.venta, i = S.ventas.findIndex(function (x) { return x.id === v.id; });
      if (i > -1) S.ventas[i] = v; else S.ventas.push(v);
      var l = leadById(v.lead), want = (v.hitos || {}).spa ? "customer" : "opportunity";
      if (l && l.etapa !== want && !(want === "opportunity" && l.etapa === "customer")) saveLead(l.id, { etapa: want }, true).catch(function () {});
      if (S.page === "ventas") renderSaleBoard();
      return v;
    });
  }

  function leadSalesHtml(id) {
    var mine = S.ventas.filter(function (v) { return v.lead === id; });
    return '<div class="lead-docs"><header class="panel-h"><h3>Ventas</h3><button type="button" class="btn ghost sm" data-act="sale-new" data-lead="' + esc(id) + '">+ Nueva venta</button></header><ul class="doc-list">' +
      (mine.length ? mine.map(function (v) {
        return '<li class="doc sale-row" data-sale="' + esc(v.id) + '" tabindex="0"><span class="doc-main"><b>' + esc([v.proyecto || "Sin proyecto", v.unidad ? "Unidad " + v.unidad : ""].filter(Boolean).join(" · ")) + "</b><small>" + esc(nextStep(v)) + "</small></span>" + stepsHtml(v) + "</li>";
      }).join("") : '<li class="muted small">Sin ventas. Cuando vaya a comprar, crea aquí la venta.</li>') + "</ul></div>";
  }

  function refreshResults() {
    if (S.page === "contactos" && S.vista !== "columnas") $("#results").innerHTML = contactsTable(filtered());
    else if (S.page === "contactos") renderBoard();
    else if (S.page === "ventas") renderSaleBoard();
  }

  /* ---------- Correo ---------- */
  function fillVars(txt, l) {
    l = l || {};
    var first = (l.nombre || "").split(/\s+/)[0];
    return String(txt || "").replace(/\{nombre\}/g, first || "").replace(/\{proyecto\}/g, l.proyecto || "el proyecto").replace(/\{nombre_completo\}/g, l.nombre || "").replace(/\{agencia\}/g, function () { return l.agencia || "la agencia"; });
  }
  // Las agencias de Referidores también son destinatarios: se buscan por su email.
  function refByEmail(em) { return em ? (S.refs || []).filter(function (r) { return (r.email || "").toLowerCase() === em; })[0] : undefined; }
  // Datos con los que se rellenan las etiquetas: los del contacto y, si es una agencia, su nombre y su persona de contacto.
  function mailVars(tg) {
    if (!tg.ref) return tg.lead || {};
    return { nombre: tg.lead ? tg.lead.nombre : tg.ref.contacto, proyecto: tg.lead ? tg.lead.proyecto : "", agencia: tg.ref.agencia };
  }
  function mailTarget() {
    var v = (S.mail.forEmail || (S.mail.lista.length && !S.mail.to.trim() ? S.mail.lista[0] : S.mail.to)).trim().toLowerCase();
    var m = v.match(/<([^>]+)>/);
    var email = (m ? m[1] : v).trim();
    return { email: email, lead: S.leads.filter(function (l) { return l.email && l.email === email; })[0], ref: refByEmail(email) };
  }

  // Agencias con email que no están ya en Contactos (una por email), por orden alfabético
  function mailRefs() {
    var seen = {};
    S.leads.forEach(function (l) { if (l.email) seen[l.email.toLowerCase()] = 1; });
    return (S.refs || []).filter(function (r) {
      var em = (r.email || "").toLowerCase();
      if (!em || seen[em]) return false;
      return (seen[em] = 1);
    }).sort(function (a, b) { return up(a.agencia).localeCompare(up(b.agencia), "es"); });
  }

  function renderMail() {
    if (!S.tpls) {
      $("#main").innerHTML = '<p class="muted">Cargando plantillas…</p>';
      Promise.all([api("templates"), S.refs ? null : loadRefs().catch(function () { toast("No se pudieron cargar las agencias de Colaboradores", true); })]).then(function (res) { S.tpls = res[0].plantillas; if (S.page === "correo") renderMail(); }).catch(function (e) { toast(e.message, true); });
      return;
    }
    var subs = S.leads.filter(function (l) { return l.boletin && l.email; });
    $("#main").innerHTML =
      '<div class="mail-grid">' +
      '<section class="panel"><header class="panel-h"><h3>Plantillas</h3><button class="btn ghost sm" data-act="tpl-new">+ Nueva</button></header><ul class="tpl-list">' +
      S.tpls.map(function (t) {
        return '<li><button class="tpl' + (S.mail.tpl === t.id ? " is-on" : "") + '" data-tpl="' + esc(t.id) + '"><b>' + esc(t.nombre) + "</b><small>" + esc(t.asunto) + "</small></button>" +
          '<button class="btn icon sm" data-act="tpl-edit" data-id="' + esc(t.id) + '" aria-label="Editar plantilla">✎</button></li>';
      }).join("") + '</ul><p class="muted small">Usa <code>{nombre}</code> y <code>{proyecto}</code>: se rellenan con los datos del contacto. Con <code>{agencia}</code> sale el nombre de la agencia de Colaboradores.</p></section>' +
      '<section class="panel compose"><header class="panel-h"><h3>Redactar</h3></header>' +
      '<form id="mail-form" autocomplete="off">' +
      '<label class="f"><span>Para</span><span class="m-to-row"><input id="m-to" list="dl-contacts" placeholder="Escribe un nombre o email" value="' + esc(S.mail.to) + '"' + (S.mail.boletin ? " disabled" : "") + ' /><button class="btn ghost sm" type="button" data-act="to-add"' + (S.mail.boletin ? " disabled" : "") + '>+ Añadir a la lista</button><button class="btn ghost sm" type="button" data-act="to-pick"' + (S.mail.boletin ? " disabled" : "") + ">Elegir varios…</button></span></label>" +
      '<datalist id="dl-contacts">' + S.leads.filter(function (l) { return l.email; }).map(function (l) { return "<option value=\"" + esc((l.nombre ? l.nombre + " " : "") + "<" + l.email + ">") + "\"></option>"; }).join("") +
      mailRefs().map(function (r) { return "<option value=\"" + esc(r.agencia + " <" + r.email + ">") + "\"></option>"; }).join("") + "</datalist>" +
      '<label class="chk"><input type="checkbox" id="m-bol"' + (S.mail.boletin ? " checked" : "") + " /> Enviar a todos los suscritos al boletín (" + subs.length + ") en copia oculta</label>" +
      '<label class="f"><span>Asunto</span><input id="m-asunto" value="' + esc(S.mail.asunto) + '" /></label>' +
      '<label class="f"><span>Mensaje</span><textarea id="m-cuerpo" rows="12">' + esc(S.mail.cuerpo) + "</textarea></label>" +
      '<div class="m-opts"><label class="chk"><input type="checkbox" id="m-simple"' + (S.mail.simple ? " checked" : "") + " /> Correo sencillo, sin diseño (llega mejor, no parece publicidad)</label>" +
      '<label class="chk"' + (S.mail.simple ? " hidden" : "") + '><input type="checkbox" id="m-img"' + (S.mail.imagen ? " checked" : "") + " /> Foto de Dubái</label>" +
      '<label class="chk"' + (S.mail.simple ? " hidden" : "") + '><input type="checkbox" id="m-wa"' + (S.mail.boton ? " checked" : "") + " /> Botón «Escríbeme por WhatsApp»</label></div>" +
      (S.mail.lista.length && !S.mail.boletin ? batchHtml() : "") +
      (S.smtp && !S.mail.boletin && !S.mail.lista.length ? '<div class="m-send"><button class="btn primary" type="button" data-act="mail-send">Enviar ahora</button><span class="muted small">Se envía con diseño desde ' + esc(S.smtp) + "</span></div>" : "") +
      (!S.smtp && !S.usuario ? '<p class="muted small">¿Quieres enviar con un solo botón? <button class="link-btn" type="button" data-act="settings">Conecta tu correo en Ajustes</button>.</p>' : "") +
      '<div class="m-steps"' + (S.mail.lista.length && !S.mail.boletin ? " hidden" : "") + '><b>' + (S.smtp ? "O copia y pega" : "Enviar con diseño") + ':</b> 1) <button class="btn primary sm" type="button" data-act="mail-design">' + (S.mail.simple ? "Copiar correo" : "Copiar correo con diseño") + '</button> 2) <button class="btn ghost sm" type="button" data-act="mail-gmail-blank">Abrir Gmail</button> 3) pega en el mensaje con <kbd>Cmd</kbd>+<kbd>V</kbd> (o Ctrl+V).</div>' +
      '<div class="d-actions"' + (S.mail.lista.length && !S.mail.boletin ? " hidden" : "") + '><button class="btn ghost sm" type="button" data-act="mail-gmail">Gmail solo texto</button><button class="btn ghost sm" type="button" data-act="mail-app">Mi app de correo (texto)</button><button class="btn ghost sm" type="button" data-act="mail-copy">Copiar texto</button></div>' +
      '<p class="muted small">Si el destinatario es un contacto o una agencia de Colaboradores, el envío queda anotado en su ficha.</p>' +
      "</form>" +
      '<header class="panel-h m-prev-h"><h3>Vista previa</h3><small class="muted" id="m-who">Así lo recibe ' + esc(mailWho()) + '</small></header><div class="m-preview" id="m-preview">' + designHtml(true) + "</div>" +
      "</section></div>";
  }

  function mailWho() {
    var tg = mailTarget();
    return (tg.lead && tg.lead.nombre) || (tg.ref && tg.ref.agencia) || (tg.lead && tg.lead.email) || "tu contacto";
  }

  /* Envío uno a uno: una lista de destinatarios, cada uno con su correo personalizado. */
  function batchHtml() {
    var n = S.mail.lista.length, done = S.mail.lista.filter(function (e) { return S.mail.hechos[e]; }).length;
    return '<div class="m-batch"><header><b>Envío uno a uno · ' + done + " de " + n + ' enviados</b><span class="quick">' +
      (S.smtp ? '<button class="btn primary sm" type="button" data-act="batch-all">Enviar a todos (' + n + ")</button>" : "") +
      '<button class="btn ghost sm" type="button" data-act="batch-clear">Vaciar lista</button></span></header>' +
      '<p class="muted small">' + (S.smtp ? "Cada contacto recibe su propio correo, con su nombre, desde " + esc(S.smtp) + ". También puedes enviarlos de uno en uno." : "Para cada contacto: <b>1 · Copiar</b> → <b>2 · Gmail</b> → pega con Cmd+V → Enviar. Cada uno recibe su correo con su nombre.") + "</p><ol>" +
      S.mail.lista.map(function (em) {
        var l = S.leads.filter(function (x) { return x.email === em; })[0], rf = refByEmail(em);
        return '<li data-email="' + esc(em) + '" class="' + (S.mail.hechos[em] ? "done" : "") + '"><span class="who"><b>' + esc((l && up(l.nombre)) || (rf && rf.agencia) || em) + "</b><small>" + esc(em) + "</small></span>" +
          (S.smtp ? '<button class="btn primary sm" type="button" data-act="batch-send">Enviar</button>'
            : '<button class="btn primary sm" type="button" data-act="batch-copy">1 · Copiar</button><button class="btn ghost sm" type="button" data-act="batch-gmail">2 · Gmail</button>') +
          '<span class="ok">' + (S.mail.hechos[em] === "sent" ? "✓ Enviado" : S.mail.hechos[em] ? "✓ Abierto" : "") + '</span><button class="btn icon sm" type="button" data-act="batch-remove" aria-label="Quitar">✕</button></li>';
      }).join("") + "</ol></div>";
  }
  function addRecipients(list) {
    var added = 0;
    list.forEach(function (em) {
      em = String(em || "").trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) && S.mail.lista.indexOf(em) < 0) { S.mail.lista.push(em); added++; }
    });
    return added;
  }
  function withRecipient(em, fn) { S.mail.forEmail = em; try { return fn(); } finally { S.mail.forEmail = ""; } }

  function openPicker() {
    S.open = "__pick";
    S.dirty = false;
    var origins = myOrigins().slice();
    S.leads.forEach(function (l) { if (l.origen && origins.indexOf(l.origen) < 0) origins.push(l.origen); });
    var people = S.leads.filter(function (l) { return l.email; }).sort(function (a, b) { return up(a.nombre || a.email).localeCompare(up(b.nombre || b.email), "es"); });
    $(".drawer-panel").innerHTML = '<form id="pick-form"><header class="d-head"><h2 id="d-title">Elegir destinatarios</h2><button type="button" class="btn icon" data-close aria-label="Cerrar">✕</button></header>' +
      '<div class="toolbar"><input class="search" id="pick-q" type="search" placeholder="Buscar…" /><select id="pick-etapa" aria-label="Etapa"><option value="">Todas las etapas</option>' +
      Object.keys(S.stages).map(function (k) { return '<option value="' + k + '">' + esc(S.stages[k]) + "</option>"; }).join("") + "</select>" +
      '<select id="pick-origen" aria-label="Origen"><option value="">Todos los orígenes</option><option value="-">Sin origen</option><option value="@ref">Agencias (Colaboradores)</option>' + origins.map(function (o) { return '<option value="' + esc(o) + '">' + esc(oName(o)) + "</option>"; }).join("") + "</select></div>" +
      '<label class="chk"><input type="checkbox" id="pick-all" /> Marcar todos los visibles</label>' +
      '<ul class="pick-list">' + people.map(function (l) {
        return '<li data-etapa="' + esc(l.etapa) + '" data-origen="' + esc(l.origen || "") + '" data-q="' + esc((l.nombre + " " + l.email + " " + l.etiquetas + " " + l.origen).toLowerCase()) + '"><label class="chk"><input type="checkbox" value="' + esc(l.email) + '"' + (S.mail.lista.indexOf(l.email) > -1 ? " checked" : "") + " /> <span><b>" + esc(up(l.nombre) || l.email) + "</b><small>" + esc(l.email) + " · " + esc(S.stages[l.etapa] || "") + (l.origen ? " · " + esc(l.origen) : "") + "</small></span></label></li>";
      }).join("") + mailRefs().map(function (r) {
        var em = r.email.toLowerCase();
        return '<li data-etapa="@ref" data-origen="@ref" data-q="' + esc([r.agencia, r.contacto, em, r.ciudad, r.pais, "referidores colaboradores"].join(" ").toLowerCase()) + '"><label class="chk"><input type="checkbox" value="' + esc(em) + '"' + (S.mail.lista.indexOf(em) > -1 ? " checked" : "") + " /> <span><b>" + esc(r.agencia) + "</b><small>" + esc(em) + " · Agencia · " + esc(REF_STAGES[r.etapa || "frio"] || "") + (r.ciudad ? " · " + esc(r.ciudad) : "") + "</small></span></label></li>";
      }).join("") + "</ul>" +
      '<div class="d-actions"><button class="btn primary" type="submit">Usar los marcados</button></div></form>';
    showDrawer();
  }
  function filterPicker() {
    var q = ($("#pick-q").value || "").toLowerCase().trim(), et = $("#pick-etapa").value, og = $("#pick-origen").value;
    $$(".pick-list li").forEach(function (li) {
      li.hidden = (q && li.getAttribute("data-q").indexOf(q) < 0) || (et && li.getAttribute("data-etapa") !== et) || (og === "-" ? !!li.getAttribute("data-origen").trim() : og && li.getAttribute("data-origen") !== og);
    });
  }

  function composeUrl(kind) {
    var tg = mailTarget();
    var parts = mailParts(), subj = parts.subj, body = parts.body; // sin las marcas ** y [foto], que en texto plano no se ven bien
    var bcc = S.mail.boletin ? S.leads.filter(function (l) { return l.boletin && l.email; }).map(function (l) { return l.email; }).join(",") : "";
    if (kind === "gmail-blank") {
      return "https://mail.google.com/mail/?view=cm&fs=1" + (S.mail.boletin ? "&bcc=" + encodeURIComponent(bcc) : "&to=" + encodeURIComponent(tg.email)) + "&su=" + encodeURIComponent(subj);
    }
    if (kind === "gmail") {
      return "https://mail.google.com/mail/?view=cm&fs=1" + (S.mail.boletin ? "&bcc=" + encodeURIComponent(bcc) : "&to=" + encodeURIComponent(tg.email)) +
        "&su=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(body);
    }
    if (kind === "app") return "mailto:" + (S.mail.boletin ? "?bcc=" + encodeURIComponent(bcc) + "&" : encodeURIComponent(tg.email) + "?") + "subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(body);
    return subj + "\n\n" + body;
  }

  // Correo con diseño (tablas y estilos en línea, como lo necesitan Gmail y Mail).
  function linkify(t) {
    return t.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)»])/g, '<a href="$1" style="color:#b35f00;">$1</a>').replace(/\*\*(.+?)\*\*/g, "<b>$1</b>"); // **texto** = negrita
  }
  // Correo sencillo: como uno escrito a mano en Gmail (sin colores, tablas, foto ni botón). Llega mejor a la bandeja de entrada.
  function simpleHtml() {
    var e = function (x) { return esc(x); };
    return '<div dir="ltr">' + mailParts().raw.replace(/\r/g, "").replace(/^\s*\[foto\]\s*$/gim, "").split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(Boolean).map(function (p) {
      return "<div>" + linkify(e(p)).replace(/\n/g, "<br>") + "</div><div><br></div>";
    }).join("").replace(/<div><br><\/div>$/, "") + "</div>";
  }
  function mailParts() {
    var tg = mailTarget(), vars = S.mail.boletin ? {} : mailVars(tg);
    var subj = fillVars(S.mail.asunto, vars), body = fillVars(S.mail.cuerpo, vars);
    if (!vars.nombre) body = body.replace(/^Hola ([,:])/m, "Hola$1");
    // body: texto sin las marcas (**negrita** y la línea [foto], que dice dónde va la imagen)
    return { subj: subj, body: body.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^\s*\[foto\]\s*\n?/gim, ""), raw: body };
  }
  function designHtml(preview) {
    if (S.mail.simple) return simpleHtml();
    var f = "font-family:Helvetica,Arial,sans-serif;";
    var img = S.mail.imagen ? (preview && window.CRM_PREVIEW_IMG ? window.CRM_PREVIEW_IMG : (/^https?:/.test(S.mail.imagen) ? S.mail.imagen : location.origin + S.mail.imagen)) : "";
    var paras = mailParts().raw.replace(/\r/g, "").split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(Boolean);
    var foot = "", out = [], waDone = false, imgDone = !img, fotoAt = paras.indexOf("[foto]") > -1;
    var btn = '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;"><tr><td style="border-radius:999px;background:#25d366;">' +
      '<a href="' + WA_LINK + '" style="display:inline-block;padding:13px 26px;' + f + 'font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">Escríbeme por WhatsApp</a></td></tr></table>';
    var sign = /^(un abrazo|un saludo|saludos|gracias|atentamente)/i;
    paras.forEach(function (p, i) {
      if (/^si no quieres recibir/i.test(p)) { foot = p; return; }
      if (p === "[foto]") {
        if (img && !imgDone) out.push('<img src="' + esc(img) + '" width="504" alt="Dubái" style="display:block;width:100%;max-width:504px;height:auto;border-radius:10px;border:0;margin:6px 0 22px;" />');
        imgDone = true; return;
      }
      if (S.mail.boton && !waDone && sign.test(p)) { out.push(btn); waDone = true; }
      var lines = p.split("\n");
      var bullets = lines.filter(function (l) { return /^\s*[·\-•]\s+/.test(l); });
      var html;
      if (bullets.length && bullets.length >= lines.length - 1) {
        var head = /^\s*[·\-•]\s+/.test(lines[0]) ? "" : lines[0];
        html = (head ? '<p style="margin:0 0 10px;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#b35f00;font-weight:bold;">' + esc(head.replace(/:$/, "")) + "</p>" : "") +
          '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.5;color:#0b1424;margin:0 0 16px;">' +
          bullets.map(function (l) {
            return '<tr><td width="22" valign="top" style="padding:8px 0;color:#f7931e;font-size:18px;line-height:1.2;">●</td><td valign="top" style="padding:8px 0;border-top:1px solid #eee8de;">' + linkify(esc(l.replace(/^\s*[·\-•]\s+/, ""))) + "</td></tr>";
          }).join("") + "</table>";
      } else if (S.mail.boton && !waDone && p.indexOf("wa.me/") > -1) {
        // Si el texto trae su propio enlace de WhatsApp (p. ej. el de Isabel), el botón lleva a ese número
        var own = (p.match(/https?:\/\/wa\.me\/\S+/) || [])[0];
        var b2 = own && own.indexOf(WA_LINK) !== 0 ? btn.replace(WA_LINK, own.replace(/"/g, "%22")).replace("Escríbeme por WhatsApp", "Escribir por WhatsApp") : btn;
        html = '<p style="margin:0 0 12px;">' + linkify(esc(p.replace(/:?\s*https?:\/\/wa\.me\/\S+/, "."))).replace(/\n/g, "<br>") + "</p>" + b2;
        waDone = true;
      } else if (sign.test(p)) {
        var sl = p.split("\n");
        html = '<p style="margin:0;">' + esc(sl[0]) + (sl[1] ? "<br><b>" + esc(sl[1]) + "</b>" : "") + (sl.length > 2 ? '<br><span style="color:#5a6474;font-size:13px;">' + sl.slice(2).map(esc).join("<br>") + "</span>" : "") + "</p>";
      } else {
        html = '<p style="margin:0 0 14px;">' + linkify(esc(p)).replace(/\n/g, "<br>") + "</p>";
      }
      out.push(html);
      if (!imgDone && !fotoAt && (i === 1 || paras.length < 3)) {
        out.push('<img src="' + esc(img) + '" width="504" alt="Dubái" style="display:block;width:100%;max-width:504px;height:auto;border-radius:10px;border:0;margin:6px 0 18px;" />');
        imgDone = true;
      }
    });
    if (S.mail.boton && !waDone) out.push(btn);
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f4f0;"><tr><td align="center" style="padding:8px 12px;">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;"><tr><td style="padding:28px;' + f + 'font-size:16px;line-height:1.6;color:#0b1424;">' +
      out.join("") + "</td></tr></table>" +
      (foot ? '<p style="margin:14px 0 6px;' + f + 'font-size:12px;color:#8a919c;">' + esc(foot) + "</p>" : "") +
      "</td></tr></table>";
  }
  function refreshPreview() { var el = $("#m-preview"); if (el) el.innerHTML = designHtml(true); var w = $("#m-who"); if (w) w.textContent = "Así lo recibe " + mailWho(); }
  function batchRow(act) { return act.closest("[data-email]").getAttribute("data-email"); }
  function copyDesign() {
    var html = designHtml(false), text = mailParts().body;
    var fallback = function () {
      var box = document.createElement("div");
      box.style.cssText = "position:fixed;left:-9999px;top:0;width:600px";
      box.innerHTML = html; document.body.appendChild(box);
      var r = document.createRange(); r.selectNodeContents(box);
      var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      sel.removeAllRanges(); box.remove();
      return ok;
    };
    var done = function () { toast("Copiado con diseño. Ahora abre Gmail y pega (Cmd+V)."); };
    if (navigator.clipboard && window.ClipboardItem) {
      navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })])
        .then(done, function () { if (fallback()) done(); else toast("No se pudo copiar", true); });
    } else if (fallback()) done(); else toast("No se pudo copiar", true);
  }

  // Envía el correo con diseño desde el servidor (Gmail del usuario).
  function sendNow(em) {
    var go = function () {
      var tg = mailTarget(), parts = mailParts();
      return api("mail_send", { to: tg.email, asunto: parts.subj, html: designHtml(false), texto: parts.body, lead: tg.lead ? tg.lead.id : "" }).then(function (j) {
        if (j.lead) { var i = S.leads.findIndex(function (x) { return x.id === j.lead.id; }); if (i > -1) S.leads[i] = j.lead; }
        logRefMail(tg.ref, parts.subj);
        return tg.email;
      });
    };
    return em ? withRecipient(em, go) : go();
  }
  function markSent(em) {
    S.mail.hechos[em] = "sent";
    var li = $('.m-batch li[data-email="' + em.replace(/"/g, "") + '"]');
    if (li) { li.classList.add("done"); $(".ok", li).textContent = "✓ Enviado"; }
    var hd = $(".m-batch header b");
    if (hd) hd.textContent = "Envío uno a uno · " + S.mail.lista.filter(function (x) { return S.mail.hechos[x]; }).length + " de " + S.mail.lista.length + " enviados";
  }

  // Anota el envío en la ficha de la agencia y la pasa a la siguiente columna de correos (En frío → 1º → 2º)
  function logRefMail(r, subj) {
    if (!r) return;
    var patch = { nota: "✉ Email enviado: " + subj }, nx = REF_NEXT[r.etapa || "frio"];
    if (nx) { patch.etapa = nx; r.etapa = nx; }
    saveRef(r.id, patch).catch(function () { toast("No se pudo anotar el envío en la ficha de " + r.agencia, true); });
  }
  function logMail() {
    var tg = mailTarget();
    if (S.mail.boletin) return;
    logRefMail(tg.ref, mailParts().subj);
    if (!tg.lead) return;
    saveLead(tg.lead.id, { nota: "✉ Email enviado: " + mailParts().subj }, true).catch(function () {});
  }

  function openTemplate(id) {
    var t = id ? S.tpls.filter(function (x) { return x.id === id; })[0] : { id: "", nombre: "", asunto: "", cuerpo: "" };
    S.open = "__tpl";
    S.dirty = false;
    $(".drawer-panel").innerHTML = '<form id="tpl-form"><header class="d-head"><h2 id="d-title">' + (t.id ? "Editar plantilla" : "Nueva plantilla") + '</h2><button type="button" class="btn icon" data-close aria-label="Cerrar">✕</button></header>' +
      '<input type="hidden" name="id" value="' + esc(t.id) + '" />' +
      '<label class="f"><span>Nombre de la plantilla</span><input name="nombre" required value="' + esc(t.nombre) + '" /></label>' +
      '<label class="f"><span>Asunto</span><input name="asunto" value="' + esc(t.asunto) + '" /></label>' +
      '<label class="f"><span>Mensaje</span><textarea name="cuerpo" rows="14">' + esc(t.cuerpo) + "</textarea></label>" +
      '<label class="chk"><input type="checkbox" name="simple"' + (t.simple ? " checked" : "") + " /> Correo sencillo, sin diseño (como escrito a mano: llega mejor y no parece publicidad)</label>" +
      '<label class="chk"><input type="checkbox" name="imagen" value="' + esc(t.imagen || EMAIL_IMG) + '"' + (t.imagen ? " checked" : "") + " /> Incluir la foto de Dubái</label>" +
      '<label class="chk"><input type="checkbox" name="boton"' + (t.boton ? " checked" : "") + " /> Incluir el botón «Escríbeme por WhatsApp»</label>" +
      '<p class="muted small">Consejos de diseño: deja una línea en blanco entre párrafos; las líneas que empiezan por «· » salen como lista destacada; el párrafo que empieza por «Un abrazo» se convierte en tu firma.</p>' +
      '<div class="d-actions"><button class="btn primary" type="submit">Guardar</button>' + (t.id ? '<button class="btn danger" type="button" data-act="tpl-del">Eliminar</button>' : "") + "</div></form>";
    showDrawer();
  }

  /* ---------- Calendario ---------- */
  function savedCalView() {
    try { return localStorage.getItem("crm-calvista") === "semana" ? "semana" : "mes"; } catch (e) { return "mes"; }
  }
  function calViewToggle() {
    return '<div class="view-toggle cal-view" role="group" aria-label="Vista">' + [["mes", "Mes"], ["semana", "Semana"]].map(function (v) {
      return '<button type="button" data-act="cal-view" data-v="' + v[0] + '" aria-pressed="' + (S.calView === v[0]) + '">' + v[1] + "</button>";
    }).join("") + "</div>";
  }
  function calNotices() {
    return (!S.ics ? '<div class="connect"><p><b>Conecta tu Google Calendar</b> para ver aquí tus citas y tareas.</p><button class="btn primary sm" data-act="settings">Conectar</button></div>' : "") +
      (/\/public\//.test(S.ics) ? '<div class="connect"><p><b>Solo ves «Busy» porque has pegado la dirección pública.</b> En Google Calendar → Integrar el calendario, copia la <b>Dirección secreta en formato iCal</b> (contiene «private-») y pégala en Ajustes.</p><button class="btn primary sm" data-act="settings">Cambiar</button></div>' : "");
  }
  function calTools(sel) {
    return '<div class="cal-tools">' + calViewToggle() + '<span class="legend"><i class="lg-g"></i>Google Calendar <i class="lg-c"></i>Seguimientos</span>' +
      (S.ics ? '<button class="btn ghost sm" type="button" data-act="cal-refresh" title="Volver a leer tu Google Calendar">↻ Actualizar</button><small class="muted" id="cal-read"></small>' : "") +
      '<a class="btn primary sm" href="' + gcalLink("", sel) + '" target="_blank" rel="noopener">+ Evento en Google Calendar</a></div>';
  }
  function followUps() {
    var follow = {};
    S.leads.forEach(function (l) { if (l.seguimiento && l.etapa !== "customer" && l.etapa !== "discarded") (follow[l.seguimiento] = follow[l.seguimiento] || []).push(l); });
    return follow;
  }
  function eventsByDay(evs) {
    var by = {};
    evs.forEach(function (e) {
      var d0 = eventDay(e), d1 = e.todoElDia ? e.fin : d0;
      for (var d = parseDay(d0), n = 0; ymd(d) <= d1 && n < 40; d = addDays(d, 1), n++) (by[ymd(d)] = by[ymd(d)] || []).push(e);
    });
    return by;
  }
  function loadCalInto(from, to, check, paint) {
    if (!S.ics) return;
    loadCal(from, to, S.calForce).then(function (c) {
      S.calForce = false;
      if (S.page !== "calendario" || !check()) return;
      paint(c.eventos);
      var rd = $("#cal-read");
      if (rd && S.calRead) rd.textContent = "Leído a las " + new Date(S.calRead).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
      if (S.calErr) toast(S.calErr, true);
    });
  }

  /* Vista semanal: lunes a domingo, de 08:00 a 24:00, con las horas a la izquierda. */
  var WK_FROM = 8, WK_TO = 24, WK_H = 48; // horas visibles y alto de cada hora en px
  function renderWeek() {
    var sel = S.day || today();
    var mon = addDays(parseDay(sel), -((parseDay(sel).getDay() + 6) % 7));
    var days = []; for (var i = 0; i < 7; i++) days.push(addDays(mon, i));
    var from = ymd(days[0]), to = ymd(days[6]);
    S.month = new Date(mon.getFullYear(), mon.getMonth(), 1);
    var f = { day: "numeric", month: "short" };
    var title = days[0].toLocaleDateString("es-ES", f) + " – " + days[6].toLocaleDateString("es-ES", f) + " " + days[6].getFullYear();
    var hours = []; for (var h = WK_FROM; h < WK_TO; h++) hours.push(h);
    var dn = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
    $("#main").innerHTML =
      '<div class="cal-head"><div class="cal-nav"><button class="btn icon" data-act="cal-prev" aria-label="Semana anterior">‹</button><h2>' + esc(title) +
      '</h2><button class="btn icon" data-act="cal-next" aria-label="Semana siguiente">›</button><button class="btn ghost sm" data-act="cal-today">Hoy</button></div>' +
      calTools(sel) + "</div>" + calNotices() +
      '<div class="cal-wrap"><div class="wk-scroll"><div class="wk" style="--wk-h:' + WK_H + 'px">' +
      '<div class="wk-corner"></div>' + days.map(function (d, i) {
        var k = ymd(d);
        return '<button class="wk-dh' + (k === today() ? " today" : "") + (k === sel ? " sel" : "") + '" data-day="' + k + '"><span>' + dn[i] + "</span><b>" + d.getDate() + "</b></button>";
      }).join("") +
      '<div class="wk-adl">Todo el día</div>' + days.map(function (d) { return '<div class="wk-ad" data-ad="' + ymd(d) + '"></div>'; }).join("") +
      '<div class="wk-hours">' + hours.map(function (h) { return "<span>" + (h < 10 ? "0" : "") + h + ":00</span>"; }).join("") + "</div>" +
      days.map(function (d) { var k = ymd(d); return '<div class="wk-col' + (k === today() ? " today" : "") + '" data-wk="' + k + '" data-day="' + k + '"></div>'; }).join("") +
      '</div></div><section class="panel agenda" id="agenda"></section></div>';

    var follow = followUps();
    var paint = function (evs) {
      var by = eventsByDay(evs);
      days.forEach(function (d) {
        var k = ymd(d);
        var allDay = (by[k] || []).filter(function (e) { return e.todoElDia; });
        $('[data-ad="' + k + '"]').innerHTML = allDay.map(function (e) { return '<i class="ev g"' + evStyle(e) + ">" + esc(e.titulo) + "</i>"; })
          .concat((follow[k] || []).filter(function (l) { return !l.hora; }).map(function (l) { return '<i class="ev c">' + esc(up(l.nombre) || l.email) + "</i>"; })).join("");
        // Eventos con hora: posición por minutos y carriles cuando se solapan.
        var dayStart = parseDay(k); dayStart.setHours(0, 0, 0, 0);
        var timedFollow = (follow[k] || []).filter(function (l) { return l.hora; }).map(function (l) {
          var st = followStart(k, l.hora);
          return { titulo: (up(l.nombre) || l.email) + (l.proxima_accion ? " — " + l.proxima_accion : ""), inicio: st.toISOString(), fin: new Date(st.getTime() + FOLLOW_MIN * 60000).toISOString(), todoElDia: false, crm: l.id };
        });
        var items = (by[k] || []).filter(function (e) { return !e.todoElDia; }).concat(timedFollow).map(function (e) {
          var s = (new Date(e.inicio) - dayStart) / 60000, en = (new Date(e.fin) - dayStart) / 60000;
          s = Math.max(s, WK_FROM * 60); en = Math.min(Math.max(en, s + 15), WK_TO * 60);
          return { e: e, s: s, en: en };
        }).filter(function (x) { return x.s < WK_TO * 60 && x.en > WK_FROM * 60; }).sort(function (a, b) { return a.s - b.s || b.en - a.en; });
        var lanes = [], groupEnd = -1, group = [];
        var flush = function () { group.forEach(function (x) { x.n = lanes.length; }); lanes = []; group = []; };
        items.forEach(function (x) {
          if (x.s >= groupEnd) { flush(); groupEnd = x.en; } else groupEnd = Math.max(groupEnd, x.en);
          var lane = 0; while (lanes[lane] > x.s) lane++;
          lanes[lane] = x.en; x.lane = lane; group.push(x);
        });
        flush();
        var col = $('[data-wk="' + k + '"]');
        col.innerHTML = items.map(function (x) {
          var top = (x.s - WK_FROM * 60) / 60 * WK_H, hgt = Math.max(20, (x.en - x.s) / 60 * WK_H - 2);
          var c = evColor(x.e);
          if (x.e.crm) c = null;
          return '<div class="wk-ev' + (c ? " own" : "") + (x.e.crm ? " crm" : "") + '"' + (x.e.crm ? ' data-id="' + esc(x.e.crm) + '" tabindex="0"' : "") + ' style="top:' + top + "px;height:" + hgt + "px;left:calc(" + (x.lane * 100 / x.n) + "% + 2px);width:calc(" + (100 / x.n) + "% - 4px)" +
            (c ? ";--evc:" + c[0] + ";--evt:" + c[1] : "") + '"' +
            ' title="' + esc(fmtTime(x.e.inicio) + "–" + fmtTime(x.e.fin) + " " + x.e.titulo) + '"><b>' + esc(x.e.titulo) + "</b><small>" + fmtTime(x.e.inicio) + "–" + fmtTime(x.e.fin) + "</small></div>";
        }).join("");
      });
      // Línea de la hora actual
      var now = new Date(), nk = ymd(now), mins = now.getHours() * 60 + now.getMinutes(), nc = $('[data-wk="' + nk + '"]');
      if (nc && mins >= WK_FROM * 60 && mins <= WK_TO * 60) nc.insertAdjacentHTML("beforeend", '<i class="wk-now" style="top:' + ((mins - WK_FROM * 60) / 60 * WK_H) + 'px"></i>');
      renderAgenda(sel, by[sel] || [], follow[sel] || []);
    };
    paint([]);
    loadCalInto(from, to, function () { return S.calView === "semana" && (S.day || today()) === sel; }, paint);
  }

  function renderCalendar() {
    if (S.calView === "semana") { renderWeek(); return; }
    var m = S.month || new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    S.month = m;
    var first = new Date(m.getFullYear(), m.getMonth(), 1);
    var start = addDays(first, -((first.getDay() + 6) % 7));
    var days = [];
    for (var i = 0; i < 42; i++) days.push(addDays(start, i));
    if (ymd(days[35]).slice(0, 7) !== ymd(first).slice(0, 7)) days = days.slice(0, 35);
    var from = ymd(days[0]), to = ymd(days[days.length - 1]);
    var sel = S.day || today();
    var title = first.toLocaleDateString("es-ES", { month: "long", year: "numeric" });

    $("#main").innerHTML =
      '<div class="cal-head"><div class="cal-nav"><button class="btn icon" data-act="cal-prev" aria-label="Mes anterior">‹</button><h2>' + esc(title.charAt(0).toUpperCase() + title.slice(1)) +
      '</h2><button class="btn icon" data-act="cal-next" aria-label="Mes siguiente">›</button><button class="btn ghost sm" data-act="cal-today">Hoy</button></div>' +
      calTools(sel) + "</div>" + calNotices() +
      '<div class="cal-wrap"><div class="cal" role="grid">' +
      ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map(function (d) { return '<div class="cal-dow">' + d + "</div>"; }).join("") +
      days.map(function (d) {
        var k = ymd(d);
        return '<button class="cal-day' + (k.slice(0, 7) !== ymd(first).slice(0, 7) ? " out" : "") + (k === today() ? " today" : "") + (k === sel ? " sel" : "") +
          '" data-day="' + k + '"><span class="n">' + d.getDate() + '</span><span class="ev-list" data-evs="' + k + '"></span></button>';
      }).join("") + '</div><section class="panel agenda" id="agenda"></section></div>';

    var follow = followUps();
    var paint = function (evs) {
      var by = eventsByDay(evs);
      $$("[data-evs]").forEach(function (box) {
        var k = box.getAttribute("data-evs");
        var items = (by[k] || []).map(function (e) { return '<i class="ev g"' + evStyle(e) + ">" + (e.todoElDia ? "" : fmtTime(e.inicio) + " ") + esc(e.titulo) + "</i>"; })
          .concat((follow[k] || []).slice().sort(function (a, b) { return (a.hora || "").localeCompare(b.hora || ""); }).map(function (l) { return '<i class="ev c">' + (l.hora ? "<b>" + l.hora + "</b> " : "") + esc(up(l.nombre) || l.email) + "</i>"; }));
        box.innerHTML = items.slice(0, 3).join("") + (items.length > 3 ? '<i class="ev more">+' + (items.length - 3) + "</i>" : "");
      });
      renderAgenda(sel, by[sel] || [], follow[sel] || []);
    };
    paint([]);
    loadCalInto(from, to, function () { return S.calView === "mes" && S.month === m; }, paint);
  }

  function renderAgenda(day, evs, follow) {
    var box = $("#agenda");
    if (!box) return;
    box.innerHTML = '<header class="panel-h"><h3>' + esc(dayLabel(day)) + '</h3><a class="btn ghost sm" href="' + gcalLink("", day) + '" target="_blank" rel="noopener">+ Añadir</a></header>' +
      (evs.length || follow.length ? '<ul class="task-list">' + evs.map(function (e) { return eventLi(e, true); }).join("") + follow.map(function (l) {
        return '<li class="task crm" data-id="' + esc(l.id) + '" tabindex="0"><span class="t-when">' + (l.hora ? l.hora + "–" + fmtTime(new Date(followStart(l.seguimiento, l.hora).getTime() + FOLLOW_MIN * 60000).toISOString()) : "Seguimiento") + '</span><span class="t-what">' + ICON.user + " " + esc(up(l.nombre) || l.email) + (l.proxima_accion ? " — " + esc(l.proxima_accion) : "") + "</span></li>";
      }).join("") + "</ul>" : '<p class="muted">Nada programado este día.</p>');
  }

  /* ---------- Documentos ---------- */
  function loadDocs() {
    return api("docs").then(function (j) { S.docs = j.docs || []; S.carpetas = j.carpetas || []; return S.docs; });
  }

  function leadOptions(selected) {
    return '<option value="">Sin contacto</option>' + S.leads.slice().sort(function (a, b) { return (a.nombre || a.email).localeCompare(b.nombre || b.email); }).map(function (l) {
      return '<option value="' + esc(l.id) + '"' + (l.id === selected ? " selected" : "") + ">" + esc(up(l.nombre) || l.email) + "</option>";
    }).join("");
  }

  function docRow(d, compact) {
    var url = API + "doc&id=" + encodeURIComponent(d.id);
    return '<li class="doc"' + (compact ? "" : ' draggable="true"') + ' data-doc="' + esc(d.id) + '"><span class="doc-ic ext-' + esc(d.ext) + '">' + esc(d.ext.toUpperCase()) + '</span><span class="doc-main"><a href="' + url + '" target="_blank" rel="noopener"><b>' + esc(d.nombre) + "</b></a><small>" + size(d.tamano) + " · " + fmtDate(d.creado) +
      (compact ? "" : (d.lead && leadName(d.lead) ? " · " + esc(leadName(d.lead)) : "")) + "</small></span>" +
      (compact ? "" : '<select class="doc-folder" aria-label="Carpeta"><option value="">Sin carpeta</option>' + S.carpetas.map(function (c) {
        return "<option" + (c === d.carpeta ? " selected" : "") + ">" + esc(c) + "</option>";
      }).join("") + '</select><input class="doc-price" inputmode="numeric" aria-label="Precio total" placeholder="Precio" value="' + esc(d.precio ? (+d.precio).toLocaleString("es-ES") : "") + '" /><select class="doc-lead" aria-label="Contacto vinculado">' + leadOptions(d.lead) + "</select>") +
      '<a class="btn icon sm" href="' + url + '&dl=1" aria-label="Descargar">↓</a><button class="btn icon sm" data-act="doc-del" aria-label="Eliminar">✕</button></li>';
  }

  function renderDocs() {
    if (!S.docs) {
      $("#main").innerHTML = '<p class="muted">Cargando documentos…</p>';
      loadDocs().then(function () { if (S.page === "documentos") renderDocs(); }).catch(function (e) { toast(e.message, true); });
      return;
    }
    var q = S.q.toLowerCase(), cur = S.carpeta;
    if (cur && cur !== "__none" && S.carpetas.indexOf(cur) < 0) cur = S.carpeta = "";
    var inFolder = function (d, c) { return c === "" || (c === "__none" ? !d.carpeta || S.carpetas.indexOf(d.carpeta) < 0 : d.carpeta === c); };
    var tile = function (c, label, cls) {
      var n = S.docs.filter(function (d) { return inFolder(d, c); }).length;
      return '<button type="button" class="folder' + (cls || "") + (cur === c ? " is-on" : "") + '" data-act="folder" data-folder="' + esc(c) + '">' + ICON.folder +
        "<b>" + esc(label) + "</b><small>" + n + (n === 1 ? " documento" : " documentos") + "</small></button>";
    };
    var folders = '<div class="folders">' + tile("", "Todos", " all") + S.carpetas.map(function (c) { return tile(c, c); }).join("") + tile("__none", "Sin carpeta", " none") +
      (S.newFolder ? '<form class="folder new" id="folder-form">' + ICON.folder + '<input name="nombre" maxlength="60" placeholder="Nombre de la carpeta" aria-label="Nombre de la carpeta" required /><span class="folder-btns"><button class="btn primary sm" type="submit">Crear</button><button class="btn ghost sm" type="button" data-act="folder-cancel">Cancelar</button></span></form>'
        : '<button type="button" class="folder add" data-act="folder-new">+ Nueva carpeta</button>') + "</div>";
    var where = cur && cur !== "__none" ? cur : "";
    var list = S.docs.filter(function (d) { return inFolder(d, cur) && (!q || (d.nombre + " " + leadName(d.lead) + " " + (d.carpeta || "")).toLowerCase().indexOf(q) > -1); })
      .sort(function (a, b) {
        var k = S.docDir === "asc" ? 1 : -1;
        if (S.docSort === "nombre") return k * a.nombre.localeCompare(b.nombre, "es", { numeric: true });
        if (S.docSort === "precio") {
          if (!a.precio || !b.precio) return a.precio ? -1 : b.precio ? 1 : 0; // sin precio, al final
          return k * (+a.precio - +b.precio);
        }
        return k * a.creado.localeCompare(b.creado);
      });
    var dirLbl = S.docDir === "asc" ? "Ascendente" : "Descendente";
    $("#main").innerHTML =
      '<label class="drop" id="dropzone"><input type="file" id="doc-file" multiple accept="' + DOC_EXT.split(",").map(function (e) { return "." + e; }).join(",") + '" hidden />' +
      ICON.file + "<b>Arrastra archivos aquí o pulsa para subir" + (where ? " a «" + esc(where) + "»" : "") + "</b><small>Contratos, dossiers, pasaportes, planos… PDF, Word, Excel, imágenes · máx. 25 MB</small></label>" +
      folders +
      '<nav class="toolbar"><input class="search" id="q-docs" type="search" placeholder="Buscar documento, contacto o carpeta…" value="' + esc(S.q) + '" />' +
      '<label class="sort-by"><span>Ordenar por:</span><select id="doc-sort">' + [["fecha", "Fecha de subida"], ["nombre", "Nombre"], ["precio", "Precio"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === S.docSort ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + '</select></label><button type="button" class="btn ghost icon" data-act="doc-dir" aria-label="' + dirLbl + '" title="' + dirLbl + '">' + (S.docDir === "asc" ? "↑" : "↓") + "</button>" +
      (where ? '<button type="button" class="btn danger sm" data-act="folder-del">Eliminar carpeta «' + esc(where) + "»</button>" : "") + "</nav>" +
      (list.length ? '<ul class="doc-list">' + list.map(function (d) { return docRow(d); }).join("") + "</ul>" : '<p class="empty big">' + (S.docs.length ? (cur ? "Esta carpeta está vacía. Sube archivos arriba o arrastra documentos a la carpeta." : "Ningún documento coincide.") : "Todavía no has subido documentos.") + "</p>");
  }

  function saveFolders(list) {
    return api("folders_save", { carpetas: list }).then(function (j) { S.carpetas = j.carpetas; S.docs = j.docs; })
      .catch(function (e) { toast(e.message, true); throw e; });
  }
  function moveDoc(id, carpeta) {
    var d = (S.docs || []).filter(function (x) { return x.id === id; })[0];
    if (!d || (d.carpeta || "") === carpeta) return;
    api("doc_update", { id: id, carpeta: carpeta }).then(function (j) {
      S.docs = j.docs; toast(carpeta ? "Movido a «" + carpeta + "»" : "Movido a «Sin carpeta»"); renderDocs();
    }).catch(function (err) { toast(err.message, true); });
  }

  function uploadFiles(files, leadId) {
    var arr = Array.prototype.slice.call(files || []);
    if (!arr.length) return Promise.resolve();
    toast("Subiendo " + arr.length + (arr.length > 1 ? " archivos…" : " archivo…"));
    return arr.reduce(function (p, f) {
      return p.then(function () {
        var fd = new FormData();
        fd.append("file", f);
        fd.append("lead", leadId || "");
        if (!leadId && S.page === "documentos" && S.carpeta && S.carpeta !== "__none") fd.append("carpeta", S.carpeta);
        return api("upload", fd, true).then(function (j) { (S.docs = S.docs || []).push(j.doc); })
          .catch(function (e) { toast(f.name + ": " + e.message, true); });
      });
    }, S.docs ? Promise.resolve() : loadDocs()).then(function () {
      toast("Subido");
      if (S.page === "documentos") renderDocs();
      if (S.open && S.open.charAt(0) !== "_") renderLeadDocs(S.open);
    });
  }

  /* ---------- Ficha de contacto ---------- */
  function field(name, label, val, type, list) {
    return '<label class="f"><span>' + label + '</span><input name="' + name + '" type="' + (type || "text") + '" value="' + esc(val) + '"' + (list ? ' list="dl-' + name + '"' : "") + " /></label>";
  }
  // Orígenes que se pueden elegir: los que ve el usuario (Isabel: solo Meta) o todos
  function myOrigins() { return S.usuario && S.usuario.origenes && S.usuario.origenes.length ? ORIGENES.filter(function (o) { return S.usuario.origenes.indexOf(o) > -1; }) : ORIGENES; }
  function defaultOrigin() { var m = myOrigins(); return m.indexOf("Directo") > -1 ? "Directo" : m[0]; }
  function origenSelect(l) {
    var mine = myOrigins();
    var cur = l.id ? String(l.origen || "").trim() : defaultOrigin();
    var opts = cur && mine.indexOf(cur) < 0 ? [cur].concat(mine) : mine;
    return '<label class="f"><span>Origen</span><select name="origen">' + (cur ? "" : '<option value="" selected>Sin origen: elige uno</option>') +
      opts.map(function (o) { return '<option value="' + esc(o) + '"' + (o === cur ? " selected" : "") + ">" + esc(oName(o)) + "</option>"; }).join("") + "</select></label>";
  }
  // Ficha del contacto: enviarle por email la guía, una presentación o un documento de «Documentos»
  function sendDocPanel(l) {
    var mine = (S.docs || []).filter(function (d) { return d.lead === l.id; });
    var rest = (S.docs || []).filter(function (d) { return d.lead !== l.id; });
    var opt = function (d) { return '<option value="doc:' + esc(d.id) + '">' + esc(d.nombre) + (d.tamano > 15 * 1048576 ? " (demasiado grande)" : "") + "</option>"; };
    return '<div class="send-doc" id="send-doc-form"><h3>Enviar por email a ' + esc(l.email) + "</h3>" +
      '<label class="f"><span>Qué le envías</span><select id="sd-que"><option value="">Elige…</option>' +
      '<optgroup label="Guía y presentaciones"><option value="guia">Guía «Los 10 pasos para invertir en Dubái»</option><option value="proj:ardee-views">Presentación de Ardee Views · Al Marjan Island</option></optgroup>' +
      (mine.length ? '<optgroup label="Documentos de este contacto">' + mine.map(opt).join("") + "</optgroup>" : "") +
      (rest.length ? '<optgroup label="Documentos">' + rest.map(opt).join("") + "</optgroup>" : "") + "</select></label>" +
      '<label class="f sd-msg" hidden><span>Mensaje (opcional)</span><textarea id="sd-msg" rows="3" placeholder="Te adjunto … como te comenté."></textarea></label>' +
      '<p class="muted small">La guía y la presentación van con su correo ya diseñado. Los documentos van adjuntos (hasta 15 MB).</p>' +
      '<div class="quick"><button class="btn primary sm" type="button" data-act="senddoc-go">Enviar</button><button class="btn ghost sm" type="button" data-act="lead-senddoc">Cancelar</button></div></div>';
  }

  function select(name, label, val, arr) {
    var opts = val && arr.indexOf(val) < 0 ? [val].concat(arr) : arr;
    return '<label class="f"><span>' + label + '</span><select name="' + name + '">' + opts.map(function (o) {
      return "<option" + (o === val ? " selected" : "") + ">" + esc(o) + "</option>";
    }).join("") + "</select></label>";
  }
  function datalist(name, arr) {
    return '<datalist id="dl-' + name + '">' + arr.map(function (o) { return "<option>" + esc(o) + "</option>"; }).join("") + "</datalist>";
  }

  function openLead(id) {
    var l = id ? leadById(id) : null;
    if (id && !l) return;
    l = l || { id: "", etapa: "lead", actividad: [], origen: defaultOrigin() };
    if (S.gcalOffer && S.gcalOffer !== l.id) S.gcalOffer = "";
    S.open = l.id || "__new";
    S.dirty = false;
    var wa = waLink(l.telefono);
    var quick = [
      wa ? '<a class="btn wa sm" href="' + wa + '" target="_blank" rel="noopener">WhatsApp</a>' : "",
      l.telefono ? '<a class="btn ghost sm" href="tel:' + esc(l.telefono.replace(/[^\d+]/g, "")) + '">Llamar</a>' : "",
      l.email ? '<button type="button" class="btn ghost sm" data-act="lead-mail">Email</button>' : "",
      l.email && l.id && !S.usuario && !S.invitado ? '<button type="button" class="btn ghost sm" data-act="lead-senddoc">📎 Enviar documento</button>' : "",
      l.id ? '<a class="btn ghost sm" href="' + gcalLink((l.proxima_accion || "Seguimiento") + " · " + (l.nombre || l.email), l.seguimiento || today(), [l.telefono, l.email, l.proyecto].filter(Boolean).join(" · "), l.seguimiento ? l.hora : "") + '" target="_blank" rel="noopener">' + ICON.cal + " Agendar</a>" : ""
    ].join("");
    var stages = Object.keys(S.stages).map(function (k) {
      return '<button type="button" class="seg s-' + k + (k === l.etapa ? " is-on" : "") + '" data-stage="' + k + '">' + esc(S.stages[k]) + "</button>";
    }).join("");
    var acts = (l.actividad || []).slice().reverse().map(function (a) {
      return '<li class="a-' + esc(a.tipo) + '"><time>' + fmtDate(a.fecha, true) + "</time><p>" + esc(a.texto).replace(/\n/g, "<br>") + "</p></li>";
    }).join("");
    var utm = l.utm && Object.keys(l.utm).length ? '<p class="muted small">Campaña: ' + esc(Object.keys(l.utm).map(function (k) { return k.replace("utm_", "") + "=" + l.utm[k]; }).join(" · ")) + "</p>" : "";

    $(".drawer-panel").innerHTML =
      '<form id="lead-form" autocomplete="off">' +
      '<header class="d-head"><div><h2 id="d-title">' + esc(up(l.nombre) || (l.id ? "Sin nombre" : "Nuevo contacto")) + "</h2>" +
      (l.id ? '<p class="muted small">' + esc(oName(l.origen || "")) + " · alta " + fmtDate(l.creado) + "</p>" : "") + "</div>" +
      '<button type="button" class="btn icon" data-close aria-label="Cerrar">✕</button></header>' +
      (quick ? '<div class="quick">' + quick + "</div>" : "") + '<div id="send-doc-slot"></div>' +
      (l.id && S.gcalOffer === l.id && l.seguimiento ? '<div class="gcal-offer">' + ICON.cal + "<span><b>Seguimiento el " + esc(followWhen(l)) + "</b>" + (l.proxima_accion ? " · " + esc(l.proxima_accion) : "") +
        '<small>Saldrá solo en tu Google Calendar en unas horas. ¿Lo quieres ya?</small></span><a class="btn primary sm" target="_blank" rel="noopener" href="' +
        gcalLink(up(l.nombre || l.email) + " — " + (l.proxima_accion || "Seguimiento"), l.seguimiento, [l.proxima_accion, l.telefono, l.email, l.proyecto].filter(Boolean).join(" · "), l.hora) + '">Añadir a Google Calendar</a></div>' : "") +
      '<div class="segs" role="group" aria-label="Etapa">' + stages + "</div>" +
      '<input type="hidden" name="etapa" value="' + esc(l.etapa) + '" />' +
      '<div class="grid">' +
      field("nombre", "Nombre", l.nombre) + field("email", "Email", l.email, "email") +
      field("telefono", "Teléfono / WhatsApp", l.telefono, "tel") + field("pais", "País", l.pais) +
      origenSelect(l) + select("presupuesto", "Presupuesto", l.presupuesto || "Por definir", PRESUPUESTOS) +
      field("objetivo", "Objetivo", l.objetivo, "text", true) + field("proyecto", "Proyecto de interés", l.proyecto) +
      field("valor", "Valor operación (€)", l.valor, "text") + field("etiquetas", "Etiquetas (separadas por comas)", l.etiquetas, "text", true) +
      field("proxima_accion", "Próxima acción", l.proxima_accion) +
      '<div class="f-when">' + field("seguimiento", "Fecha de seguimiento", l.seguimiento, "date") + field("hora", "Hora", l.hora, "time") + "</div>" +
      "</div>" +
      '<label class="chk"><input type="checkbox" name="boletin"' + (l.boletin ? " checked" : "") + " /> Suscrito al boletín semanal</label>" +
      '<label class="f full"><span>Añadir nota</span><textarea name="nota" rows="3" placeholder="Llamada, lo que te ha contado, siguiente paso…"></textarea></label>' +
      '<div class="d-actions"><button class="btn primary" type="submit">' + (l.id ? "Guardar" : "Crear contacto") + "</button>" +
      (l.id ? '<button class="btn danger" type="button" data-act="delete">Eliminar</button>' : "") + "</div>" +
      (l.id ? leadSalesHtml(l.id) : "") +
      (l.id ? '<div class="lead-docs"><header class="panel-h"><h3>Documentos</h3><label class="btn ghost sm">+ Subir<input type="file" id="lead-file" multiple hidden /></label></header><ul class="doc-list" id="lead-doc-list"><li class="muted small">Cargando…</li></ul></div>' : "") +
      (acts ? '<h3>Actividad</h3><ol class="timeline">' + acts + "</ol>" : "") + utm +
      datalist("objetivo", OBJETIVOS) + datalist("etiquetas", allTags()) +
      "</form>";
    showDrawer();
    if (!l.id) setTimeout(function () { $("#lead-form [name=nombre]").focus(); }, 60);
    else renderLeadDocs(l.id);
    if (l.nuevo) api("seen", { id: l.id }).then(function () { delete l.nuevo; render(); }).catch(function () {});
  }

  function renderLeadDocs(id) {
    (S.docs ? Promise.resolve(S.docs) : loadDocs()).then(function (docs) {
      var box = $("#lead-doc-list");
      if (!box || S.open !== id) return;
      var mine = docs.filter(function (d) { return d.lead === id; });
      box.innerHTML = mine.length ? mine.map(function (d) { return docRow(d, true); }).join("") : '<li class="muted small">Sin documentos. Sube aquí contratos, pasaporte, reserva…</li>';
    }).catch(function () {});
  }

  function showDrawer() {
    var d = $("#drawer");
    d.hidden = false;
    requestAnimationFrame(function () { d.classList.add("is-on"); });
    document.body.classList.add("lock");
  }
  function closeDrawer(force) {
    if (S.dirty && !force && !confirm("Tienes cambios sin guardar. ¿Cerrar igualmente?")) return;
    var d = $("#drawer");
    d.classList.remove("is-on");
    document.body.classList.remove("lock");
    S.open = null; S.dirty = false; S.gcalOffer = "";
    setTimeout(function () { if (!d.classList.contains("is-on")) d.hidden = true; }, 250);
  }

  function saveLead(id, patch, quiet) {
    return api("save", { id: id || "", patch: patch }).then(function (j) {
      var i = S.leads.findIndex(function (x) { return x.id === j.lead.id; });
      if (i > -1) S.leads[i] = j.lead; else S.leads.push(j.lead);
      if (!quiet || ["inicio", "contactos", "ventas", "calendario"].indexOf(S.page) > -1) render();
      return j.lead;
    });
  }

  function submitLead(form) {
    var patch = {};
    $$("input[name], select[name], textarea[name]", form).forEach(function (f) {
      if (f.type === "checkbox") { patch[f.name] = f.checked; return; }
      var v = f.value.trim();
      // Todo lo escrito se guarda en MAYÚSCULAS, salvo el email, fechas, campos ocultos y desplegables.
      if (f.tagName === "TEXTAREA" || (f.tagName === "INPUT" && ["text", "tel", "search", ""].indexOf(f.type) > -1)) v = up(v);
      patch[f.name] = v;
    });
    if (!patch.nombre && !patch.email && !patch.telefono) { toast("Pon al menos nombre, email o teléfono", true); return; }
    var btn = $("button[type=submit]", form);
    btn.disabled = true;
    var before = leadById(S.open) || {};
    var dateChanged = patch.seguimiento && (patch.seguimiento !== before.seguimiento || (patch.hora || "") !== (before.hora || "") || patch.proxima_accion !== before.proxima_accion);
    saveLead(S.open && S.open.charAt(0) !== "_" ? S.open : "", patch).then(function (lead) {
      S.dirty = false;
      toast("Guardado");
      S.gcalOffer = dateChanged ? lead.id : "";
      openLead(lead.id);
    }).catch(function (e) { toast(e.message, true); btn.disabled = false; });
  }

  /* ---------- Ajustes ---------- */
  function openSettings() {
    S.open = "__settings";
    S.dirty = false;
    $(".drawer-panel").innerHTML =
      '<header class="d-head"><h2 id="d-title">Ajustes</h2><button type="button" class="btn icon" data-close aria-label="Cerrar">✕</button></header>' +
      '<form class="box set-form"><h3>Google Calendar</h3><p class="muted small">En Google Calendar (ordenador): ⚙ Configuración → elige tu calendario → <b>Integrar el calendario</b> → copia la <b>Dirección secreta en formato iCal</b> y pégala aquí. Es privada: no la compartas.</p>' +
      '<label class="f"><span>Dirección secreta iCal</span><input name="ics" type="url" value="' + esc(S.ics) + '" placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics" /></label>' +
      '<button class="btn primary" type="submit">Conectar calendario</button></form>' +
      '<div class="box"><h3>Tus seguimientos en Google Calendar</h3><p class="muted small">Cada contacto con <b>fecha de seguimiento</b> aparece en este calendario privado. Añádelo una vez en Google Calendar y se actualizará solo.</p>' +
      '<div class="m-to-row"><input id="feed-url" readonly value="' + esc(feedUrl()) + '" aria-label="Dirección del calendario" /><button class="btn primary sm" type="button" data-act="feed-copy">Copiar</button></div>' +
      '<ol class="steps-list small"><li>Pulsa <b>Copiar</b>.</li><li>En Google Calendar (ordenador): a la izquierda, junto a «Otros calendarios», pulsa <b>+</b> → <b>Desde URL</b>.</li><li>Pega la dirección y pulsa <b>Añadir calendario</b>. Aparecerá como «CRM · Seguimientos».</li></ol>' +
      '<p class="muted small">Google lo refresca cada pocas horas (no al instante). Para que salga ya, usa el botón «Añadir a Google Calendar» de cada contacto. No compartas esta dirección; si se filtra, <button class="link-btn" type="button" data-act="feed-reset">genera una nueva</button>.</p></div>' +
      '<form class="box" id="colors-form"><h3>Colores del calendario</h3><p class="muted small">Si el título (o el lugar) de un evento de Google contiene una de estas palabras, sale de ese color. Separa varias palabras con comas. Da igual mayúsculas y tildes; manda la primera regla que coincida.</p>' +
      '<ul class="color-rules" id="color-rules">' + (S.colores || DEFAULT_COLORES).map(colorRuleRow).join("") + "</ul>" +
      '<div class="quick"><button class="btn ghost sm" type="button" data-act="color-add">+ Añadir regla</button><button class="btn primary" type="submit">Guardar colores</button></div></form>' +
      '<form class="box set-form" id="smtp-form"><h3>Enviar correos desde el CRM</h3><p class="muted small">El CRM envía desde tu propio buzón. Elige dónde tienes el correo: si lo lees en Gmail es <b>Google</b>; si lo lees en el webmail de Hostinger es <b>Hostinger</b>; si es Outlook, <b>Microsoft</b>.</p>' +
      '<label class="f"><span>Proveedor de tu correo</span><select name="smtp_prov" id="smtp-prov">' +
      [["google", "Google (Gmail o Google Workspace)"], ["hostinger", "Hostinger (correo de tu dominio)"], ["outlook", "Microsoft (Outlook / Microsoft 365)"], ["otro", "Otro servidor"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === smtpProv() ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + "</select></label>" +
      '<div class="grid smtp-otro"' + (smtpProv() === "otro" ? "" : " hidden") + '><label class="f"><span>Servidor SMTP</span><input name="smtp_host" value="' + esc(S.smtpHost || "") + '" placeholder="smtp.tudominio.com" /></label><label class="f"><span>Puerto</span><select name="smtp_port"><option' + (S.smtpPort == 465 ? " selected" : "") + '>465</option><option' + (S.smtpPort == 587 ? " selected" : "") + ">587</option></select></label></div>" +
      '<label class="f"><span>Tu email</span><input name="smtp_user" type="email" value="' + esc(S.smtp) + '" placeholder="tuinversionendubai@gmail.com" autocomplete="off" /></label>' +
      '<label class="f"><span>Nombre del remitente</span><input name="smtp_name" value="' + esc(S.smtpName || "Pascual Vidal") + '" /></label>' +
      '<label class="f"><span id="smtp-pass-l">' + smtpPassLabel(smtpProv()) + '</span><input name="smtp_pass" type="text" autocomplete="off" spellcheck="false" data-lpignore="true" placeholder="' + (S.smtp ? "Guardada · escribe otra para cambiarla" : "") + '" /></label>' +
      '<p class="muted small" id="smtp-help">' + smtpHelp(smtpProv()) + "</p>" +
      '<div class="quick"><button class="btn primary" type="submit">Guardar</button>' + (S.smtp ? '<button class="btn ghost" type="button" data-act="smtp-test">Enviarme una prueba</button>' : "") + "</div></form>" +
      '<form class="box set-form"><h3>Avisos por email</h3><p class="muted small">Recibe un email cada vez que entre un contacto desde la web.</p>' +
      '<label class="f"><span>Email para avisos</span><input name="notify" type="email" value="' + esc(S.notify) + '" placeholder="tuinversionendubai@gmail.com" /></label>' +
      '<button class="btn primary" type="submit">Guardar aviso</button></form>' +
      '<div class="box"><h3>Exportar</h3><p class="muted small">CSV para Excel o para importar en Mailchimp/Brevo. Haz una copia de seguridad de vez en cuando.</p>' +
      '<div class="quick"><a class="btn ghost sm" href="' + API + 'export">Contactos (CSV)</a><a class="btn ghost sm" href="' + API + 'export&solo=boletin">Suscritos al boletín (CSV)</a><a class="btn ghost sm" href="' + API + 'export&fmt=json">Copia de seguridad (JSON)</a></div></div>' +
      agenciaBox() +
      usersBox() +
      '<form class="box set-form"><h3>Acceso de invitado</h3><p class="muted small">Una segunda contraseña para que otra persona entre en el CRM y lo vea todo, sin poder modificar nada.' +
      (S.guestOn ? " <b>Ahora está activado.</b> Si pones otra contraseña, la anterior deja de valer." : " <b>Ahora está desactivado.</b>") + "</p>" +
      '<label class="f"><span>' + (S.guestOn ? "Nueva contraseña de invitado" : "Contraseña de invitado") + ' (mín. 8)</span><input name="guest_pass" type="text" minlength="8" autocomplete="off" spellcheck="false" data-lpignore="true" required /></label>' +
      '<div class="quick"><button class="btn primary" type="submit">' + (S.guestOn ? "Cambiar contraseña de invitado" : "Activar acceso de invitado") + "</button>" +
      (S.guestOn ? '<button class="btn danger" type="button" data-act="guest-off">Quitar acceso</button>' : "") + "</div></form>" +
      '<form class="box set-form"><h3>Cambiar contraseña</h3>' +
      '<label class="f"><span>Contraseña actual</span><input name="actual" type="password" autocomplete="current-password" required /></label>' +
      '<label class="f"><span>Nueva contraseña (mín. 10)</span><input name="nueva" type="password" minlength="10" autocomplete="new-password" required /></label>' +
      '<button class="btn primary" type="submit">Cambiar contraseña</button></form>' +
      '<form method="post" class="box"><input type="hidden" name="form" value="logout" /><button class="btn ghost" type="submit">Cerrar sesión</button></form>';
    showDrawer();
  }

  // Ajustes: personas con su propio acceso (nombre, contraseña, si puede editar y qué orígenes no ve)
  // Orígenes que ve un usuario (los accesos antiguos guardaban los que NO ve)
  function seesOf(u) { return u.ver && u.ver.length ? u.ver : ORIGENES.filter(function (o) { return (u.ocultar || []).indexOf(o) < 0; }); }
  function usersBox() {
    var U = S.usuarios || [];
    var origenes = function (sel, pre) {
      return '<div class="u-orig">' + ORIGENES.map(function (o) {
        return '<label class="chk"><input type="checkbox" name="' + pre + 'ver" value="' + esc(o) + '"' + (sel.indexOf(o) > -1 ? " checked" : "") + " /> " + esc(oName(o)) + "</label>";
      }).join("") + "</div>";
    };
    return '<div class="box"><h3>Usuarios</h3><p class="muted small">Personas que entran al CRM con su propia contraseña (por la misma página que tú). Eliges de qué orígenes ve los contactos: los demás no le aparecen, ni sus ventas ni sus documentos. No ven Ajustes ni pueden enviar correos desde tu buzón.</p>' +
      (U.length ? '<ul class="u-list">' + U.map(function (u) {
        return '<li data-user="' + esc(u.id) + '"><div><b>' + esc(u.nombre) + "</b><small>" + (u.editar ? "Puede editar" : "Solo ver") +
          (seesOf(u).length < ORIGENES.length ? " · solo ve: " + esc(seesOf(u).map(oName).join(", ")) : " · ve todos los contactos") + "</small></div>" +
          '<button type="button" class="btn ghost sm" data-act="user-edit">Cambiar</button><button type="button" class="btn icon sm danger" data-act="user-del" aria-label="Quitar acceso" title="Quitar acceso">✕</button>' +
          (S.userEdit === u.id ? '<form class="u-form" id="user-upd-form"><input type="hidden" name="uid" value="' + esc(u.id) + '" />' +
            '<label class="f"><span>Nueva contraseña (déjala vacía para no cambiarla)</span><input name="pass" type="text" minlength="8" autocomplete="off" spellcheck="false" data-lpignore="true" /></label>' +
            '<label class="chk"><input type="checkbox" name="editar"' + (u.editar ? " checked" : "") + " /> Puede crear y editar contactos, ventas y documentos</label>" +
            '<p class="muted small">Verá los contactos de estos orígenes:</p>' + origenes(seesOf(u), "") +
            '<div class="quick"><button class="btn primary sm" type="submit">Guardar</button><button class="btn ghost sm" type="button" data-act="user-edit">Cancelar</button></div></form>' : "") + "</li>";
      }).join("") + "</ul>" : '<p class="small">Aún no hay usuarios.</p>') +
      '<form class="u-form" id="user-add-form"><h4>Nuevo usuario</h4>' +
      '<div class="grid"><label class="f"><span>Nombre</span><input name="nombre" required maxlength="60" placeholder="Isabel López" /></label>' +
      '<label class="f"><span>Contraseña (mín. 8)</span><input name="pass" type="text" minlength="8" required autocomplete="off" spellcheck="false" data-lpignore="true" /></label></div>' +
      '<label class="chk"><input type="checkbox" name="editar" /> Puede crear y editar contactos, ventas y documentos (si no, solo ver)</label>' +
      '<p class="muted small">Verá los contactos de estos orígenes:</p>' + origenes(ORIGENES, "") +
      '<button class="btn primary" type="submit">Crear acceso</button></form></div>';
  }

  // Ajustes: conexión con el CRM de la agencia (la clave nunca vuelve a la pantalla)
  function agenciaBox() {
    var A = S.agencia || {}, u = A.ultimo;
    var res = function (c) { return c === 200 ? "recibido ✓" : c === 401 ? "la clave no vale (401): pide otra" : c === 400 ? "faltaban datos (400)" : c === 0 ? "sin respuesta" : "error " + c; };
    return '<form class="box set-form" id="agencia-form"><h3>CRM de la agencia</h3>' +
      '<p class="muted small">Cada formulario de tu web se guarda aquí y, después, se reenvía al CRM de la agencia como lead tuyo. Solo se reenvían los que traen la casilla de privacidad marcada y un teléfono o email.</p>' +
      (A.on ? '<p class="small"><b>Conectado</b> · clave ' + esc(A.clave || "") +
        (u ? '<br>Último envío: ' + fmtDate(u.fecha, true) + " · " + esc(u.formulario) + " · " + res(u.codigo) : "<br>Aún no se ha enviado ningún formulario.") +
        (A.cola ? '<br><span style="color:var(--amber-ink)">' + A.cola + (A.cola === 1 ? " formulario pendiente" : " formularios pendientes") + " de enviar</span>" : "") + "</p>"
        : '<p class="small"><b>Sin conectar.</b> Pega la clave que te ha dado la agencia.</p>') +
      '<label class="f"><span>' + (A.on ? "Cambiar la clave" : "Clave de la agencia") + '</span><input name="agencia_clave" type="text" autocomplete="off" spellcheck="false" data-lpignore="true" placeholder="' + (A.on ? "Escribe la nueva solo si te dan otra" : "Pégala aquí") + '"' + (A.on ? "" : " required") + " /></label>" +
      '<p class="muted small">Se guarda en tu servidor, fuera de la web. No se ve en la página ni en GitHub.</p>' +
      '<div class="quick"><button class="btn primary" type="submit">' + (A.on ? "Guardar clave nueva" : "Conectar") + "</button>" +
      (A.on ? '<button class="btn ghost" type="button" data-act="agencia-flush">Enviar pendientes</button>' : "") +
      (A.on ? '<button class="btn danger" type="button" data-act="agencia-off">Desconectar</button>' : "") + "</div></form>";
  }

  function smtpProv() {
    var h = S.smtpHost || "smtp.gmail.com";
    return h === "smtp.gmail.com" ? "google" : h === "smtp.hostinger.com" ? "hostinger" : h === "smtp.office365.com" ? "outlook" : "otro";
  }
  function smtpPassLabel(p) { return p === "google" ? "Contraseña de aplicación (16 letras)" : "Contraseña del buzón de correo"; }
  function smtpHelp(p) {
    if (p === "google") return "Google no deja usar tu contraseña normal: entra con esa misma cuenta en <b>myaccount.google.com/apppasswords</b> (necesita la verificación en 2 pasos), crea una llamada «CRM» y pega aquí las 16 letras.";
    if (p === "hostinger") return "Usa la contraseña de ese buzón (la que pones en el webmail de Hostinger). Si no la recuerdas: hPanel → Correos electrónicos → tu buzón → Cambiar contraseña.";
    if (p === "outlook") return "Usa la contraseña de tu cuenta de Microsoft. Si tienes verificación en 2 pasos, crea una contraseña de aplicación en account.microsoft.com → Seguridad. En Microsoft 365 de empresa, el administrador debe tener activado «SMTP autenticado».";
    return "Pide a tu proveedor los datos SMTP (servidor y puerto 465 SSL o 587 STARTTLS) y usa la contraseña del buzón.";
  }
  function colorRuleRow(r) {
    return '<li><input class="cr-p" value="' + esc(r.p) + '" placeholder="palabras, separadas, por comas" aria-label="Palabras" />' +
      '<select class="cr-c" aria-label="Color">' + Object.keys(PALETA).map(function (k) {
        return '<option value="' + k + '"' + (k === r.c ? " selected" : "") + ">" + k.charAt(0).toUpperCase() + k.slice(1) + "</option>";
      }).join("") + '</select><i class="cr-dot" style="background:' + PALETA[r.c || "rojo"][0] + '"></i><button class="btn icon sm" type="button" data-act="color-del" aria-label="Quitar regla">✕</button></li>';
  }
  function feedUrl() { return S.feed ? location.origin + location.pathname.replace(/[^/]*$/, "") + "api.php?action=feed&k=" + S.feed : ""; }
  function submitSettings(form) {
    var data = {};
    $$("input[name], select[name]", form).forEach(function (f) { data[f.name] = f.value.trim(); });
    api("settings", data).then(function (j) {
      if (j.csrf) S.csrf = j.csrf;
      if ("notify" in data) S.notify = data.notify;
      if ("smtp_user" in data) {
        S.smtp = data.smtp_user.toLowerCase(); S.smtpName = data.smtp_name;
        var HP = { google: ["smtp.gmail.com", 465], hostinger: ["smtp.hostinger.com", 465], outlook: ["smtp.office365.com", 587] }[data.smtp_prov];
        S.smtpHost = HP ? HP[0] : data.smtp_host; S.smtpPort = HP ? HP[1] : +data.smtp_port;
        openSettings();
        if (S.page === "correo") renderMail();
        toast(S.smtp ? "Correo guardado. Pulsa «Enviarme una prueba»." : "Envío desde el CRM desactivado");
        return;
      }
      if ("ics" in data) { S.ics = data.ics; S.cal = {}; S.calErr = ""; render(); }
      toast("ics" in data ? (data.ics ? "Calendario conectado" : "Calendario desconectado") : "Guardado");
      if (data.nueva) form.reset();
      if ("agencia_clave" in data) {
        if (!data.agencia_clave) { toast("Escribe la clave nueva o deja la que tienes", true); return; }
        S.agencia = S.agencia || {}; S.agencia.on = true; S.agencia.clave = "••••" + data.agencia_clave.slice(-4);
        openSettings(); toast("Conectado. Manda un formulario de prueba desde tu web."); return;
      }
      if (data.guest_pass) { S.guestOn = true; openSettings(); toast("Acceso de invitado activado. Comparte la contraseña solo con quien quieras."); return; }
      S.dirty = false;
    }).catch(function (e) { toast(e.message, true); });
  }

  /* ---------- Referidores (agencias que nos refieren clientes) ---------- */
  var REF_STAGES = { frio: "En frío", contactado: "1er correo enviado", recordatorio: "2º correo enviado", interesado: "Ha contestado", llamada: "Llamada realizada", firmado: "Colaboración firmada", refiriendo: "Refiriendo clientes", descartado: "Descartado" };
  var REF_HINT = {
    frio: "Aún sin escribir · enviar el correo corto",
    contactado: "Correo corto enviado · si no contesta, el recordatorio",
    recordatorio: "Recordatorio enviado · último correo",
    interesado: "Ha respondido: muévela aquí",
    llamada: "Ya hemos hablado",
    firmado: "Acuerdo de colaboración firmado",
    refiriendo: "Ya nos ha pasado clientes",
    descartado: "No sigue adelante"
  };
  var REF_COLOR = { frio: "#8a97ab", contactado: "#2f7de1", recordatorio: "#5b6ee8", interesado: "#13a1a1", llamada: "#8a5cd1", firmado: "#f7931e", refiriendo: "#1f9d63", descartado: "#9aa1ab" };
  // Al enviar un correo a una agencia, avanza sola a la siguiente columna de correos
  var REF_NEXT = { frio: "contactado", contactado: "recordatorio" };
  function refMsg(r) {
    var n = r.contacto ? r.contacto.split(" ")[0] : "";
    return "Hola" + (n ? " " + n : "") + ", ¿qué tal? Soy Pascual Vidal, asesor inmobiliario español en Dubái (licencia RERA). Trabajo con inversores hispanohablantes y busco agencias como " + (r.agencia || "la vuestra") +
      " para colaborar.\n\nLa idea es sencilla: si alguno de vuestros clientes quiere invertir en Dubái, nos lo presentáis, nosotros nos encargamos de todo el proceso y vosotros cobráis una comisión por cada operación cerrada, sin perder la relación con vuestro cliente.\n\n¿Te encaja que lo hablemos en una llamada de 15 minutos esta semana?";
  }
  function refPrompt(city) {
    city = city || "[CIUDAD]";
    return [
      "Estoy en Google Maps. Busca hasta 15 agencias inmobiliarias en " + city + " que atiendan en español (agencias hispanohablantes o con agentes que hablen español).",
      "",
      "Para cada agencia:",
      "1. Abre su ficha de Google Maps y su página web.",
      "2. Apunta el nombre de la agencia, la ciudad y el país.",
      "3. Apunta su teléfono. Da prioridad al número de WhatsApp: si en la ficha o en la web hay un botón o enlace de WhatsApp (wa.me), usa ese número. Escríbelo con el prefijo del país (por ejemplo +1 305…). Indica whatsapp: true solo si has visto que ese número tiene WhatsApp.",
      "4. Busca su email en la web (contacto, pie de página, «sobre nosotros»). Si no aparece, déjalo vacío: no lo inventes ni lo deduzcas.",
      "5. Si aparece el nombre del responsable o de un agente que hable español, apúntalo como contacto.",
      "6. En notas, un resumen breve de la agencia (en qué zonas o tipo de propiedad trabaja, si atiende a inversores internacionales…). En mi CRM aparece como «Resumen».",
      "",
      "No contactes a nadie: solo investiga. Descarta agencias que no atiendan en español.",
      "",
      "Al terminar, dame el resultado solo como JSON (una lista) con estas claves: agencia, contacto, telefono, whatsapp (true o false), email, ciudad, pais, web, maps (enlace de Google Maps), notas.",
      "",
      "Después abre mi CRM en " + location.origin + "/crm/#referidores, pulsa «Importar de Claude», pega el JSON y pulsa «Importar»."
    ].join("\n");
  }
  function loadRefs() { return api("refs").then(function (j) { S.refs = j.referidores || []; return S.refs; }); }
  function refById(id) { return (S.refs || []).filter(function (r) { return r.id === id; })[0]; }
  function refWa(r, withMsg) { var w = waLink(r.telefono); return w ? w + (withMsg ? "?text=" + encodeURIComponent(refMsg(r)) : "") : ""; }
  // La plantilla de colaboradores: la que tiene el texto «la confianza de tus clientes» o, si no, la del CRM
  function colabTpl(r) {
    var l = S.tpls || [], byId = function (id) { return l.filter(function (t) { return t.id === id; })[0]; };
    var et = (r && r.etapa) || "frio";
    if (et === "contactado" && byId("tagrecord")) return byId("tagrecord");
    if (et === "recordatorio") return null; // ya se le enviaron los dos correos
    if (byId("tagcorto")) return byId("tagcorto");
    return l.filter(function (t) { return t.id !== "tcolab" && (t.cuerpo || "").indexOf("la confianza de tus clientes") > -1; })[0] || l.filter(function (t) { return t.id === "tcolab"; })[0];
  }
  function refFiltered() {
    var q = (S.refQ || "").toLowerCase().trim(), pais = S.refPais || "";
    return (S.refs || []).filter(function (r) {
      if (pais && (r.pais || "") !== pais) return false;
      return !q || [r.agencia, r.contacto, r.ciudad, r.pais, r.email, r.telefono, r.notas].join(" ").toLowerCase().indexOf(q) > -1;
    });
  }
  function refCard(r) {
    var where = [r.ciudad, r.pais].filter(Boolean).join(", ");
    var tags = [];
    if (r.whatsapp) tags.push('<span class="pill wa-ok">WhatsApp</span>');
    else if (r.telefono) tags.push('<span class="pill">Teléfono</span>');
    if (r.email) tags.push('<span class="pill">Email</span>');
    if (!r.telefono && !r.email) tags.push('<span class="pill age warn">Sin contacto</span>');
    var foot = r.seguimiento ? '<span class="due' + (r.seguimiento <= today() ? " late" : "") + '">' + ICON.cal + " " + fmtDate(r.seguimiento) + (r.proxima ? " · " + esc(r.proxima) : "") + "</span>" : (r.proxima ? '<span class="due">' + esc(r.proxima) + "</span>" : "");
    return '<article class="card ref" draggable="true" data-ref="' + esc(r.id) + '" tabindex="0">' +
      '<div class="card-top"><span class="avatar">' + esc(initials({ nombre: r.agencia })) + '</span><div class="who"><b>' + esc(r.agencia) + "</b><small>" + esc(r.contacto || where || r.email || "") + "</small></div></div>" +
      (r.contacto && where ? '<p class="meta">' + esc(where) + "</p>" : "") +
      '<div class="tags">' + tags.join("") + "</div>" + foot + "</article>";
  }
  function renderRefs() {
    if (!S.refs) {
      $("#main").innerHTML = '<p class="muted">Cargando colaboradores…</p>';
      loadRefs().then(function () { if (S.page === "referidores") renderRefs(); }).catch(function (e) { toast(e.message, true); });
      return;
    }
    var paises = [];
    S.refs.forEach(function (r) { if (r.pais && paises.indexOf(r.pais) < 0) paises.push(r.pais); });
    paises.sort(function (a, b) { return a.localeCompare(b, "es"); });
    var list = refFiltered(), keys = Object.keys(REF_STAGES);
    var fk = function (k) { return "r-" + k; };
    var tpl = function (w) { return keys.map(function (k) { return S.plegadas[fk(k)] ? "52px" : w; }).join(" "); };
    $("#main").innerHTML =
      '<section class="pros-intro panel"><div><h3>Agencias que nos refieren clientes</h3>' +
      '<p class="muted small">1. Escribe la ciudad y copia las instrucciones. 2. En Google Maps, abre Claude en Chrome y pégaselas. 3. Claude busca agencias hispanohablantes con su WhatsApp y email y las importa aquí, en «En frío».</p></div>' +
      '<div class="pros-btns"><input id="ref-city" class="ref-city" placeholder="Ciudad (p. ej. Miami)" value="' + esc(S.refCity || "") + '" />' +
      '<button type="button" class="btn primary" data-act="ref-prompt">Copiar instrucciones para Claude</button>' +
      '<button type="button" class="btn ghost" data-act="ref-import">Importar de Claude</button>' +
      '<button type="button" class="btn ghost" data-act="ref-new">+ Nuevo colaborador</button></div></section>' +
      (S.refImport ? '<form id="ref-import-form" class="panel pros-import"><label class="f"><span>Pega aquí lo que te ha dado Claude</span>' +
        '<textarea name="json" rows="8" placeholder=\'[{"agencia": "…", "telefono": "+1 305…", "whatsapp": true, "email": "…", "ciudad": "Miami", "pais": "Estados Unidos"}]\'></textarea></label>' +
        '<div class="d-actions"><button class="btn primary" type="submit">Importar</button><button class="btn ghost" type="button" data-act="ref-import">Cancelar</button></div></form>' : "") +
      '<nav class="toolbar"><input class="search" id="ref-q" type="search" placeholder="Buscar agencia, ciudad, contacto…" value="' + esc(S.refQ || "") + '" />' +
      '<label class="sort-by"><span>País:</span><select id="ref-pais"><option value="">Todos (' + S.refs.length + ")</option>" + paises.map(function (p) {
        return '<option value="' + esc(p) + '"' + (p === S.refPais ? " selected" : "") + ">" + esc(p) + " (" + S.refs.filter(function (r) { return r.pais === p; }).length + ")</option>";
      }).join("") + "</select></label></nav>" +
      (S.refs.length ? '<div class="board refs" style="--cols:' + tpl("minmax(185px, 1fr)") + ";--cols-m:" + tpl("84%") + '">' + keys.map(function (k) {
        var items = list.filter(function (r) { return (r.etapa || "frio") === k; });
        var shut = S.plegadas[fk(k)];
        var fold = '<button type="button" class="fold" data-act="fold" data-stage="' + fk(k) + '" aria-expanded="' + !shut + '" aria-label="' + (shut ? "Desplegar " : "Ocultar ") + esc(REF_STAGES[k]) + '">' +
          '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>';
        var dot = '<i class="dot" style="--sc:' + REF_COLOR[k] + '"></i>';
        if (shut) return '<section class="col folded" data-rstage="' + k + '">' + fold + '<span class="count">' + items.length + "</span><h2>" + dot + esc(REF_STAGES[k]) + "</h2></section>";
        return '<section class="col" data-rstage="' + k + '"><header><div><h2>' + fold + dot + esc(REF_STAGES[k]) + "</h2><small>" + REF_HINT[k] + "</small></div>" +
          '<span class="count">' + items.length + "</span></header>" +
          '<div class="cards">' + (items.map(refCard).join("") || '<p class="empty">Arrastra aquí</p>') + "</div></section>";
      }).join("") + "</div>" : '<p class="empty big">Aún no hay colaboradores. Escribe una ciudad, copia las instrucciones y pídele a Claude que busque agencias en Google Maps.</p>');
  }
  function saveRef(id, r) { return api("ref_save", { id: id, r: r }).then(function (j) { var x = j.referidor; var found = false; S.refs = S.refs.map(function (y) { if (y.id === x.id) { found = true; return x; } return y; }); if (!found) S.refs.push(x); return x; }); }
  function dropRef(id, stage) {
    var r = refById(id);
    if (!r || !stage || (r.etapa || "frio") === stage) return;
    var prev = r.etapa; r.etapa = stage; renderRefs();
    saveRef(id, { etapa: stage }).then(function () { renderRefs(); toast("Movida a " + REF_STAGES[stage]); }, function (err) { r.etapa = prev; renderRefs(); toast(err.message, true); });
  }
  function openRef(id) {
    var r = id ? refById(id) : null;
    if (id && !r) return;
    r = r || { etapa: "frio", actividad: [] };
    S.open = "_r" + (r.id || "new");
    S.dirty = false;
    var wa = r.id ? refWa(r, true) : "";
    var quick = [
      wa ? '<a class="btn wa sm" href="' + esc(wa) + '" target="_blank" rel="noopener" data-act="ref-wa">WhatsApp con mensaje</a>' : "",
      r.telefono ? '<a class="btn ghost sm" href="tel:' + esc(r.telefono.replace(/[^\d+]/g, "")) + '">Llamar</a>' : "",
      r.email ? '<button type="button" class="btn ghost sm" data-act="ref-mail">Email</button>' : "",
      r.maps ? '<a class="btn ghost sm" href="' + esc(r.maps) + '" target="_blank" rel="noopener">Google Maps</a>' : "",
      r.web ? '<a class="btn ghost sm" href="' + esc(r.web) + '" target="_blank" rel="noopener">Web</a>' : ""
    ].join("");
    var stages = Object.keys(REF_STAGES).map(function (k) {
      return '<button type="button" class="seg' + (k === (r.etapa || "frio") ? " is-on" : "") + '" style="--sc:' + REF_COLOR[k] + '" data-rst="' + k + '">' + esc(REF_STAGES[k]) + "</button>";
    }).join("");
    var actList = function (l) {
      return '<ul class="timeline">' + l.map(function (a) {
        return '<li class="a-' + esc(a.tipo) + '"><time>' + fmtDate(a.fecha, true) + "</time><p>" + esc(a.texto).replace(/\n/g, "<br>") + "</p></li>";
      }).join("") + "</ul>";
    };
    var all = (r.actividad || []).slice().reverse();
    var notas = all.filter(function (a) { return a.tipo === "nota"; }), movs = all.filter(function (a) { return a.tipo !== "nota"; });
    $(".drawer-panel").innerHTML =
      '<form id="ref-form" autocomplete="off"><input type="hidden" name="rid" value="' + esc(r.id || "") + '" />' +
      '<header class="d-head"><div><h2 id="d-title">' + (r.id ? esc(r.agencia) : "Nuevo colaborador") + "</h2>" +
      (r.id ? '<p class="muted small">' + esc([r.ciudad, r.pais].filter(Boolean).join(", ")) + " · añadida " + fmtDate(r.creado) + "</p>" : "") + "</div>" +
      '<button type="button" class="btn icon" data-close aria-label="Cerrar">✕</button></header>' +
      (quick ? '<div class="quick">' + quick + "</div>" : "") +
      (r.id ? '<div class="segs">' + stages + "</div>" : "") +
      '<div class="grid">' + field("agencia", "Agencia", r.agencia) + field("contacto", "Persona de contacto", r.contacto) +
      field("telefono", "Teléfono / WhatsApp (con prefijo)", r.telefono, "tel") + field("email", "Email", r.email, "email") +
      field("ciudad", "Ciudad", r.ciudad) + field("pais", "País", r.pais) +
      field("web", "Web", r.web) + field("maps", "Enlace de Google Maps", r.maps) +
      field("proxima", "Próxima acción", r.proxima) + field("seguimiento", "Fecha de seguimiento", r.seguimiento, "date") + "</div>" +
      '<label class="chk"><input type="checkbox" name="whatsapp"' + (r.whatsapp ? " checked" : "") + " /> Ese teléfono tiene WhatsApp</label>" +
      '<label class="f full"><span>Resumen</span><textarea name="notas" rows="8" placeholder="Qué hace, tipo de clientes, por qué encaja, comisión acordada…">' + esc(r.notas || "") + "</textarea></label>" +
      '<div class="d-actions"><button class="btn primary" type="submit">' + (r.id ? "Guardar" : "Añadir") + "</button>" +
      (r.id ? '<button class="btn danger" type="button" data-act="ref-del">Eliminar</button>' : "") + "</div>" +
      (r.id ? '<h3>Notas</h3><label class="f full"><span>Nueva nota</span><textarea name="nota" rows="2" placeholder="Llamada, lo que te ha dicho, siguiente paso…"></textarea></label>' +
        '<div class="d-actions"><button class="btn ghost sm" type="submit">Añadir nota</button></div>' +
        (notas.length ? actList(notas) : '<p class="muted small">Aún no hay notas.</p>') : "") +
      (movs.length ? '<details class="ref-movs"><summary>Movimientos (' + movs.length + ")</summary>" + actList(movs) + "</details>" : "") +
      "</form>";
    showDrawer();
    if (!r.id) setTimeout(function () { var a = $("#ref-form [name=agencia]"); if (a) a.focus(); }, 60);
  }

  /* ---------- Modo claro / oscuro ---------- */
  function setTheme(t, silent) {
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("crm_theme", t); } catch (e) {}
    $$(".theme-label").forEach(function (x) { x.textContent = t === "dark" ? "Modo claro" : "Modo oscuro"; });
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t === "dark" ? "#0d1420" : "#ffffff";
    if (!silent) toast(t === "dark" ? "Modo oscuro activado" : "Modo claro activado");
  }
  setTheme(document.documentElement.getAttribute("data-theme") || "light", true);

  /* ---------- Modo invitado (solo lectura) ---------- */
  // Acciones que cambian datos: en modo invitado se ocultan y no hacen nada.
  var GUEST_BLOCK = ["new", "settings", "delete", "customer", "opportunity", "qualified", "doc-del", "ev-color", "ev-open", "folder-new", "folder-del",
    "mail-send", "batch-send", "smtp-test", "tpl-del", "tpl-edit", "tpl-new", "sale-del", "sale-new", "pros-del", "pros-edit", "pros-import", "pros-lead",
    "pros-new", "pros-wa", "pros-mail", "color-add", "color-del", "feed-reset", "ref-new", "ref-import", "ref-del"];
  // Campos que sí se pueden usar: buscar, filtrar y ordenar.
  var GUEST_OK = ".toolbar input, .toolbar select, .search, .sort-by select, #pick-form *, .pick-filters *, [data-guest-ok]";
  function guestLock(root) {
    $$("input, select, textarea", root || document).forEach(function (x) {
      if (x.matches(GUEST_OK) || x.type === "hidden" || x.disabled) return;
      if (x.tagName === "TEXTAREA" || (x.tagName === "INPUT" && !/^(checkbox|radio|file|date|color)$/.test(x.type))) x.readOnly = true;
      else x.disabled = true;
    });
  }
  function userBadge(label, title) {
    var top = $(".top-actions");
    if (top) top.insertAdjacentHTML("afterbegin", '<span class="guest-badge" title="' + esc(title) + '">' + esc(label) + '</span><form method="post" class="guest-out"><input type="hidden" name="form" value="logout" /><button class="btn ghost sm" type="submit">Salir</button></form>');
  }
  // Usuario que puede editar: todo menos Ajustes y enviar correos desde el buzón de Pascual
  function userMode() {
    if (document.body.classList.contains("is-user")) return;
    document.body.classList.add("is-user");
    userBadge("👤 " + S.usuario.nombre, "Has entrado con tu acceso");
    var style = document.createElement("style");
    // Puede enviar correos (desde el buzón de Ajustes) si su acceso permite editar; Ajustes y la prueba, nunca
    style.textContent = ".is-user [data-act=settings],.is-user [data-act=smtp-test]" + (S.usuario.editar ? "" : ",.is-user [data-act=mail-send],.is-user [data-act=batch-send],.is-user [data-act=batch-all]") + "{display:none !important}";
    document.head.appendChild(style);
  }
  function guestMode(label) {
    if (document.body.classList.contains("is-guest")) return;
    document.body.classList.add("is-guest");
    userBadge(label || "👁 Invitado · solo lectura", "Puedes verlo, pero no modificar nada");
    var style = document.createElement("style");
    style.textContent = GUEST_BLOCK.map(function (a) { return '.is-guest [data-act="' + a + '"]'; }).join(",") +
      ",.is-guest #dropzone,.is-guest .lead-docs label.btn,.is-guest .drawer .d-actions .btn.primary,.is-guest .drawer .d-actions .btn.danger,.is-guest .set-form,.is-guest #pros-import-form{display:none !important}";
    document.head.appendChild(style);
    guestLock();
    new MutationObserver(function () { guestLock(); }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-act]");
      if (!b && e.target.closest && e.target.closest(".seg[data-stage]")) b = { getAttribute: function () { return "new"; } }; // cambiar etapa
      if (b && GUEST_BLOCK.indexOf(b.getAttribute("data-act")) > -1) { e.preventDefault(); e.stopPropagation(); toast("Acceso de solo lectura", true); }
    }, true);
    document.addEventListener("submit", function (e) {
      if (e.target.getAttribute("method") === "post") return; // cerrar sesión
      e.preventDefault(); e.stopPropagation(); toast("Acceso de solo lectura", true);
    }, true);
    ["dragstart", "drop"].forEach(function (ev) { document.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); }, true); });
  }

  /* ---------- Búsquedas potenciales ---------- */
  var PROS_ESTADOS = { pendiente: "Pendiente", contactado: "Contactado", respondio: "Respondió", descartado: "Descartado" };
  var CLAUDE_PROMPT = [
    "Estoy en LinkedIn. Busca hasta 10 perfiles de posibles clientes para mi asesoría de inversión inmobiliaria en Dubái: empresarios o inversores inmobiliarios que vivan o trabajen en países del Golfo (Emiratos Árabes Unidos, Arabia Saudí, Qatar, Kuwait, Baréin u Omán) y que hablen español.",
    "",
    "Para cada perfil:",
    "1. Lee su perfil público: cargo, empresa, trayectoria, publicaciones recientes e intereses.",
    "2. Escribe un resumen breve (3 a 5 líneas) de a qué se dedica y qué le puede interesar.",
    "3. Apunta su teléfono y su email solo si aparecen públicamente en su perfil o en su información de contacto. Si no aparecen, déjalos vacíos: no los inventes ni los deduzcas.",
    "   Da prioridad a los perfiles que tengan teléfono o email públicos, pero no descartes al resto: también se les puede escribir por LinkedIn.",
    "4. Escribe un mensaje personalizado en español, de 3 a 5 frases, cercano y natural, para abrir una conversación genuina a partir de algo concreto de su perfil. No vendas nada ni hables de inversiones o propiedades de primeras. Termina con una pregunta abierta y firma como Pascual.",
    "",
    "No envíes mensajes ni solicitudes de conexión: solo investiga.",
    "",
    "Al terminar, dame el resultado solo como JSON (una lista) con estas claves: nombre, cargo, empresa, pais, ciudad, linkedin (URL del perfil), telefono, email, resumen, mensaje, asunto (un asunto corto por si le escribo por email).",
    "",
    "Después abre mi CRM en " + location.origin + "/crm/#busquedas, pulsa «Importar de Claude», pega el JSON y pulsa «Importar»."
  ].join("\n");

  var CLAUDE_PROMPT_IG = [
    "Estoy en Instagram. Busca hasta 10 perfiles de posibles clientes para mi asesoría de inversión inmobiliaria en Dubái: empresarios o inversores que vivan o trabajen en países del Golfo (Emiratos Árabes Unidos, Arabia Saudí, Qatar, Kuwait, Baréin u Omán) y que hablen español.",
    "",
    "Para encontrarlos, mira hashtags y ubicaciones como #españolesendubai, #españolesenqatar, #latinosendubai, #emprendedoresdubai, #dubaibusiness o #dubaiinvestment; cuentas de comunidades de españoles y latinos en el Golfo; y quién comenta o sigue a cuentas del sector. Descarta cuentas de agencias inmobiliarias, influencers de viajes y perfiles sin actividad.",
    "",
    "Para cada perfil:",
    "1. Lee su biografía, su enlace y sus publicaciones recientes: a qué se dedica, dónde vive y qué le interesa.",
    "2. Escribe un resumen breve (3 a 5 líneas) de a qué se dedica y qué le puede interesar.",
    "3. Apunta su teléfono, su WhatsApp y su email solo si aparecen públicamente en su biografía, en su enlace o en los botones de contacto. Si no aparecen, déjalos vacíos: no los inventes ni los deduzcas.",
    "   Da prioridad a los perfiles que tengan teléfono o email públicos, pero no descartes al resto: también se les puede escribir por mensaje directo.",
    "4. Escribe un mensaje personalizado en español, corto (2 a 4 frases), cercano y natural, a partir de algo concreto de una publicación suya o de su perfil. No vendas nada ni hables de inversiones o propiedades de primeras. Termina con una pregunta abierta y firma como Pascual.",
    "",
    "No envíes mensajes, no sigas a nadie y no des «me gusta»: solo investiga. Ve con calma entre perfil y perfil.",
    "",
    "Al terminar, dame el resultado solo como JSON (una lista) con estas claves: red (pon \"instagram\"), nombre, usuario (con @), instagram (URL del perfil), cargo, empresa, pais, ciudad, telefono, email, resumen, mensaje, asunto (un asunto corto por si le escribo por email).",
    "",
    "Después abre mi CRM en " + location.origin + "/crm/#busquedas, pulsa «Importar de Claude», pega el JSON y pulsa «Importar»."
  ].join("\n");
  function redOf(p) { return p.red === "instagram" ? "instagram" : "linkedin"; }
  var RED_NOMBRE = { linkedin: "LinkedIn", instagram: "Instagram" };

  function loadPros() {
    return api("prospects").then(function (j) { S.pros = j.prospectos || []; return S.pros; });
  }
  function prosReach(p) { return !!(waLink(p.telefono) || p.email); }
  function prosById(id) { return (S.pros || []).filter(function (p) { return p.id === id; })[0]; }
  function gmailLink(p, msg) {
    return "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(p.email) + "&su=" + encodeURIComponent(p.asunto || ("Hola " + String(p.nombre || "").split(" ")[0])) + "&body=" + encodeURIComponent(msg);
  }
  function copyText(txt, okMsg) {
    var ok = function () { toast(okMsg); };
    var fb = function () {
      var ta = document.createElement("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;left:-9999px"; document.body.appendChild(ta); ta.select();
      var done = false; try { done = document.execCommand("copy"); } catch (err) {} document.body.removeChild(ta);
      if (done) ok(); else toast("No se pudo copiar", true);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(ok, fb); else fb();
  }

  function prosCard(p) {
    var wa = waLink(p.telefono), est = p.estado || "pendiente";
    var sub = [p.cargo, p.empresa].filter(Boolean).join(" · ");
    var where = [p.ciudad, p.pais].filter(Boolean).join(", ");
    return '<article class="pros" data-pros="' + esc(p.id) + '">' +
      '<header class="pros-h"><span class="avatar">' + esc(initials(p)) + '</span><div class="pros-who"><b><span class="red-dot red-' + redOf(p) + '" title="Encontrado en ' + RED_NOMBRE[redOf(p)] + '">' + (redOf(p) === "instagram" ? "IG" : "in") + "</span> " + esc(up(p.nombre)) + (prosReach(p) ? "" : ' <span class="pill li-only red-' + redOf(p) + '" title="Sin teléfono ni email: escríbele por ' + RED_NOMBRE[redOf(p)] + '">Solo ' + RED_NOMBRE[redOf(p)] + "</span>") + "</b>" +
      (sub || p.usuario ? "<small>" + esc([p.usuario, sub].filter(Boolean).join(" · ")) + "</small>" : "") +
      '<small class="muted">' + esc([where, "añadido " + fmtDate(p.creado)].filter(Boolean).join(" · ")) + (p.contactado ? " · contactado " + fmtDate(p.contactado) : "") + "</small></div>" +
      '<select class="pros-estado st-' + esc(est) + '" aria-label="Estado">' + Object.keys(PROS_ESTADOS).map(function (k) {
        return '<option value="' + k + '"' + (k === est ? " selected" : "") + ">" + PROS_ESTADOS[k] + "</option>";
      }).join("") + "</select></header>" +
      '<div class="pros-sec"><span class="pros-l">Resumen</span><p class="pros-sum">' + (p.resumen ? esc(p.resumen) : '<span class="muted">Sin resumen.</span>') + "</p>" +
      '<p class="pros-data">' +
      (p.telefono ? "<span>📞 " + esc(p.telefono) + "</span>" : '<span class="muted">Sin teléfono</span>') +
      (p.email ? "<span>✉ " + esc(p.email) + "</span>" : '<span class="muted">Sin email</span>') +
      (p.linkedin ? '<a href="' + esc(p.linkedin) + '" target="_blank" rel="noopener">Ver en LinkedIn ↗</a>' : "") +
      (p.instagram ? '<a href="' + esc(p.instagram) + '" target="_blank" rel="noopener">Ver en Instagram ↗</a>' : "") + "</p></div>" +
      '<div class="pros-sec"><label class="pros-l" for="pm-' + esc(p.id) + '">Mensaje para abrir conversación</label>' +
      '<textarea class="pros-msg" id="pm-' + esc(p.id) + '" rows="5">' + esc(p.mensaje || "") + "</textarea></div>" +
      '<footer class="pros-acts">' +
      (wa ? '<a class="btn wa sm" data-act="pros-wa" href="' + esc(wa) + '" target="_blank" rel="noopener">Enviar por WhatsApp</a>' : "") +
      (p.email ? '<a class="btn primary sm" data-act="pros-mail" href="#" target="_blank" rel="noopener">Enviar por email</a>' : "") +
      '<button type="button" class="btn ghost sm" data-act="pros-copy">Copiar mensaje</button>' +
      '<span class="pros-more">' +
      (p.lead ? '<button type="button" class="btn ghost sm" data-act="pros-open-lead">Ver en Contactos</button>' : '<button type="button" class="btn ghost sm" data-act="pros-lead">Pasar a Contactos</button>') +
      '<button type="button" class="btn ghost sm" data-act="pros-edit">Editar</button>' +
      '<button type="button" class="btn icon sm danger" data-act="pros-del" aria-label="Borrar" title="Borrar">✕</button></span>' +
      "</footer></article>";
  }

  function renderPros() {
    if (!S.pros) {
      $("#main").innerHTML = '<p class="muted">Cargando búsquedas…</p>';
      loadPros().then(function () { if (S.page === "busquedas") renderPros(); }).catch(function (e) { toast(e.message, true); });
      return;
    }
    var f = S.prosEstado || "", q = (S.prosQ || "").toLowerCase().trim();
    var count = function (k) { return S.pros.filter(function (p) { return (p.estado || "pendiente") === k; }).length; };
    var list = S.pros.filter(function (p) {
      if (f && (p.estado || "pendiente") !== f) return false;
      if (!f && p.estado === "descartado") return false;
      if (S.prosCanal === "si" && !prosReach(p)) return false;
      if (S.prosCanal === "no" && prosReach(p)) return false;
      if (S.prosRed && redOf(p) !== S.prosRed) return false;
      return !q || [p.nombre, p.cargo, p.empresa, p.pais, p.ciudad, p.resumen, p.usuario].join(" ").toLowerCase().indexOf(q) > -1;
    }).sort(function (a, b) { return (prosReach(b) ? 1 : 0) - (prosReach(a) ? 1 : 0); });
    var activos = S.pros.filter(function (p) { return p.estado !== "descartado"; });
    var nReach = activos.filter(prosReach).length;
    $("#main").innerHTML =
      '<section class="pros-intro panel"><div><h3>Clientes potenciales encontrados con Claude</h3>' +
      '<p class="muted small">1. Copia las instrucciones de LinkedIn o de Instagram. 2. Entra en esa red, abre Claude en Chrome y pégaselas. 3. Claude investiga, te prepara un resumen y un mensaje por persona y lo importa aquí.</p></div>' +
      '<div class="pros-btns"><button type="button" class="btn primary" data-act="pros-prompt">Instrucciones para LinkedIn</button>' +
      '<button type="button" class="btn primary" data-act="pros-prompt-ig">Instrucciones para Instagram</button>' +
      '<button type="button" class="btn ghost" data-act="pros-import">Importar de Claude</button>' +
      '<button type="button" class="btn ghost" data-act="pros-new">+ Añadir a mano</button></div></section>' +
      (S.prosImport ? '<form id="pros-import-form" class="panel pros-import"><label class="f"><span>Pega aquí lo que te ha dado Claude</span>' +
        '<textarea name="json" rows="8" placeholder=\'[{"nombre": "…", "cargo": "…", "resumen": "…", "mensaje": "…"}]\'></textarea></label>' +
        '<div class="d-actions"><button class="btn primary" type="submit">Importar</button><button class="btn ghost" type="button" data-act="pros-import">Cancelar</button></div></form>' : "") +
      '<nav class="toolbar"><input class="search" id="pros-q" type="search" placeholder="Buscar nombre, empresa, país…" value="' + esc(S.prosQ || "") + '" />' +
      '<label class="sort-by"><span>Estado:</span><select id="pros-f"><option value="">Activos (' + (S.pros.length - count("descartado")) + ")</option>" +
      Object.keys(PROS_ESTADOS).map(function (k) { return '<option value="' + k + '"' + (k === f ? " selected" : "") + ">" + PROS_ESTADOS[k] + " (" + count(k) + ")</option>"; }).join("") +
      "</select></label>" +
      '<label class="sort-by"><span>Contacto:</span><select id="pros-c"><option value="">Todos</option>' +
      '<option value="si"' + (S.prosCanal === "si" ? " selected" : "") + ">Con teléfono o email (" + nReach + ")</option>" +
      '<option value="no"' + (S.prosCanal === "no" ? " selected" : "") + ">Solo red social (" + (activos.length - nReach) + ")</option></select></label>" +
      '<label class="sort-by"><span>Red:</span><select id="pros-r"><option value="">Todas</option>' + ["linkedin", "instagram"].map(function (k) {
        return '<option value="' + k + '"' + (S.prosRed === k ? " selected" : "") + ">" + RED_NOMBRE[k] + " (" + activos.filter(function (p) { return redOf(p) === k; }).length + ")</option>";
      }).join("") + "</select></label></nav>" +
      '<div id="pros-list" class="pros-list">' + (list.length ? list.map(prosCard).join("") :
        '<p class="empty big">' + (S.pros.length ? "No hay búsquedas con este filtro." : "Aún no hay búsquedas. Copia las instrucciones y pídele a Claude que busque en LinkedIn.") + "</p>") + "</div>";
  }

  // Lee lo que pega el usuario: JSON (lista u objeto), aunque venga con texto o ``` alrededor.
  function parseProsJson(txt) {
    txt = String(txt || "").replace(/```(json)?/gi, "").trim();
    var a = txt.indexOf("["), b = txt.lastIndexOf("]");
    var tryParse = function (s) { try { return JSON.parse(s); } catch (e) { return null; } };
    var out = a > -1 && b > a ? tryParse(txt.slice(a, b + 1)) : null;
    if (!out) { var c = txt.indexOf("{"), d = txt.lastIndexOf("}"); out = c > -1 && d > c ? tryParse(txt.slice(c, d + 1)) : null; }
    if (out && !Array.isArray(out)) out = Array.isArray(out.perfiles) ? out.perfiles : Array.isArray(out.prospectos) ? out.prospectos : [out];
    return out;
  }

  function saveProsField(id, patch, via) {
    return api("prospect_save", { id: id, p: patch, via: via || "" }).then(function (j) { S.pros = j.prospectos; return j; });
  }

  function openPros(id) {
    var p = id ? prosById(id) : null;
    if (id && !p) return;
    p = p || {};
    S.open = "_p" + (p.id || "new");
    S.dirty = false;
    var ta = function (name, label, rows, ph) { return '<label class="f full"><span>' + label + '</span><textarea name="' + name + '" rows="' + rows + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + ">" + esc(p[name] || "") + "</textarea></label>"; };
    $(".drawer-panel").innerHTML =
      '<form id="pros-form" autocomplete="off"><input type="hidden" name="pid" value="' + esc(p.id || "") + '" />' +
      '<header class="d-head"><div><h2 id="d-title">' + (p.id ? esc(up(p.nombre)) : "Nueva búsqueda") + "</h2></div>" +
      '<button type="button" class="btn icon" data-close aria-label="Cerrar">✕</button></header>' +
      '<div class="grid">' + field("nombre", "Nombre y apellidos", p.nombre) + field("cargo", "Cargo", p.cargo) +
      field("empresa", "Empresa", p.empresa) + field("pais", "País", p.pais) + field("ciudad", "Ciudad", p.ciudad) +
      '<label class="f"><span>Encontrado en</span><select name="red">' + ["linkedin", "instagram"].map(function (k) { return '<option value="' + k + '"' + (redOf(p) === k ? " selected" : "") + ">" + RED_NOMBRE[k] + "</option>"; }).join("") + "</select></label>" +
      field("usuario", "Usuario de Instagram (@)", p.usuario) + field("instagram", "Perfil de Instagram (URL)", p.instagram) +
      field("linkedin", "Perfil de LinkedIn (URL)", p.linkedin) + field("telefono", "Teléfono (con prefijo)", p.telefono, "tel") + field("email", "Email", p.email, "email") + "</div>" +
      ta("resumen", "Resumen", 5, "A qué se dedica, qué le puede interesar…") +
      field("asunto", "Asunto (si le escribes por email)", p.asunto) +
      ta("mensaje", "Mensaje para abrir conversación", 6) +
      ta("notas", "Notas", 3) +
      '<div class="d-actions"><button class="btn primary" type="submit">' + (p.id ? "Guardar" : "Añadir") + "</button></div></form>";
    showDrawer();
  }

  /* ---------- Eventos ---------- */
  window.addEventListener("hashchange", function () { go(location.hash.slice(1)); });

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.closest(".ev-pick")) $$(".ev-menu").forEach(function (m) { m.hidden = true; });
    if (t.closest("[data-close]")) { closeDrawer(); return; }
    var act = t.closest("[data-act]");
    if (act) {
      var a = act.getAttribute("data-act");
      if (a === "user-edit") { var uli = act.closest("[data-user]"); S.userEdit = uli && S.userEdit !== uli.getAttribute("data-user") ? uli.getAttribute("data-user") : ""; openSettings(); return; }
      if (a === "user-del") {
        var uid = act.closest("[data-user]").getAttribute("data-user"), un = (S.usuarios.filter(function (u) { return u.id === uid; })[0] || {}).nombre;
        if (confirm("¿Quitar el acceso de " + un + "? Si está dentro, saldrá del CRM.")) {
          api("settings", { user_del: uid }).then(function (j) { S.csrf = j.csrf || S.csrf; S.usuarios = j.usuarios || []; openSettings(); toast("Acceso de " + un + " quitado"); }, function (err) { toast(err.message, true); });
        }
        return;
      }
      if (a === "agencia-flush") {
        act.disabled = true; act.textContent = "Enviando…";
        api("agencia_flush", {}).then(function (k) { S.agencia.cola = k.cola; S.agencia.ultimo = k.ultimo || S.agencia.ultimo; openSettings(); toast(k.cola ? "Siguen " + k.cola + " pendientes: el CRM de la agencia no responde" : k.enviados ? "Pendientes enviados" : "No había nada pendiente"); }, function (err) { toast(err.message, true); openSettings(); });
        return;
      }
      if (a === "agencia-off" && confirm("¿Desconectar del CRM de la agencia? Tus formularios seguirán entrando aquí, pero dejarán de reenviarse.")) {
        api("settings", { agencia_off: 1 }).then(function (j) { S.csrf = j.csrf || S.csrf; S.agencia = { on: false, cola: 0 }; openSettings(); toast("Desconectado del CRM de la agencia"); }, function (err) { toast(err.message, true); });
        return;
      }
      if (a === "sc-metric") { S.scMetric = act.getAttribute("data-m"); var scEl = $(".sales-chart"); scEl.outerHTML = salesChartHtml(); return; }
      if (a === "theme") { setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"); return; }
      if (a === "new") openLead(null);
      if (a === "ref-prompt") { var city = ($("#ref-city") || {}).value || ""; S.refCity = city.trim(); copyText(refPrompt(S.refCity), "Instrucciones copiadas. Pégaselas a Claude en Chrome con Google Maps abierto."); return; }
      if (a === "ref-import") { S.refImport = !S.refImport; renderRefs(); if (S.refImport) $("#ref-import-form textarea").focus(); return; }
      if (a === "ref-new") { openRef(null); return; }
      if (a === "ref-del") {
        var rid = $("#ref-form [name=rid]").value, rr = refById(rid);
        if (rr && confirm("¿Eliminar «" + rr.agencia + "» de Colaboradores?")) api("ref_delete", { id: rid }).then(function (j) { S.refs = j.referidores; closeDrawer(true); renderRefs(); toast("Eliminada"); }, function (err) { toast(err.message, true); });
        return;
      }
      if (a === "ref-mail") {
        // Abre Correo con la plantilla de colaboradores y la agencia ya puesta en «Para» ({agencia} se rellena sola)
        var r3 = refById($("#ref-form [name=rid]").value);
        if (!r3 || !r3.email) return;
        if (S.dirty && !confirm("Tienes cambios sin guardar. ¿Ir a Correo igualmente?")) return;
        closeDrawer(true);
        (S.tpls ? Promise.resolve() : api("templates").then(function (j) { S.tpls = j.plantillas; })).then(function () {
          var tp = colabTpl(r3);
          S.mail.to = r3.agencia + " <" + r3.email.toLowerCase() + ">"; S.mail.boletin = false; S.mail.lista = []; S.mail.hechos = {};
          if (tp) { S.mail.tpl = tp.id; S.mail.asunto = tp.asunto; S.mail.cuerpo = tp.cuerpo; S.mail.imagen = tp.imagen || ""; S.mail.boton = !!tp.boton; S.mail.simple = !!tp.simple; }
          else { S.mail.tpl = ""; S.mail.asunto = ""; S.mail.cuerpo = ""; S.mail.imagen = ""; S.mail.boton = false; S.mail.simple = true; }
          if (location.hash === "#correo") go("correo"); else location.hash = "#correo";
          if (!tp) toast((r3.etapa === "recordatorio" ? "Ya se le enviaron los dos correos. Si quieres escribirle otra vez, " : "") + "elige la plantilla a la izquierda", true);
        }, function (err) { toast(err.message, true); });
        return;
      }
      if (a === "ref-wa") {
        // Anota el WhatsApp en la ficha (las columnas de correos solo avanzan al enviar un correo)
        var rid2 = $("#ref-form [name=rid]").value, r2 = refById(rid2);
        if (r2) saveRef(rid2, { nota: "WhatsApp abierto" }).then(function () { if (S.page === "referidores") renderRefs(); if (S.open === "_r" + rid2 && !S.dirty) openRef(rid2); }, function () {});
        return;
      }
      if (a === "guest-off" && confirm("¿Quitar el acceso de invitado? Quien esté dentro como invitado saldrá del CRM.")) {
        api("settings", { guest_off: 1 }).then(function (j) { S.csrf = j.csrf || S.csrf; S.guestOn = false; openSettings(); toast("Acceso de invitado quitado"); }, function (err) { toast(err.message, true); });
        return;
      }
      if (a === "pros-prompt") { copyText(CLAUDE_PROMPT, "Instrucciones copiadas. Pégaselas a Claude en Chrome estando en LinkedIn."); return; }
      if (a === "pros-prompt-ig") { copyText(CLAUDE_PROMPT_IG, "Instrucciones copiadas. Pégaselas a Claude en Chrome estando en Instagram."); return; }
      if (a === "pros-import") { S.prosImport = !S.prosImport; renderPros(); if (S.prosImport) $("#pros-import-form textarea").focus(); return; }
      if (a === "pros-new") { openPros(null); return; }
      if (a.indexOf("pros-") === 0 && act.closest("[data-pros]")) {
        var card = act.closest("[data-pros]"), pid = card.getAttribute("data-pros"), pr = prosById(pid), msg = $(".pros-msg", card).value;
        if (a === "pros-edit") openPros(pid);
        if (a === "pros-copy") copyText(msg, "Mensaje copiado");
        if (a === "pros-wa" || a === "pros-mail") {
          if (a === "pros-wa") act.href = waLink(pr.telefono) + "?text=" + encodeURIComponent(msg);
          else act.href = gmailLink(pr, msg);
          var patch = { mensaje: msg };
          if ((pr.estado || "pendiente") === "pendiente") patch.estado = "contactado";
          saveProsField(pid, patch, a === "pros-wa" ? "whatsapp" : "email").then(function () { if (S.page === "busquedas") renderPros(); }, function (err) { toast(err.message, true); });
          return; // deja que el enlace se abra
        }
        if (a === "pros-del" && confirm("¿Borrar a " + up(pr.nombre) + " de Búsquedas potenciales?")) {
          api("prospect_delete", { id: pid }).then(function (j) { S.pros = j.prospectos; renderPros(); toast("Borrado"); }, function (err) { toast(err.message, true); });
        }
        if (a === "pros-lead") {
          api("prospect_lead", { id: pid }).then(function (j) { S.pros = j.prospectos; S.leads = j.leads; renderPros(); toast("Añadido a Contactos con origen " + oName(redOf(pr) === "instagram" ? "Meta" : "Directo")); }, function (err) { toast(err.message, true); });
        }
        if (a === "pros-open-lead") { location.hash = "contactos"; setTimeout(function () { openLead(pr.lead); }, 50); }
        e.preventDefault();
        return;
      }
      if (a === "doc-dir") { S.docDir = S.docDir === "asc" ? "desc" : "asc"; renderDocs(); return; }
      if (a === "folder") { S.carpeta = act.getAttribute("data-folder"); renderDocs(); }
      if (a === "folder-new") { S.newFolder = true; renderDocs(); $("#folder-form [name=nombre]").focus(); }
      if (a === "folder-cancel") { S.newFolder = false; renderDocs(); }
      if (a === "folder-del" && confirm("¿Eliminar la carpeta «" + S.carpeta + "»? Sus documentos no se borran: pasan a «Sin carpeta».")) {
        var gone = S.carpeta;
        saveFolders(S.carpetas.filter(function (c) { return c !== gone; })).then(function () { S.carpeta = ""; renderDocs(); toast("Carpeta eliminada"); });
      }
      if (a === "sale-new") openSale(null, act.getAttribute("data-lead") || "");
      if (a === "sale-lead") { var sv = $("#sale-form [name=lead]").value; if (sv) openLead(sv); }
      if (a === "sale-del" && S.open && confirm("¿Eliminar esta venta? No se puede deshacer.")) {
        var sid = S.open.slice(2);
        api("sale_save", { id: sid, borrar: true }).then(function () {
          S.ventas = S.ventas.filter(function (v) { return v.id !== sid; });
          closeDrawer(true); render(); toast("Venta eliminada");
        }).catch(function (err) { toast(err.message, true); });
      }
      if (a === "fold") {
        var st = act.getAttribute("data-stage");
        if (S.plegadas[st]) delete S.plegadas[st]; else S.plegadas[st] = 1;
        try { localStorage.setItem("crm-plegadas", JSON.stringify(S.plegadas)); } catch (err) {}
        if (S.page === "ventas") renderSaleBoard(); else if (S.page === "referidores") renderRefs(); else renderBoard();
      }
      if (a === "dir") {
        S.dir = S.dir === "desc" ? "asc" : "desc";
        storeSort();
        var lbl = S.dir === "desc" ? "Descendente" : "Ascendente";
        act.textContent = S.dir === "desc" ? "↓" : "↑";
        act.setAttribute("aria-label", lbl); act.title = lbl;
        refreshResults();
      }
      if (a === "vista") {
        S.vista = act.getAttribute("data-v");
        try { localStorage.setItem("crm-vista", S.vista); } catch (err) {}
        renderContacts();
      }
      if (a === "settings") openSettings();
      if (a === "delete" && S.open && confirm("¿Eliminar este contacto y todo su historial? No se puede deshacer.")) {
        var id = S.open;
        api("delete", { id: id }).then(function () {
          S.leads = S.leads.filter(function (l) { return l.id !== id; });
          closeDrawer(true); render(); toast("Eliminado");
        }).catch(function (err) { toast(err.message, true); });
      }
      if (a === "senddoc-go") {
        var que = $("#sd-que").value, lid2 = S.open;
        if (!que) { toast("Elige qué quieres enviar", true); return; }
        act.disabled = true; act.textContent = "Enviando…";
        api("send_doc", { lead: lid2, que: que, mensaje: ($("#sd-msg").value || "").trim() }).then(function (j) {
          if (j.lead) S.leads = S.leads.map(function (x) { return x.id === j.lead.id ? j.lead : x; });
          if (!S.dirty) openLead(lid2); else { var sl2 = $("#send-doc-slot"); if (sl2) sl2.innerHTML = ""; }
          toast("Enviado por email");
        }, function (err) { act.disabled = false; act.textContent = "Enviar"; toast(err.message, true); load(true); });
        return;
      }
      if (a === "lead-senddoc") {
        var slot = $("#send-doc-slot"), lid = S.open;
        if (!slot) return;
        if (slot.innerHTML) { slot.innerHTML = ""; return; }
        var paint = function () { var ld = leadById(lid), sl = $("#send-doc-slot"); if (ld && sl && S.open === lid) { sl.innerHTML = sendDocPanel(ld); var se = $("#sd-que"); if (se) se.focus(); } };
        if (S.docs) paint(); else { slot.innerHTML = '<p class="muted small">Cargando documentos…</p>'; loadDocs().then(paint, function () { S.docs = []; paint(); }); }
        return;
      }
      if (a === "lead-mail") {
        var l = leadById(S.open);
        S.mail.to = (l.nombre ? l.nombre + " " : "") + "<" + l.email + ">";
        S.mail.boletin = false;
        closeDrawer(true);
        location.hash = "correo";
        if (S.page === "correo") renderMail();
      }
      if (a === "mail-design") { copyDesign(); return; }
      if (a === "ev-open") {
        var menu = act.nextElementSibling, open = menu.hidden;
        $$(".ev-menu").forEach(function (m) { m.hidden = true; });
        $$(".ev-cur").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
        menu.hidden = !open; act.setAttribute("aria-expanded", String(open));
        return;
      }
      if (a === "ev-color") {
        var serie = act.closest("[data-serie]").getAttribute("data-serie"), col = act.getAttribute("data-c");
        S.evcol = S.evcol || {};
        if (col) S.evcol[serie] = col; else delete S.evcol[serie];
        renderCalendar();
        api("ev_color", { serie: serie, color: col }).then(function (j) { S.evcol = j.evcolores || {}; toast(col ? "Color cambiado (también en sus repeticiones)" : "Color automático"); }, function (err) { toast(err.message, true); });
        return;
      }
      if (a === "color-add") { $("#color-rules").insertAdjacentHTML("beforeend", colorRuleRow({ p: "", c: "morado" })); $("#color-rules li:last-child .cr-p").focus(); return; }
      if (a === "color-del") { var rli = act.closest("li"); rli.parentNode.removeChild(rli); S.dirty = true; return; }
      if (a === "feed-copy") {
        var fu = $("#feed-url");
        var fok = function () { toast("Dirección copiada. Pégala en Google Calendar → Otros calendarios → + → Desde URL."); };
        if (navigator.clipboard) navigator.clipboard.writeText(fu.value).then(fok, function () { fu.select(); document.execCommand("copy"); fok(); });
        else { fu.select(); document.execCommand("copy"); fok(); }
        return;
      }
      if (a === "feed-reset" && confirm("¿Generar una dirección nueva? La antigua dejará de funcionar y tendrás que volver a añadirla en Google Calendar.")) {
        api("settings", { feed_reset: 1 }).then(function (j) { S.csrf = j.csrf || S.csrf; S.feed = j.feed; openSettings(); toast("Dirección nueva creada. Vuelve a añadirla en Google Calendar."); }, function (err) { toast(err.message, true); });
        return;
      }
      if (a === "copy-emails") {
        var mails = [];
        filtered().forEach(function (l) { var m = (l.email || "").trim(); if (m && mails.indexOf(m) < 0) mails.push(m); });
        if (!mails.length) { toast("Ningún contacto de esta lista tiene email", true); return; }
        var txt = mails.join(", ");
        var okc = function () { toast(mails.length + " emails copiados. Pégalos en «CCO» de Gmail, no en «Para»."); };
        var fb = function () {
          var ta = document.createElement("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;left:-9999px"; document.body.appendChild(ta); ta.select();
          var ok = false; try { ok = document.execCommand("copy"); } catch (err) {} ta.remove();
          if (ok) okc(); else toast("No se pudo copiar", true);
        };
        if (navigator.clipboard) navigator.clipboard.writeText(txt).then(okc, fb); else fb();
        return;
      }
      if (a === "smtp-test") {
        act.disabled = true;
        api("mail_send", { to: "yo", asunto: "Prueba del CRM", html: '<p style="font-family:Helvetica,Arial,sans-serif">Si lees esto, el CRM ya envía correos desde tu buzón. ✅</p>', texto: "Si lees esto, el CRM ya envía correos desde tu buzón." })
          .then(function () { toast("Prueba enviada a " + S.smtp + ". Mira tu bandeja de entrada."); }, function (err) { toast(err.message, true); })
          .then(function () { act.disabled = false; });
        return;
      }
      if (a === "mail-send") {
        if (!mailTarget().email) { toast("Indica a quién va el correo", true); return; }
        act.disabled = true; act.textContent = "Enviando…";
        sendNow().then(function (em) { toast("Enviado a " + em); render(); }, function (err) { toast(err.message, true); act.disabled = false; act.textContent = "Enviar ahora"; });
        return;
      }
      if (a === "batch-send") {
        var es = batchRow(act);
        act.disabled = true; act.textContent = "Enviando…";
        sendNow(es).then(function () { markSent(es); act.textContent = "Enviar"; act.disabled = false; toast("Enviado a " + es); }, function (err) { toast(err.message, true); act.disabled = false; act.textContent = "Enviar"; });
        return;
      }
      if (a === "batch-all") {
        var pend = S.mail.lista.filter(function (x) { return S.mail.hechos[x] !== "sent"; });
        if (!pend.length) { toast("Ya se han enviado todos"); return; }
        // Entre correo y correo espera 45–90 s al azar: muchos correos iguales seguidos es una señal de spam
        var mins = Math.ceil(pend.length * 67 / 60);
        if (!confirm("¿Enviar el correo a " + pend.length + " contactos, uno a uno?" + (pend.length > 1 ? "\n\nPara que no lleguen a spam, se envían espaciados (uno cada minuto, más o menos): tardará unos " + mins + " min. Deja esta pestaña abierta." : ""))) return;
        act.disabled = true;
        var okN = 0, fail = 0;
        var pause = function () {
          return new Promise(function (r) {
            var left = 45 + Math.floor(Math.random() * 46);
            var tick = function () { if (left <= 0) return r(); act.textContent = "Siguiente en " + left + " s · " + (okN + fail) + " de " + pend.length; left--; setTimeout(tick, 1000); };
            tick();
          });
        };
        pend.reduce(function (p, em, i) {
          return p.then(function () { return i ? pause() : null; }).then(function () {
            act.textContent = "Enviando " + (okN + fail + 1) + " de " + pend.length + "…";
            return sendNow(em).then(function () { okN++; markSent(em); }, function (err) { fail++; toast(em + ": " + err.message, true); });
          });
        }, Promise.resolve()).then(function () {
          act.disabled = false; act.textContent = "Enviar a todos (" + S.mail.lista.length + ")";
          toast(okN + " enviados" + (fail ? " · " + fail + " con error" : ""), !!fail);
        });
        return;
      }
      if (a === "to-add") {
        var raw = S.mail.to, mm = raw.match(/<([^>]+)>/), em1 = (mm ? mm[1] : raw).trim();
        if (!addRecipients([em1])) { toast("Escribe un email válido o elige un contacto", true); return; }
        S.mail.to = ""; renderMail(); return;
      }
      if (a === "to-pick") { openPicker(); return; }
      if (a === "batch-clear") { S.mail.lista = []; S.mail.hechos = {}; renderMail(); return; }
      if (a === "batch-remove") { var er = batchRow(act); S.mail.lista = S.mail.lista.filter(function (x) { return x !== er; }); renderMail(); return; }
      if (a === "batch-copy") { withRecipient(batchRow(act), copyDesign); return; }
      if (a === "batch-gmail") {
        var eg = batchRow(act);
        window.open(withRecipient(eg, function () { return composeUrl("gmail-blank"); }), "_blank", "noopener");
        withRecipient(eg, logMail);
        S.mail.hechos[eg] = true;
        var li2 = act.closest("li"); li2.classList.add("done"); $(".ok", li2).textContent = "✓ Abierto";
        var hd = $(".m-batch header b"); if (hd) hd.textContent = "Envío uno a uno · " + S.mail.lista.filter(function (x) { return S.mail.hechos[x]; }).length + " de " + S.mail.lista.length + " enviados";
        return;
      }
      if (a === "mail-gmail-blank") {
        if (!S.mail.boletin && !mailTarget().email) { toast("Indica a quién va el correo", true); return; }
        window.open(composeUrl("gmail-blank"), "_blank", "noopener");
        logMail();
        return;
      }
      if (a === "mail-gmail" || a === "mail-app" || a === "mail-copy") {
        if (!S.mail.boletin && !mailTarget().email) { toast("Indica a quién va el correo", true); return; }
        if (a === "mail-copy") {
          navigator.clipboard.writeText(composeUrl("text")).then(function () { toast("Texto copiado"); }, function () { toast("No se pudo copiar", true); });
          return;
        }
        if (a === "mail-gmail") window.open(composeUrl("gmail"), "_blank", "noopener");
        else location.href = composeUrl("app");
        logMail();
      }
      if (a === "tpl-new") openTemplate(null);
      if (a === "tpl-edit") openTemplate(act.getAttribute("data-id"));
      if (a === "tpl-del" && confirm("¿Eliminar esta plantilla?")) {
        api("tpl_save", { id: $("#tpl-form [name=id]").value, borrar: true }).then(function (j) { S.tpls = j.plantillas; closeDrawer(true); renderMail(); toast("Plantilla eliminada"); })
          .catch(function (err) { toast(err.message, true); });
      }
      if ((a === "cal-prev" || a === "cal-next") && S.calView === "semana") { S.day = ymd(addDays(parseDay(S.day || today()), a === "cal-next" ? 7 : -7)); renderCalendar(); }
      else if (a === "cal-prev" || a === "cal-next") { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + (a === "cal-next" ? 1 : -1), 1); renderCalendar(); }
      if (a === "cal-view") {
        S.calView = act.getAttribute("data-v");
        try { localStorage.setItem("crm-calvista", S.calView); } catch (err) {}
        if (S.calView === "mes" && S.day) S.month = new Date(parseDay(S.day).getFullYear(), parseDay(S.day).getMonth(), 1);
        renderCalendar();
      }
      if (a === "cal-today") { S.month = null; S.day = today(); renderCalendar(); }
      if (a === "cal-refresh") { S.cal = {}; S.calForce = true; renderCalendar(); toast("Leyendo tu Google Calendar…"); }
      if (a === "doc-del") {
        var li = act.closest("[data-doc]");
        if (confirm("¿Eliminar este documento? No se puede deshacer.")) {
          api("doc_update", { id: li.getAttribute("data-doc"), borrar: true }).then(function (j) {
            S.docs = j.docs; toast("Documento eliminado");
            if (S.page === "documentos") renderDocs();
            if (S.open && S.open.charAt(0) !== "_") renderLeadDocs(S.open);
          }).catch(function (err) { toast(err.message, true); });
        }
      }
      return;
    }
    var tpl = t.closest("[data-tpl]");
    if (tpl) {
      var tp = S.tpls.filter(function (x) { return x.id === tpl.getAttribute("data-tpl"); })[0];
      S.mail.tpl = tp.id; S.mail.asunto = tp.asunto; S.mail.cuerpo = tp.cuerpo;
      S.mail.imagen = tp.imagen || ""; S.mail.boton = !!tp.boton; S.mail.simple = !!tp.simple;
      renderMail();
      return;
    }
    var seg = t.closest(".seg[data-stage]");
    if (seg) {
      $$(".seg").forEach(function (b) { b.classList.toggle("is-on", b === seg); });
      $("#lead-form [name=etapa]").value = seg.getAttribute("data-stage");
      S.dirty = true;
      return;
    }
    var wkf = t.closest(".wk-ev[data-id]"); // seguimiento con hora en la vista semanal
    if (wkf) { openLead(wkf.getAttribute("data-id")); return; }
    var day = t.closest("[data-day]");
    if (day) {
      S.day = day.getAttribute("data-day");
      if (S.day.slice(0, 7) !== ymd(S.month).slice(0, 7)) S.month = new Date(parseDay(S.day).getFullYear(), parseDay(S.day).getMonth(), 1);
      renderCalendar();
      return;
    }
    var sale = t.closest("[data-sale]");
    if (sale) { openSale(sale.getAttribute("data-sale")); return; }
    var refc = t.closest("[data-ref]");
    if (refc) { openRef(refc.getAttribute("data-ref")); return; }
    var rst = t.closest("[data-rst]");
    if (rst && S.open && S.open.indexOf("_r") === 0) {
      var rid3 = S.open.slice(2), k = rst.getAttribute("data-rst");
      saveRef(rid3, { etapa: k }).then(function () { if (!S.dirty) openRef(rid3); else $$("[data-rst]").forEach(function (b) { b.classList.toggle("is-on", b === rst); }); if (S.page === "referidores") renderRefs(); toast("Etapa: " + REF_STAGES[k]); }, function (err) { toast(err.message, true); });
      return;
    }
    var row = t.closest(".card, tr[data-id], li[data-id], .wk-ev[data-id]");
    if (row && !t.closest("a")) openLead(row.getAttribute("data-id"));
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && S.open !== null) closeDrawer();
    if (e.key === "Enter" && e.target.id === "m-to" && e.target.value.trim()) { e.preventDefault(); var b2 = $("[data-act=to-add]"); if (b2) b2.click(); }
    if (e.key === "Enter" && e.target.matches && e.target.matches("[data-ref]")) openRef(e.target.getAttribute("data-ref"));
    else if (e.key === "Enter" && e.target.matches && e.target.matches("[data-sale]")) openSale(e.target.getAttribute("data-sale"));
    else if (e.key === "Enter" && e.target.matches && e.target.matches(".card, tr[data-id], li[data-id]")) openLead(e.target.getAttribute("data-id"));
  });

  document.addEventListener("submit", function (e) {
    var f = e.target, fid = f.getAttribute("id"); // no f.id: un campo name="id" lo taparía
    if (fid === "lead-form") { e.preventDefault(); submitLead(f); }
    if (fid === "sale-form") { e.preventDefault(); submitSale(f); }
    if (fid === "pros-form") {
      e.preventDefault();
      var pdata = {};
      $$("input[name], textarea[name], select[name]", f).forEach(function (x) { if (x.name !== "pid") pdata[x.name] = x.value.trim(); });
      if (!pdata.nombre) { toast("Pon al menos el nombre", true); return; }
      saveProsField(f.elements.pid.value, pdata).then(function () { S.dirty = false; closeDrawer(true); renderPros(); toast("Guardado"); }, function (err) { toast(err.message, true); });
    }
    if (fid === "pros-import-form") {
      e.preventDefault();
      var items = parseProsJson(f.elements.json.value);
      if (!items || !items.length) { toast("No entiendo el texto pegado. Pide a Claude que te lo dé en formato JSON.", true); return; }
      api("prospect_import", { items: items }).then(function (j) {
        S.pros = j.prospectos; S.prosImport = false; S.prosEstado = ""; renderPros();
        toast(j.nuevos + (j.nuevos === 1 ? " persona nueva" : " personas nuevas") + (j.actualizados ? " · " + j.actualizados + " actualizadas" : ""));
      }, function (err) { toast(err.message, true); });
    }
    if (fid === "colors-form") {
      e.preventDefault();
      var rules = $$("#color-rules li", f).map(function (li) { return { p: $(".cr-p", li).value.trim(), c: $(".cr-c", li).value }; }).filter(function (r) { return r.p; });
      api("settings", { colores: rules }).then(function (j) {
        if (j.csrf) S.csrf = j.csrf;
        S.colores = rules; S.dirty = false; toast("Colores guardados");
        if (S.page === "calendario" || S.page === "inicio") render();
      }, function (err) { toast(err.message, true); });
    }
    if (fid === "pick-form") {
      e.preventDefault();
      var chosen = $$(".pick-list input:checked", f).map(function (x) { return x.value; });
      var unc = $$(".pick-list input:not(:checked)", f).map(function (x) { return x.value; });
      S.mail.lista = S.mail.lista.filter(function (x) { return unc.indexOf(x) < 0; });
      addRecipients(chosen);
      closeDrawer(true); renderMail();
      toast(S.mail.lista.length + " en la lista de envío");
    }
    if (fid === "folder-form") {
      e.preventDefault();
      var name = $("[name=nombre]", f).value.trim();
      if (!name) return;
      if (S.carpetas.indexOf(name) > -1) { toast("Ya existe esa carpeta", true); return; }
      saveFolders(S.carpetas.concat([name])).then(function () { S.newFolder = false; S.carpeta = name; renderDocs(); toast("Carpeta creada"); });
    }
    if (f.classList.contains("set-form")) { e.preventDefault(); submitSettings(f); }
    if (fid === "ref-form") {
      e.preventDefault();
      var rd = {};
      $$("input[name], textarea[name]", f).forEach(function (x) { if (x.name === "rid") return; rd[x.name] = x.type === "checkbox" ? x.checked : x.value.trim(); });
      if (!rd.agencia) { toast("Pon el nombre de la agencia", true); return; }
      var ridf = f.elements.rid.value;
      saveRef(ridf, rd).then(function (x) { S.dirty = false; if (ridf) openRef(x.id); else closeDrawer(true); renderRefs(); toast(ridf ? "Guardado" : "Colaborador añadido"); }, function (err) { toast(err.message, true); });
      return;
    }
    if (fid === "ref-import-form") {
      e.preventDefault();
      var items = parseProsJson(f.elements.json.value);
      if (!items || !items.length) { toast("No entiendo el texto pegado. Pide a Claude que te lo dé en formato JSON.", true); return; }
      api("ref_import", { items: items }).then(function (j) {
        S.refs = j.referidores; S.refImport = false; renderRefs();
        toast(j.nuevos + (j.nuevos === 1 ? " agencia nueva" : " agencias nuevas") + (j.actualizados ? " · " + j.actualizados + " actualizadas" : ""));
      }, function (err) { toast(err.message, true); });
      return;
    }
    if (fid === "user-add-form" || fid === "user-upd-form") {
      e.preventDefault();
      var oc = $$("input[name=ver]:checked", f).map(function (x) { return x.value; });
      if (!oc.length) { toast("Marca al menos un origen que pueda ver", true); return; }
      var body = fid === "user-add-form"
        ? { user_add: { nombre: f.elements.nombre.value.trim(), pass: f.elements.pass.value, editar: f.elements.editar.checked, ver: oc } }
        : { user_upd: { id: f.elements.uid.value, pass: f.elements.pass.value, editar: f.elements.editar.checked, ver: oc } };
      api("settings", body).then(function (j) {
        S.csrf = j.csrf || S.csrf; S.usuarios = j.usuarios || S.usuarios; S.userEdit = ""; S.dirty = false; openSettings();
        toast(fid === "user-add-form" ? "Acceso creado. Pásale la dirección del CRM y su contraseña." : "Cambios guardados. Tendrá que volver a entrar.");
      }, function (err) { toast(err.message, true); });
    }
    if (fid === "tpl-form") {
      e.preventDefault();
      var data = {};
      $$("[name]", f).forEach(function (x) { data[x.name] = x.type === "checkbox" ? (x.checked ? (x.name === "boton" || x.name === "simple" ? true : x.value) : "") : x.value; });
      api("tpl_save", data).then(function (j) { S.tpls = j.plantillas; S.dirty = false; closeDrawer(true); renderMail(); toast("Plantilla guardada"); })
        .catch(function (err) { toast(err.message, true); });
    }
  });

  document.addEventListener("input", function (e) {
    var t = e.target;
    if (t.id === "ref-q") {
      S.refQ = t.value;
      var p2 = t.selectionStart; renderRefs(); var nr = $("#ref-q"); nr.focus(); try { nr.setSelectionRange(p2, p2); } catch (err) {}
      return;
    }
    if (t.id === "ref-city") { S.refCity = t.value; return; }
    if (t.id === "pros-q") {
      S.prosQ = t.value;
      var pos = t.selectionStart; renderPros(); var nq = $("#pros-q"); nq.focus(); try { nq.setSelectionRange(pos, pos); } catch (err) {}
      return;
    }
    if (t.closest(".drawer") && t.type !== "file" && !t.closest("#pick-form") && !t.closest("#send-doc-form")) S.dirty = true;
    if (t.id === "q" || t.id === "q-docs") {
      S.q = t.value;
      if (t.id === "q") refreshResults();
      else { var pos = t.selectionStart; renderDocs(); var n = $("#q-docs"); n.focus(); try { n.setSelectionRange(pos, pos); } catch (err) {} }
    }
    if (t.id === "m-to") S.mail.to = t.value;
    if (t.id === "m-asunto") S.mail.asunto = t.value;
    if (t.id === "m-cuerpo") S.mail.cuerpo = t.value;
    if (t.id === "m-to" || t.id === "m-asunto" || t.id === "m-cuerpo") refreshPreview();
    if (t.id === "pick-q") filterPicker();
  });

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.id === "sd-que") { var m = $("#send-doc-form .sd-msg"); if (m) m.hidden = t.value.indexOf("doc:") !== 0; return; }
    if (t.id === "pros-f") { S.prosEstado = t.value; renderPros(); return; }
    if (t.id === "ref-pais") { S.refPais = t.value; renderRefs(); return; }
    if (t.id === "sc-year") { S.scYear = +t.value; $(".sales-chart").outerHTML = salesChartHtml(); return; }
    if (t.id === "pros-c") { S.prosCanal = t.value; renderPros(); return; }
    if (t.id === "pros-r") { S.prosRed = t.value; renderPros(); return; }
    if (t.classList.contains("pros-estado")) {
      saveProsField(t.closest("[data-pros]").getAttribute("data-pros"), { estado: t.value }).then(function () { renderPros(); toast("Estado: " + PROS_ESTADOS[t.value]); }, function (err) { toast(err.message, true); });
      return;
    }
    if (t.classList.contains("pros-msg")) {
      var pid2 = t.closest("[data-pros]").getAttribute("data-pros");
      if ((prosById(pid2) || {}).mensaje !== t.value) saveProsField(pid2, { mensaje: t.value }).then(function () { toast("Mensaje guardado"); }, function (err) { toast(err.message, true); });
      return;
    }
    if (t.id === "f-orden") { S.orden = t.value; storeSort(); refreshResults(); }
    if (t.classList.contains("h-chk") || t.classList.contains("h-date")) {
      var li = t.closest(".hito"), box = $(".h-chk", li), date = $(".h-date", li);
      if (t === box) date.value = box.checked ? (date.value || today()) : "";
      box.checked = !!date.value;
      li.classList.toggle("done", !!date.value);
    }
    if (t.id === "f-etapa") { S.etapa = t.value; refreshResults(); }
    if (t.id === "f-origen") { S.origen = t.value; refreshResults(); }
    if (t.id === "f-hoy") { S.hoy = t.checked; refreshResults(); }
    if (t.id === "m-bol") { S.mail.boletin = t.checked; renderMail(); }
    if (t.id === "m-img") { S.mail.imagen = t.checked ? (S.mail.imagen || EMAIL_IMG) : ""; refreshPreview(); }
    if (t.id === "m-wa") { S.mail.boton = t.checked; refreshPreview(); }
    if (t.id === "m-simple") { S.mail.simple = t.checked; renderMail(); }
    if (t.id === "pick-etapa" || t.id === "pick-origen") filterPicker();
    if (t.classList.contains("cr-c")) t.parentNode.querySelector(".cr-dot").style.background = PALETA[t.value][0];
    if (t.id === "smtp-prov") {
      $(".smtp-otro").hidden = t.value !== "otro";
      $("#smtp-pass-l").textContent = smtpPassLabel(t.value);
      $("#smtp-help").innerHTML = smtpHelp(t.value);
    }
    if (t.id === "pick-all") $$(".pick-list li:not([hidden]) input").forEach(function (x) { x.checked = t.checked; });
    if (t.id === "doc-file") uploadFiles(t.files, "");
    if (t.id === "lead-file") uploadFiles(t.files, S.open);
    if (t.id === "doc-sort") { S.docSort = t.value; S.docDir = t.value === "fecha" ? "desc" : "asc"; renderDocs(); }
    if (t.classList.contains("doc-price")) {
      var pid = t.closest("[data-doc]").getAttribute("data-doc"), raw = t.value.trim(), mm2 = raw.match(/(\d+(?:[.,]\d+)?)\s*m/i);
      var val = mm2 ? String(Math.round(parseFloat(mm2[1].replace(",", ".")) * 1e6)) : raw.replace(/\D/g, "");
      api("doc_update", { id: pid, precio: val }).then(function (j) { S.docs = j.docs; toast(val ? "Precio guardado" : "Precio borrado"); renderDocs(); })
        .catch(function (err) { toast(err.message, true); });
    }
    if (t.classList.contains("doc-folder")) moveDoc(t.closest("[data-doc]").getAttribute("data-doc"), t.value);
    if (t.classList.contains("doc-lead")) {
      var id = t.closest("[data-doc]").getAttribute("data-doc");
      api("doc_update", { id: id, lead: t.value }).then(function (j) { S.docs = j.docs; toast("Documento vinculado"); renderDocs(); })
        .catch(function (err) { toast(err.message, true); });
    }
  });

  // Soltar una venta en una columna: marca los hitos hasta ahí (con fecha de hoy si faltaba) y quita los siguientes.
  function dropSale(id, hito) {
    var v = saleById(id), keys = Object.keys(S.hitos), to = keys.indexOf(hito);
    if (!v || to < 0 || Math.max(0, saleStep(v)) === to && (v.hitos || {})[hito]) return;
    var prev = v.hitos, h = {};
    keys.forEach(function (k, i) { if (i <= to) h[k] = (prev || {})[k] || today(); });
    v.hitos = h;
    renderSaleBoard();
    saveSale(v.id, { hitos: h }).then(function () { toast("Movida a " + S.hitos[hito]); })
      .catch(function (err) { v.hitos = prev; renderSaleBoard(); toast(err.message, true); });
  }

  // Arrastrar: tarjetas entre etapas (Ventas) y archivos a Documentos.
  var dragId = null;
  document.addEventListener("dragstart", function (e) {
    var dd = e.target.closest && e.target.closest(".doc[data-doc]");
    if (dd && S.page === "documentos") {
      dragId = "d:" + dd.getAttribute("data-doc");
      dd.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", dragId); } catch (err) {}
      return;
    }
    var c = e.target.closest && e.target.closest(".card");
    if (!c) return;
    dragId = c.getAttribute("data-ref") ? "r:" + c.getAttribute("data-ref") : c.getAttribute("data-sale") ? "v:" + c.getAttribute("data-sale") : c.getAttribute("data-id");
    c.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", dragId); } catch (err) {}
  });
  document.addEventListener("dragend", function () {
    dragId = null;
    $$(".dragging, .drop, .drop-on").forEach(function (el) { el.classList.remove("dragging", "drop", "drop-on"); });
  });
  document.addEventListener("dragover", function (e) {
    var zone = e.target.closest && e.target.closest("#dropzone");
    if (zone && !dragId) { e.preventDefault(); zone.classList.add("drop"); return; }
    var fo = dragId && dragId.indexOf("d:") === 0 && e.target.closest && e.target.closest("[data-folder]:not(.all)");
    if (fo) { e.preventDefault(); $$(".folder.drop-on").forEach(function (x) { if (x !== fo) x.classList.remove("drop-on"); }); fo.classList.add("drop-on"); return; }
    if (dragId && dragId.indexOf("d:") === 0) return;
    var col = dragId && e.target.closest && e.target.closest(".col");
    if (!col) return;
    e.preventDefault();
    $$(".col.drop").forEach(function (c) { if (c !== col) c.classList.remove("drop"); });
    col.classList.add("drop");
  });
  document.addEventListener("dragleave", function (e) {
    var zone = e.target.closest && e.target.closest("#dropzone");
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove("drop");
  });
  document.addEventListener("drop", function (e) {
    var zone = e.target.closest && e.target.closest("#dropzone");
    if (zone && !dragId) { e.preventDefault(); zone.classList.remove("drop"); uploadFiles(e.dataTransfer.files, ""); return; }
    var fo = dragId && dragId.indexOf("d:") === 0 && e.target.closest && e.target.closest("[data-folder]:not(.all)");
    if (fo) { e.preventDefault(); var fn = fo.getAttribute("data-folder"); moveDoc(dragId.slice(2), fn === "__none" ? "" : fn); return; }
    if (dragId && dragId.indexOf("d:") === 0) return;
    var col = dragId && e.target.closest && e.target.closest(".col");
    if (!col) return;
    e.preventDefault();
    if (dragId.indexOf("v:") === 0) { dropSale(dragId.slice(2), col.getAttribute("data-hito")); return; }
    if (dragId.indexOf("r:") === 0) { dropRef(dragId.slice(2), col.getAttribute("data-rstage")); return; }
    var stage = col.getAttribute("data-stage");
    var l = leadById(dragId);
    if (!l || l.etapa === stage) return;
    var prev = l.etapa;
    l.etapa = stage;
    renderBoard();
    saveLead(l.id, { etapa: stage }, true).then(function () { toast("Movido a " + S.stages[stage]); })
      .catch(function (err) { l.etapa = prev; renderBoard(); toast(err.message, true); });
  });

  load().then(function () { S.ready = true; go(location.hash.slice(1) || "inicio"); });
  // Cada minuto mira si han entrado contactos nuevos (no molesta si tienes una ficha abierta).
  setInterval(function () { if (!document.hidden && S.open === null) load(true); }, 60000);
  // Al volver a la pestaña, vuelve a leer Google Calendar si lo que se ve tiene más de 2 minutos.
  document.addEventListener("visibilitychange", function () {
    if (document.hidden || !S.ics || S.open !== null || ["inicio", "calendario"].indexOf(S.page) < 0) return;
    var old = Object.keys(S.cal).some(function (k) { return Date.now() - S.cal[k].at > 120000; });
    if (old) { S.cal = {}; render(); }
  });
})();
