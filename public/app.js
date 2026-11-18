const app = document.querySelector("#app");
const toastRegion = document.querySelector("#toast-region");
const confirmDialog = document.querySelector("#confirm-dialog");

const state = {
  csrfToken: null,
  user: null,
  loginMessage: "",
  currentPage: null,
  pageData: [],
  pagination: { limit: 25, offset: 0, total: 0 },
  search: "",
  filter: "",
  loading: false,
  moduleRequestId: 0,
};

const modules = {
  courses: {
    label: "Cursos", singular: "curso", createLabel: "Novo curso", icon: "▤", endpoint: "courses",
    searchable: true,
    description: "Organize o catálogo de cursos e formações.",
    columns: [["name", "Nome"], ["duration_hours", "Duração (h)"], ["description", "Descrição"]],
    fields: [
      { name: "name", label: "Nome do curso", required: true, maxLength: 150 },
        { name: "duration_hours", label: "Duração em horas", type: "number", step: "0.01", min: "0.01", nullable: true },
        { name: "description", label: "Descrição", type: "textarea", maxLength: 20000, full: true, nullable: true },
    ],
  },
  trainers: {
    label: "Formadores", singular: "formador", createLabel: "Novo formador", icon: "♙", endpoint: "trainers",
    searchable: true,
    description: "Mantenha os dados de contacto dos formadores.",
    columns: [["first_name", "Nome"], ["last_name", "Apelido"], ["email", "Email"], ["phone", "Telefone"]],
    fields: [
      { name: "first_name", label: "Nome", required: true, maxLength: 100 },
      { name: "last_name", label: "Apelido", required: true, maxLength: 100 },
      { name: "email", label: "Email", type: "email", maxLength: 254, nullable: true },
      { name: "phone", label: "Telefone", maxLength: 32, nullable: true },
    ],
  },
  students: {
    label: "Formandos", singular: "formando", createLabel: "Novo formando", icon: "♧", endpoint: "students",
    searchable: true,
    description: "Consulte e atualize os registos dos formandos.",
    columns: [["first_name", "Nome"], ["last_name", "Apelido"], ["email", "Email"], ["phone", "Telefone"]],
    fields: [
      { name: "first_name", label: "Nome", required: true, maxLength: 100 },
      { name: "last_name", label: "Apelido", required: true, maxLength: 100 },
      { name: "email", label: "Email", type: "email", maxLength: 254, nullable: true },
      { name: "phone", label: "Telefone", maxLength: 32, nullable: true },
    ],
  },
  classes: {
    label: "Turmas", singular: "turma", createLabel: "Nova turma", icon: "▦", endpoint: "classes",
    searchable: true,
    description: "Acompanhe calendário, capacidade e estado das turmas.",
    columns: [["name", "Turma"], ["course_id", "Curso"], ["starts_on", "Início"], ["ends_on", "Fim"], ["capacity", "Capacidade"], ["enrolled_count", "Inscritos"], ["status", "Estado"]],
    fields: [
      { name: "course_id", label: "Curso", type: "relation", endpoint: "courses", display: ["name"], required: true },
      { name: "name", label: "Nome da turma", required: true, maxLength: 150 },
      { name: "starts_on", label: "Data de início", type: "date", required: true },
      { name: "ends_on", label: "Data de fim", type: "date", required: true },
      { name: "capacity", label: "Capacidade", type: "number", min: "1", max: "65535", step: "1", required: true },
      { name: "status", label: "Estado", type: "select", options: ["planned", "active", "completed", "cancelled"] },
      { name: "location", label: "Local", maxLength: 200, nullable: true },
    ],
    filters: { status: ["planned", "active", "completed", "cancelled"] },
  },
  enrollments: {
    label: "Inscrições", singular: "inscrição", createLabel: "Nova inscrição", icon: "▧", endpoint: "enrollments",
    description: "Gira inscrições e consulte o respetivo estado.",
    columns: [["student_id", "Formando"], ["class_id", "Turma"], ["enrolled_at", "Data"], ["status", "Estado"]],
    fields: [
      { name: "student_id", label: "Formando", type: "relation", endpoint: "students", display: ["first_name", "last_name"], required: true },
      { name: "class_id", label: "Turma", type: "relation", endpoint: "classes", display: ["name"], required: true },
      { name: "status", label: "Estado", type: "select", options: ["enrolled", "cancelled", "completed"] },
    ],
    filters: { status: ["enrolled", "cancelled", "completed"] },
  },
  "trainer-assignments": {
    label: "Atribuições", singular: "atribuição", createLabel: "Nova atribuição", icon: "⇄", endpoint: "trainer-assignments",
    description: "Associe formadores às respetivas turmas.",
    columns: [["class_id", "Turma"], ["trainer_id", "Formador"], ["assigned_at", "Atribuído em"]],
    fields: [
      { name: "class_id", label: "Turma", type: "relation", endpoint: "classes", display: ["name"], required: true },
      { name: "trainer_id", label: "Formador", type: "relation", endpoint: "trainers", display: ["first_name", "last_name"], required: true },
      { name: "assigned_at", label: "Data e hora da atribuição", type: "datetime-local" },
    ],
    composite: true,
  },
  lessons: {
    label: "Aulas", singular: "aula", createLabel: "Nova aula", icon: "▣", endpoint: "lessons",
    searchable: true,
    description: "Agende e atualize as aulas das turmas.",
    columns: [["title", "Aula"], ["class_id", "Turma"], ["trainer_id", "Formador"], ["starts_at", "Início"], ["ends_at", "Fim"], ["status", "Estado"]],
    fields: [
      { name: "class_id", label: "Turma", type: "relation", endpoint: "classes", display: ["name"], required: true },
      { name: "trainer_id", label: "Formador", type: "relation", endpoint: "trainers", display: ["first_name", "last_name"], required: true },
      { name: "title", label: "Título", required: true, maxLength: 180 },
      { name: "starts_at", label: "Data e hora de início", type: "datetime-local", required: true },
      { name: "ends_at", label: "Data e hora de fim", type: "datetime-local", required: true },
      { name: "location", label: "Local", maxLength: 200, nullable: true },
      { name: "status", label: "Estado", type: "select", options: ["scheduled", "completed", "cancelled"] },
    ],
    filters: { status: ["scheduled", "completed", "cancelled"] },
  },
  attendance: {
    label: "Presenças", singular: "presença", createLabel: "Nova presença", icon: "✓", endpoint: "attendance",
    description: "Registe a presença dos inscritos por aula.",
    columns: [["lesson_id", "Aula"], ["enrollment_id", "Inscrição"], ["class_id", "Turma"], ["status", "Estado"], ["recorded_at", "Registado em"]],
    fields: [
      { name: "class_id", label: "Turma", type: "relation", endpoint: "classes", display: ["name"], required: true },
      { name: "lesson_id", label: "Aula", type: "relation", endpoint: "lessons", display: ["title"], required: true },
      { name: "enrollment_id", label: "Inscrição", type: "relation", endpoint: "enrollments", display: ["id"], required: true },
      { name: "status", label: "Estado", type: "select", options: ["present", "absent", "late", "excused"], required: true },
    ],
    filters: { status: ["present", "absent", "late", "excused"] },
  },
  assessments: {
    label: "Avaliações", singular: "avaliação", createLabel: "Nova avaliação", icon: "▤", endpoint: "assessments",
    searchable: true,
    description: "Defina avaliações e as respetivas pontuações máximas.",
    columns: [["title", "Avaliação"], ["class_id", "Turma"], ["max_score", "Pontuação máxima"], ["due_at", "Prazo"]],
    fields: [
      { name: "class_id", label: "Turma", type: "relation", endpoint: "classes", display: ["name"], required: true },
      { name: "title", label: "Título", required: true, maxLength: 180 },
      { name: "max_score", label: "Pontuação máxima", type: "number", min: "0.01", max: "99999.99", step: "0.01", required: true },
      { name: "due_at", label: "Prazo", type: "datetime-local", nullable: true },
      { name: "description", label: "Descrição", type: "textarea", maxLength: 20000, full: true, nullable: true },
    ],
  },
  results: {
    label: "Resultados", singular: "resultado", createLabel: "Novo resultado", icon: "◫", endpoint: "results",
    description: "Registe as pontuações por avaliação e inscrição.",
    columns: [["assessment_id", "Avaliação"], ["enrollment_id", "Inscrição"], ["class_id", "Turma"], ["score", "Pontuação"], ["recorded_at", "Registado em"]],
    fields: [
      { name: "class_id", label: "Turma", type: "relation", endpoint: "classes", display: ["name"], required: true },
      { name: "assessment_id", label: "Avaliação", type: "relation", endpoint: "assessments", display: ["title"], required: true },
      { name: "enrollment_id", label: "Inscrição", type: "relation", endpoint: "enrollments", display: ["id"], required: true },
      { name: "score", label: "Pontuação", type: "number", min: "0", max: "99999.99", step: "0.01", required: true },
    ],
  },
};

const navGroups = [
  { title: "Visão geral", links: [{ page: "dashboard", label: "Dashboard", icon: "⌂" }] },
  { title: "Formação", links: [
    { page: "courses", label: "Cursos" },
    { page: "classes", label: "Turmas" },
    { page: "lessons", label: "Aulas" },
    { page: "assessments", label: "Avaliações" },
  ] },
  { title: "Pessoas", links: [
    { page: "trainers", label: "Formadores" },
    { page: "students", label: "Formandos" },
    { page: "enrollments", label: "Inscrições" },
    { page: "trainer-assignments", label: "Atribuições" },
  ] },
  { title: "Acompanhamento", links: [
    { page: "attendance", label: "Presenças" },
    { page: "results", label: "Resultados" },
  ] },
];

const pageTitles = {
  dashboard: "Dashboard",
  ...Object.fromEntries(Object.entries(modules).map(([key, value]) => [key, value.label])),
};

class ApiError extends Error {
  constructor(status, payload) {
    super(payload?.error?.message || "Não foi possível concluir o pedido.");
    this.status = status;
    this.code = payload?.error?.code;
    this.details = payload?.error?.details ?? [];
  }
}

const api = {
  async request(path, { method = "GET", body, query, _csrfRetried = false } = {}) {
    const url = new URL(`/api${path}`, window.location.origin);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") url.searchParams.set(key, value);
      }
    }

    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && method !== "HEAD" && state.csrfToken) {
      headers["X-CSRF-Token"] = state.csrfToken;
    }

    let response;
    try {
      response = await fetch(url, {
        method,
        credentials: "include",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error("Não foi possível contactar a API. Verifique a ligação e tente novamente.");
    }

    if (response.status === 401 && !path.startsWith("/auth/")) {
      state.user = null;
      state.csrfToken = null;
      location.hash = "#/login";
      renderLogin("A sessão expirou. Inicie sessão novamente.");
      throw new ApiError(401, { error: { message: "A sessão expirou. Inicie sessão novamente." } });
    }
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => null);
    if (response.status === 403 && payload?.error?.code === "CSRF_TOKEN_INVALID" && !_csrfRetried) {
      const sessionCheck = await fetch("/api/auth/me", { credentials: "include" });
      if (sessionCheck.status === 401) {
        if (path === "/auth/login") {
          await loadCsrf();
          return this.request(path, { method, body, query, _csrfRetried: true });
        }
        state.user = null;
        state.csrfToken = null;
        location.hash = "#/login";
        renderLogin("A sessão expirou. Inicie sessão novamente.");
        throw new ApiError(401, { error: { message: "A sessão expirou." } });
      }
      if (sessionCheck.ok) {
        await loadCsrf();
        return this.request(path, { method, body, query, _csrfRetried: true });
      }
    }
    if (!response.ok) throw new ApiError(response.status, payload);
    return payload;
  },
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast${type === "error" ? " error" : ""}`;
  toast.setAttribute("role", "status");
  toast.textContent = message;
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 4200);
}

function loadingMarkup(message = "A carregar dados…") {
  return `<div class="loading-state"><span class="spinner" aria-hidden="true"></span><span>${escapeHtml(message)}</span></div>`;
}

function emptyMarkup(title, message, icon = "＋") {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">${icon}</span><strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p></div>`;
}

function errorMarkup(message) {
  return `<div class="error-state"><span class="empty-icon" aria-hidden="true">!</span><strong>Não foi possível carregar os dados</strong><p>${escapeHtml(message)}</p><button class="button button-quiet" data-action="retry">Tentar novamente</button></div>`;
}

async function loadCsrf() {
  const response = await fetch("/api/auth/csrf", { credentials: "include" });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.csrfToken) throw new Error("Não foi possível iniciar uma sessão segura.");
  state.csrfToken = payload.csrfToken;
}

function renderLogin(errorMessage = "") {
  state.currentPage = "login";
  if (errorMessage) state.loginMessage = errorMessage;
  const message = state.loginMessage;
  app.innerHTML = `
    <section class="login-screen">
      <div class="login-card">
        <div class="login-brand">
          <span class="brand-mark" aria-hidden="true">F</span>
          <span class="brand-copy"><strong>Formação</strong><span>Gestão de cursos</span></span>
        </div>
        <span class="eyebrow">Área administrativa</span>
        <h1>Bem-vindo de volta</h1>
        <p class="login-intro">Inicie sessão para gerir cursos, turmas e atividades de formação.</p>
        <div class="login-error${message ? " visible" : ""}" role="alert">${escapeHtml(message)}</div>
        <form id="login-form">
          <div class="field">
            <label for="login-email">Email</label>
            <input id="login-email" name="email" type="email" autocomplete="username" maxlength="254" required>
          </div>
          <div class="field">
            <label for="login-password">Palavra-passe</label>
            <input id="login-password" name="password" type="password" autocomplete="current-password" required>
          </div>
          <button class="button button-primary button-block" type="submit">Entrar na plataforma</button>
        </form>
      </div>
    </section>`;

  app.querySelector("#login-form").addEventListener("submit", handleLogin);
}

async function handleLogin(event) {
  event.preventDefault();
  state.loginMessage = "";
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const error = app.querySelector(".login-error");
  button.disabled = true;
  button.innerHTML = '<span class="spinner" aria-hidden="true"></span> A validar…';
  error.classList.remove("visible");
  try {
    const values = new FormData(form);
    const payload = await api.request("/auth/login", {
      method: "POST",
      body: { email: values.get("email"), password: values.get("password") },
    });
    state.user = payload.user;
    state.csrfToken = payload.csrfToken;
    if (state.user.role !== "admin") {
      await api.request("/auth/logout", { method: "POST" });
      state.user = null;
      state.csrfToken = null;
      await loadCsrf();
      throw new Error("A interface administrativa está disponível apenas para administradores.");
    }
    location.hash = "#/dashboard";
    await renderRoute();
  } catch (requestError) {
    error.textContent = requestError.message;
    error.classList.add("visible");
    button.disabled = false;
    button.textContent = "Entrar na plataforma";
  } finally {
    form.querySelector("#login-password").value = "";
  }
}

function renderShell(activePage, content) {
  const initials = (state.user?.email ?? "A").slice(0, 1).toUpperCase();
  const nav = navGroups.map((group) => `
    <div class="nav-caption">${escapeHtml(group.title)}</div>
    <div class="nav-list">
      ${group.links.map((link) => {
        const definition = modules[link.page];
        const icon = link.icon ?? definition?.icon ?? "•";
        return `<a class="nav-link${activePage === link.page ? " active" : ""}" href="#/${escapeHtml(link.page)}" ${activePage === link.page ? 'aria-current="page"' : ""}>
          <span class="nav-icon" aria-hidden="true">${escapeHtml(icon)}</span><span>${escapeHtml(link.label)}</span>
        </a>`;
      }).join("")}
    </div>`).join("");

  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" id="sidebar" aria-label="Navegação principal">
        <div class="sidebar-top">
          <div class="sidebar-brand">
            <span class="brand-mark" aria-hidden="true">F</span>
            <span class="brand-copy"><strong>Formação</strong><span>Gestão de cursos</span></span>
          </div>
          <button class="sidebar-close" id="sidebar-close" type="button" aria-label="Fechar menu">×</button>
        </div>
        <nav aria-label="Módulos">${nav}</nav>
        <div class="sidebar-bottom"><span aria-hidden="true"></span>Ligação segura</div>
      </aside>
      <button class="mobile-overlay" id="mobile-overlay" aria-label="Fechar menu"></button>
      <section class="main-shell">
        <header class="topbar">
          <div class="topbar-left">
            <button class="mobile-menu" id="mobile-menu" aria-label="Abrir menu" aria-expanded="false">☰</button>
            <div class="topbar-title">Espaço de trabalho<strong>${escapeHtml(pageTitles[activePage] ?? "Administração")}</strong></div>
          </div>
          <div class="topbar-actions">
            <div class="user-chip">
              <span class="avatar" aria-hidden="true">${escapeHtml(initials)}</span>
              <span class="user-copy"><strong>${escapeHtml(state.user?.email)}</strong><span>${escapeHtml(state.user?.role)}</span></span>
            </div>
            <button class="button button-quiet" id="logout-button" type="button">Terminar sessão</button>
          </div>
        </header>
        <main class="content" id="page-content">${content}</main>
      </section>
    </div>`;

  app.querySelector("#logout-button").addEventListener("click", handleLogout);
  app.querySelector("#mobile-menu").addEventListener("click", toggleMobileMenu);
  app.querySelector("#mobile-overlay").addEventListener("click", toggleMobileMenu);
  app.querySelector("#sidebar-close").addEventListener("click", closeMobileMenu);
  app.querySelectorAll(".nav-link").forEach((link) => link.addEventListener("click", closeMobileMenu));
}

function toggleMobileMenu() {
  const sidebar = app.querySelector("#sidebar");
  const menu = app.querySelector("#mobile-menu");
  const overlay = app.querySelector("#mobile-overlay");
  const open = !sidebar.classList.contains("open");
  sidebar.classList.toggle("open", open);
  overlay.classList.toggle("visible", open);
  menu.setAttribute("aria-expanded", String(open));
}

function closeMobileMenu() {
  app.querySelector("#sidebar")?.classList.remove("open");
  app.querySelector("#mobile-overlay")?.classList.remove("visible");
  app.querySelector("#mobile-menu")?.setAttribute("aria-expanded", "false");
}

async function handleLogout() {
  const button = app.querySelector("#logout-button");
  button.disabled = true;
  try {
    await api.request("/auth/logout", { method: "POST" });
  } catch (error) {
    if (error.status !== 401) {
      showToast(error.message, "error");
      button.disabled = false;
      return;
    }
  }
  state.user = null;
  state.csrfToken = null;
  state.loginMessage = "";
  state.pageData = [];
  await loadCsrf().catch(() => {});
  location.hash = "#/login";
  renderLogin();
}

async function renderRoute() {
  const requested = location.hash.replace(/^#\/?/, "") || "dashboard";
  if (requested === "login") {
    if (state.user?.role === "admin") {
      location.hash = "#/dashboard";
      return renderRoute();
    }
    renderLogin();
    return;
  }
  if (!state.user || state.user.role !== "admin") {
    location.hash = "#/login";
    renderLogin();
    return;
  }
  if (requested === "dashboard") return renderDashboard();
  if (modules[requested]) return renderModule(requested);
  location.hash = "#/dashboard";
  return renderDashboard();
}

function dashboardMarkup() {
  const cards = [
    ["courses", "Cursos", "▤", "Catálogo de formações"],
    ["trainers", "Formadores", "♙", "Profissionais registados"],
    ["students", "Formandos", "♧", "Pessoas em formação"],
    ["classes", "Turmas", "▦", "Turmas criadas"],
    ["enrollments", "Inscrições ativas", "▧", "Inscrições em estado ativo"],
    ["ongoingClasses", "Turmas em andamento", "◷", "Turmas com estado ativo"],
  ];
  return `
    <section class="page-heading">
      <div><span class="eyebrow">Resumo geral</span><h1>Dashboard</h1><p>Indicadores atualizados a partir dos registos da plataforma.</p></div>
    </section>
    <div id="dashboard-error"></div>
    <section class="stat-grid" id="stat-grid" aria-label="Indicadores">${cards.map(([key, label, icon, note]) => `
      <article class="stat-card"><div class="stat-top"><span>${escapeHtml(label)}</span><span class="stat-icon" aria-hidden="true">${icon}</span></div><div class="stat-number" data-stat="${key}">—</div><div class="stat-note">${escapeHtml(note)}</div></article>`).join("")}</section>
    <section class="panel">
      <div class="panel-heading"><div><h2>Distribuição por turma</h2><p>Inscrições atuais face à capacidade registada</p></div><span class="badge badge-active">Dados da API</span></div>
      <div id="class-distribution">${loadingMarkup("A carregar distribuição…")}</div>
    </section>`;
}

async function renderDashboard() {
  renderShell("dashboard", dashboardMarkup());
  const content = app.querySelector("#page-content");
  try {
    const [summary, distribution] = await Promise.all([
      api.request("/dashboard/summary"),
      api.request("/dashboard/classes"),
    ]);
    for (const [key, value] of Object.entries(summary)) {
      const target = content.querySelector(`[data-stat="${CSS.escape(key)}"]`);
      if (target) target.textContent = Number(value).toLocaleString("pt-PT");
    }
    const rows = distribution.data ?? [];
    content.querySelector("#class-distribution").innerHTML = rows.length
      ? `<div class="distribution-list">${rows.map((row) => {
          const capacity = Number(row.capacity) || 0;
          const enrolled = Number(row.current_enrollments) || 0;
          const percent = capacity ? Math.min(100, Math.round(enrolled / capacity * 100)) : 0;
          return `<div class="distribution-row">
            <div class="distribution-name">${escapeHtml(row.name)}<span>${escapeHtml(row.course_name)} · ${escapeHtml(row.status)}</span></div>
            <div class="progress-track" role="progressbar" aria-label="Ocupação ${escapeHtml(row.name)}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><div class="progress-fill" style="width:${percent}%"></div></div>
            <div class="distribution-count">${enrolled} / ${capacity}</div>
          </div>`;
        }).join("")}</div>`
      : emptyMarkup("Ainda não existem turmas", "Quando forem criadas turmas, a distribuição de inscrições aparecerá aqui.", "▦");
  } catch (error) {
    if (error.status === 401) return;
    content.querySelector("#dashboard-error").innerHTML = errorMarkup(error.message);
    content.querySelector("#dashboard-error [data-action=retry]")?.addEventListener("click", renderDashboard);
    content.querySelector("#class-distribution").innerHTML = "";
  }
}

function moduleMarkup(page) {
  const definition = modules[page];
  const filterOptions = definition.filters
    ? Object.entries(definition.filters).map(([name, options]) => `
      <select class="filter-select" id="module-filter" aria-label="Filtrar por estado">
        <option value="">Todos os estados</option>
        ${options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(statusLabel(option))}</option>`).join("")}
      </select>`).join("")
    : "";
  return `
    <section class="page-heading">
      <div><span class="eyebrow">Gestão académica</span><h1>${escapeHtml(definition.label)}</h1><p>${escapeHtml(definition.description)}</p></div>
      <button class="button button-primary" id="create-button" type="button"><span aria-hidden="true">＋</span> ${escapeHtml(definition.createLabel)}</button>
    </section>
    <section class="panel">
      <div class="table-toolbar">
        ${definition.searchable ? `<label class="search-wrap"><span class="sr-only">Pesquisar ${escapeHtml(definition.label.toLowerCase())}</span><input id="module-search" class="search-input" type="search" placeholder="Pesquisar ${escapeHtml(definition.label.toLowerCase())}…" maxlength="100"></label>` : ""}
        ${filterOptions}
        <span class="toolbar-spacer"></span>
        <button class="button button-quiet" id="refresh-button" type="button" aria-label="Atualizar lista">↻ Atualizar</button>
      </div>
      <div id="module-table">${loadingMarkup()}</div>
      <div id="module-pagination"></div>
    </section>`;
}

function statusLabel(status) {
  const labels = {
    planned: "Planeada", active: "Ativa", completed: "Concluída", cancelled: "Cancelada",
    enrolled: "Inscrito", scheduled: "Agendada", present: "Presente", absent: "Ausente",
    late: "Atrasado", excused: "Justificada",
  };
  return labels[status] ?? status ?? "—";
}

function badgeMarkup(value) {
  if (value === null || value === undefined || value === "") return "—";
  const className = /^[a-z-]+$/.test(String(value)) ? ` badge-${value}` : "";
  return `<span class="badge${className}">${escapeHtml(statusLabel(value))}</span>`;
}

function displayCell(value, key) {
  if (key === "status") return badgeMarkup(value);
  if (value === null || value === undefined || value === "") return "—";
  const rendered = typeof value === "string" && value.length > 72 ? `${value.slice(0, 69)}…` : value;
  return escapeHtml(rendered);
}

function recordKey(record, definition) {
  return definition.composite
    ? `${record.class_id}/${record.trainer_id}`
    : String(record.id);
}

function renderTable(page) {
  const definition = modules[page];
  const target = app.querySelector("#module-table");
  if (!target) return;
  const rows = state.pageData;
  if (state.loading) {
    target.innerHTML = loadingMarkup();
    app.querySelector("#module-pagination").innerHTML = "";
    return;
  }
  if (!rows.length) {
    target.innerHTML = emptyMarkup(
      state.search || state.filter ? "Sem resultados" : `Ainda não existem ${definition.label.toLowerCase()}`,
      state.search || state.filter
        ? "Experimente alterar a pesquisa ou remover os filtros."
        : `Crie o primeiro registo de ${definition.singular} para começar.`,
    );
    renderPagination();
    return;
  }

  target.innerHTML = `<div class="table-wrap"><table>
    <thead><tr>${definition.columns.map(([, label]) => `<th scope="col">${escapeHtml(label)}</th>`).join("")}<th scope="col"><span class="sr-only">Ações</span></th></tr></thead>
    <tbody>${rows.map((row) => `<tr data-record="${escapeHtml(recordKey(row, definition))}">
      ${definition.columns.map(([key]) => `<td>${key === "name" || key === "title" ? `<span class="cell-primary">${displayCell(row[key], key)}</span>` : displayCell(row[key], key)}</td>`).join("")}
      <td><div class="row-actions">
        <button class="icon-button" data-action="edit" aria-label="Editar ${escapeHtml(definition.singular)}" title="Editar">✎</button>
        <button class="icon-button danger" data-action="delete" aria-label="Eliminar ${escapeHtml(definition.singular)}" title="Eliminar">⌫</button>
      </div></td>
    </tr>`).join("")}</tbody>
  </table></div>`;
  target.querySelectorAll("[data-action=edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest("tr");
      const record = rows.find((item) => recordKey(item, definition) === row.dataset.record);
      openResourceForm(page, record);
    });
  });
  target.querySelectorAll("[data-action=delete]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest("tr");
      const record = rows.find((item) => recordKey(item, definition) === row.dataset.record);
      confirmDelete(page, record);
    });
  });
  renderPagination();
}

function renderPagination() {
  const target = app.querySelector("#module-pagination");
  if (!target) return;
  const { limit, offset, total } = state.pagination;
  const start = total ? offset + 1 : 0;
  const end = Math.min(offset + limit, total);
  target.innerHTML = `<div class="pagination"><span>A mostrar ${start}–${end} de ${total}</span><div class="pagination-actions">
    <button class="button button-quiet" id="page-prev" ${offset <= 0 ? "disabled" : ""}>Anterior</button>
    <button class="button button-quiet" id="page-next" ${offset + limit >= total ? "disabled" : ""}>Seguinte</button>
  </div></div>`;
  target.querySelector("#page-prev").addEventListener("click", () => {
    state.pagination.offset = Math.max(0, offset - limit);
    loadModuleData(state.currentPage);
  });
  target.querySelector("#page-next").addEventListener("click", () => {
    state.pagination.offset = offset + limit;
    loadModuleData(state.currentPage);
  });
}

async function loadModuleData(page) {
  const definition = modules[page];
  if (!definition) return;
  const requestId = ++state.moduleRequestId;
  state.loading = true;
  renderTable(page);
  const query = {
    limit: state.pagination.limit,
    offset: state.pagination.offset,
    search: state.search || undefined,
  };
  if (definition.filters && state.filter) {
    const [filterName] = Object.keys(definition.filters);
    query[filterName] = state.filter;
  }
  try {
    const payload = await api.request(`/${definition.endpoint}`, { query });
    if (requestId !== state.moduleRequestId || state.currentPage !== page) return;
    state.pageData = payload.data;
    state.pagination = payload.pagination;
  } catch (error) {
    if (requestId !== state.moduleRequestId || state.currentPage !== page) return;
    if (error.status === 401) return;
    state.pageData = [];
    app.querySelector("#module-table").innerHTML = errorMarkup(error.message);
    app.querySelector("#module-table [data-action=retry]")?.addEventListener("click", () => loadModuleData(page));
    app.querySelector("#module-pagination").innerHTML = "";
    state.loading = false;
    return;
  }
  state.loading = false;
  renderTable(page);
}

async function renderModule(page) {
  state.currentPage = page;
  state.search = "";
  state.filter = "";
  state.pagination = { limit: 25, offset: 0, total: 0 };
  renderShell(page, moduleMarkup(page));
  const search = app.querySelector("#module-search");
  let searchTimer;
  search?.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.search = search.value.trim();
      state.pagination.offset = 0;
      loadModuleData(page);
    }, 250);
  });
  app.querySelector("#module-filter")?.addEventListener("change", (event) => {
    state.filter = event.target.value;
    state.pagination.offset = 0;
    loadModuleData(page);
  });
  app.querySelector("#refresh-button").addEventListener("click", () => loadModuleData(page));
  app.querySelector("#create-button").addEventListener("click", () => openResourceForm(page));
  await loadModuleData(page);
}

function fieldControl(field, value, id) {
  const controlId = `field-${field.name}`;
  const required = field.required ? "required" : "";
  const maxLength = field.maxLength ? `maxlength="${field.maxLength}"` : "";
  const placeholder = field.type === "relation" ? "A carregar opções…" : "";
  if (field.type === "textarea") {
    return `<textarea id="${controlId}" name="${field.name}" ${required} ${maxLength}>${escapeHtml(value ?? "")}</textarea>`;
  }
  if (field.type === "select" || field.type === "relation") {
    const options = field.options ?? [];
    return `<select id="${controlId}" name="${field.name}" data-relation="${field.type === "relation" ? escapeHtml(field.endpoint) : ""}" data-display="${field.display ? escapeHtml(field.display.join(",")) : ""}" ${required}>
      <option value="">${field.type === "relation" ? placeholder : "Selecione…"}</option>
      ${options.map((option) => `<option value="${escapeHtml(option)}" ${String(value) === option ? "selected" : ""}>${escapeHtml(statusLabel(option))}</option>`).join("")}
    </select>`;
  }
  const inputValue = field.type === "datetime-local" && value ? String(value).replace(" ", "T").slice(0, 16) : value ?? "";
  return `<input id="${controlId}" name="${field.name}" type="${field.type ?? "text"}" value="${escapeHtml(inputValue)}" ${required} ${maxLength} ${field.min ? `min="${field.min}"` : ""} ${field.max ? `max="${field.max}"` : ""} ${field.step ? `step="${field.step}"` : ""} ${field.type === "email" ? 'autocomplete="email"' : ""} ${placeholder ? `placeholder="${placeholder}"` : ""}>`;
}

async function populateRelations(dialog) {
  const selects = [...dialog.querySelectorAll("select[data-relation]")];
  await Promise.all(selects.map(async (select) => {
    const endpoint = select.dataset.relation;
    if (!endpoint) return;
    try {
      const payload = await api.request(`/${endpoint}`, { query: { limit: 100, offset: 0 } });
      const displayFields = select.dataset.display.split(",").filter(Boolean);
      const current = select.dataset.currentValue ?? "";
      select.innerHTML = `<option value="">Selecione…</option>${payload.data.map((record) => {
        const label = displayFields.map((field) => record[field] ?? "").join(" ").trim() || record.id;
        return `<option value="${escapeHtml(record.id)}" ${String(record.id) === current ? "selected" : ""}>${escapeHtml(label)}</option>`;
      }).join("")}`;
    } catch (error) {
      select.innerHTML = `<option value="">Não foi possível carregar opções</option>`;
      select.disabled = true;
      showToast(error.message, "error");
    }
  }));
}

function apiValidationMessage(error) {
  if (error.details?.length) {
    return error.details.map((item) => `${item.path || "Dados"}: ${item.message}`).join(" · ");
  }
  return error.message;
}

async function openResourceForm(page, record = null) {
  const definition = modules[page];
  const existing = Boolean(record);
  const fields = definition.fields.filter((field) => !existing || !definition.composite || !["class_id", "trainer_id"].includes(field.name));
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.setAttribute("aria-labelledby", "resource-form-title");
  dialog.innerHTML = `<form class="form-card" id="resource-form">
    <div class="form-header"><div><span class="eyebrow">${existing ? "Atualização" : "Novo registo"}</span><h2 id="resource-form-title">${existing ? "Editar" : "Criar"} ${escapeHtml(definition.singular)}</h2><p>Preencha os campos de acordo com os dados do registo.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
    <div class="form-error" id="resource-form-error" role="alert"></div>
    <div class="form-grid">${fields.map((field) => `<div class="field${field.full ? " full-width" : ""}"><label for="field-${field.name}">${escapeHtml(field.label)}${field.required ? " *" : ""}</label>${fieldControl(field, record?.[field.name])}</div>`).join("")}</div>
    <div class="form-footer"><button class="button button-quiet" type="button" data-form-cancel>Cancelar</button><button class="button button-primary" type="submit">${existing ? "Guardar alterações" : "Criar registo"}</button></div>
  </form>`;
  document.body.append(dialog);
  for (const select of dialog.querySelectorAll("select[data-relation]")) {
    select.dataset.currentValue = record?.[select.name] == null ? "" : String(record[select.name]);
  }
  dialog.showModal();
  await populateRelations(dialog);

  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.querySelector(".close-button").addEventListener("click", close);
  dialog.querySelector("[data-form-cancel]").addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog.querySelector("#resource-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    const errorBox = form.querySelector("#resource-form-error");
    const body = {};
    for (const field of fields) {
      const control = form.elements.namedItem(field.name);
      if (!control) continue;
      let value = control.value;
      if (value === "" && !field.required) {
        if (field.nullable) body[field.name] = null;
        continue;
      }
      if (value === "" && field.required) {
        control.focus();
        return;
      }
      if (field.type === "number") value = Number(value);
      body[field.name] = value;
    }
    submit.disabled = true;
    submit.innerHTML = '<span class="spinner" aria-hidden="true"></span> A guardar…';
    errorBox.classList.remove("visible");
    try {
      let path = `/${definition.endpoint}`;
      const method = existing ? "PATCH" : "POST";
      if (existing) {
        const key = recordKey(record, definition);
        path += `/${key}`;
      }
      await api.request(path, { method, body });
      close();
      showToast(`${definition.singular[0].toUpperCase()}${definition.singular.slice(1)} ${existing ? "atualizado" : "criado"} com sucesso.`);
      await loadModuleData(page);
    } catch (error) {
      errorBox.textContent = apiValidationMessage(error);
      errorBox.classList.add("visible");
      submit.disabled = false;
      submit.textContent = existing ? "Guardar alterações" : "Criar registo";
    }
  });
}

function confirmDelete(page, record) {
  const definition = modules[page];
  const titleField = definition.columns.find(([key]) => ["name", "title", "first_name"].includes(key))?.[0];
  const displayName = titleField
    ? [record[titleField], titleField === "first_name" ? record.last_name : ""].filter(Boolean).join(" ")
    : recordKey(record, definition);
  document.querySelector("#confirm-title").textContent = `Eliminar ${definition.singular}?`;
  document.querySelector("#confirm-message").textContent = `O registo “${displayName}” será removido. A operação pode ser recusada se houver outros registos relacionados.`;
  confirmDialog.showModal();
  confirmDialog.addEventListener("close", async function onClose() {
    confirmDialog.removeEventListener("close", onClose);
    if (confirmDialog.returnValue !== "confirm") return;
    try {
      await api.request(`/${definition.endpoint}/${recordKey(record, definition)}`, { method: "DELETE" });
      showToast(`${definition.singular[0].toUpperCase()}${definition.singular.slice(1)} eliminado.`);
      await loadModuleData(page);
    } catch (error) {
      showToast(error.message, "error");
    }
  });
}

async function boot() {
  try {
    await loadCsrf();
    const payload = await api.request("/auth/me");
    state.user = payload.user;
    if (state.user.role !== "admin") {
      state.user = null;
      renderLogin("Esta interface está disponível apenas para administradores.");
      return;
    }
    if (!location.hash) location.hash = "#/dashboard";
    await renderRoute();
  } catch (error) {
    if (error.status === 401) {
      renderLogin();
      return;
    }
    app.innerHTML = `<section class="login-screen"><div class="login-card"><div class="login-brand"><span class="brand-mark">F</span><span class="brand-copy"><strong>Formação</strong><span>Gestão de cursos</span></span></div><span class="eyebrow">Ligação à API</span><h1>Não foi possível iniciar</h1><p class="login-intro">${escapeHtml(error.message)}</p><button class="button button-primary" id="retry-boot">Tentar novamente</button></div></section>`;
    app.querySelector("#retry-boot").addEventListener("click", boot);
  }
}

window.addEventListener("hashchange", renderRoute);
boot();
